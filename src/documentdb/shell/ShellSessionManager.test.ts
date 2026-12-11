/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type * as azureAuth from '@microsoft/vscode-azext-azureauth';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock, type MockInstance } from 'vitest';

import * as vscode from 'vscode';
import { type AuthenticationSession } from 'vscode';
import { ext } from '../../extensionVariables';
import { AuthMethodId } from '../auth/AuthMethod';
import type * as documentdbTokenResource from '../auth/documentdbTokenResource';
import {
    resolveInteractiveTokenResource,
    resolveManagedIdentityTokenResource,
    TokenResourceResolutionError,
} from '../auth/documentdbTokenResource';
import { EntraErrorExplainer } from '../auth/entraErrors/EntraErrorExplainer';
import {
    getRecentEntraTokenFailure,
    recordEntraTokenFailure,
    resetEntraTokenFailuresForTests,
} from '../auth/entraErrors/entraTokenFailures';
import { ClustersClient } from '../ClustersClient';
import { CredentialCache } from '../CredentialCache';
import { PlaygroundEvaluator } from '../playground/PlaygroundEvaluator';
import { WorkerSessionManager, type WorkerSessionCallbacks } from '../playground/WorkerSessionManager';
import { getWorkerAuthReason, type MainToWorkerMessage, type WorkerToMainMessage } from '../playground/workerTypes';
import { ConnectionStartupTimings } from '../utils/ConnectionStartupTimings';
import { ShellSessionManager } from './ShellSessionManager';
import { toUnauthenticatedConnectionString } from './unauthenticatedEndpoint';

const mockGetSessionFromVSCode = vi.fn();
const mockGetManagedIdentityAccessToken = vi.fn();
const sendEval = vi.fn();
const killWorker = vi.fn();
let workerCallbacks: WorkerSessionCallbacks;
let workerClusterId: string | undefined;
let requestTokenOnInit = false;

vi.mock('../../extensionVariables', () => ({
    ext: {
        outputChannel: {
            trace: vi.fn(),
            debug: vi.fn(),
            info: vi.fn(),
            warn: vi.fn(),
            error: vi.fn(),
        },
    },
}));

vi.mock('@microsoft/vscode-azext-azureauth', async (importOriginal) => ({
    ...(await importOriginal<typeof azureAuth>()),
    getConfiguredAuthProviderId: () => 'microsoft',
    getConfiguredAzureEnv: () => ({ name: 'AzureCloud' }),
}));

vi.mock('vscode', async (importOriginal) => ({
    ...(await importOriginal<typeof vscode>()),
    authentication: { getSession: (...args: unknown[]) => mockGetSessionFromVSCode(...args) },
}));

vi.mock('../auth/managedIdentityTokenProvider', () => ({
    getManagedIdentityAccessToken: (...args: unknown[]) => mockGetManagedIdentityAccessToken(...args),
}));

vi.mock('../auth/documentdbTokenResource', async (importOriginal) => ({
    ...(await importOriginal<typeof documentdbTokenResource>()),
    resolveInteractiveTokenResource: vi.fn(),
    resolveManagedIdentityTokenResource: vi.fn(),
}));

vi.mock('../playground/WorkerSessionManager', () => ({
    WorkerSessionManager: vi.fn().mockImplementation(function (callbacks: WorkerSessionCallbacks) {
        workerCallbacks = callbacks;
        return {
            ensureWorker: vi.fn(
                async (clusterId: string, initMessage: MainToWorkerMessage & { type: 'init' }): Promise<void> => {
                    workerClusterId = clusterId;
                    if (!requestTokenOnInit || initMessage.authMechanism !== 'MicrosoftEntraID') {
                        return;
                    }

                    const tokenRequest: Extract<WorkerToMainMessage, { type: 'tokenRequest' }> = {
                        type: 'tokenRequest',
                        requestId: 'token-request',
                        source: 'vscode',
                        tenantId: initMessage.tenantId,
                    };
                    await workerCallbacks.onTokenRequest?.(
                        tokenRequest,
                        (_response: MainToWorkerMessage): void => undefined,
                        () => true,
                    );
                },
            ),
            isConnectedTo: vi.fn(() => false),
            sendEval,
            get isAlive(): boolean {
                return true;
            },
            get workerState(): string {
                return 'ready';
            },
            get workerClusterId(): string | undefined {
                return workerClusterId;
            },
            dispose: vi.fn(),
            killWorker,
        };
    }),
}));

describe('ShellSessionManager', () => {
    const clusterId = 'test-cluster-id';

    it('does not initialize or evaluate a worker while the cluster is disconnected', async () => {
        const manager = new ShellSessionManager({
            clusterId,
            clusterDisplayName: 'Test Cluster',
            databaseName: 'test',
        });
        ClustersClient.latch(clusterId, 'userDisconnected');
        try {
            await expect(manager.initialize()).rejects.toMatchObject({ reason: 'userDisconnected' });
            await expect(manager.evaluate('db.stats()')).rejects.toMatchObject({ reason: 'userDisconnected' });
        } finally {
            ClustersClient.unlatch(clusterId);
            manager.dispose();
        }
    });

    beforeEach(() => {
        vi.clearAllMocks();
        sendEval.mockReset().mockResolvedValue({ result: { type: 'number', printable: '1', durationMs: 0 } });
        resetEntraTokenFailuresForTests();
        workerClusterId = clusterId;
        requestTokenOnInit = false;
        vi.mocked(vscode.workspace.getConfiguration).mockReturnValue({
            get: vi.fn(),
            inspect: vi.fn(),
        } as unknown as vscode.WorkspaceConfiguration);
        const publicResolution = {
            resource: 'https://ossrdbms-aad.database.windows.net',
            scope: 'https://ossrdbms-aad.database.windows.net/.default',
            cloudCategory: 'public',
            reason: 'setting',
            details: {
                flow: 'interactive',
                tokenResource: 'https://ossrdbms-aad.database.windows.net',
            },
        } as const;
        vi.mocked(resolveInteractiveTokenResource).mockResolvedValue(publicResolution);
        vi.mocked(resolveManagedIdentityTokenResource).mockResolvedValue({ ...publicResolution, reason: 'host' });
        CredentialCache.setAuthCredentials(
            clusterId,
            AuthMethodId.MicrosoftEntraID,
            'mongodb://test-host.mongocluster.cosmos.azure.com:27017',
            undefined,
            undefined,
            { tenantId: 'test-tenant-id' },
        );
    });

    afterEach(() => {
        CredentialCache.deleteCredentials(clusterId);
        resetEntraTokenFailuresForTests();
    });

    describe('unauthenticated sessions', () => {
        const endpoint = 'mongodb://localhost:27017/test?tls=true&tlsCAFile=trust.pem';
        let manager: ShellSessionManager;
        const reread = vi.fn<() => Promise<string | undefined>>();
        let cacheSpies: MockInstance[];

        function ensureWorker(): Mock {
            const worker = vi.mocked(WorkerSessionManager).mock.results.at(-1)?.value as { ensureWorker: Mock };
            return worker.ensureWorker;
        }

        beforeEach((): void => {
            reread.mockReset().mockResolvedValue(endpoint);
            manager = new ShellSessionManager(
                { clusterId, clusterDisplayName: 'Cluster', databaseName: 'test' },
                undefined,
                {},
                {
                    connectionString: endpoint,
                    emulatorConfiguration: { isEmulator: true, disableEmulatorSecurity: true },
                    reread,
                },
            );
            cacheSpies = [
                vi.spyOn(CredentialCache, 'getCredentials'),
                vi.spyOn(CredentialCache, 'hasCredentials'),
                vi.spyOn(CredentialCache, 'getConnectionUser'),
                vi.spyOn(CredentialCache, 'getConnectionStringWithPassword'),
                vi.spyOn(CredentialCache, 'getEmulatorConfiguration'),
                vi.spyOn(CredentialCache, 'setAuthCredentials'),
                vi.spyOn(CredentialCache, 'deleteCredentials'),
                vi.spyOn(ClustersClient, 'getExpectedFingerprint'),
                vi.spyOn(ClustersClient, 'getLastVerifiedIdentity'),
            ];
        });

        afterEach((): void => {
            for (const spy of cacheSpies) {
                expect(spy).not.toHaveBeenCalled();
            }
            manager.dispose();
            ClustersClient.unlatch(clusterId);
            vi.restoreAllMocks();
        });

        it('initializes NoAuth with server TLS intact and no identity relay or credential state', async (): Promise<void> => {
            const metadata = await manager.initialize();
            expect(metadata).toMatchObject({ authMechanism: 'NoAuth', username: undefined, isEmulator: true });
            expect(ensureWorker()).toHaveBeenCalledWith(
                clusterId,
                {
                    type: 'init',
                    requestId: '',
                    connectionString: endpoint,
                    databaseName: 'test',
                    authMechanism: 'NoAuth',
                    persistent: true,
                    clientOptions: { serverSelectionTimeoutMS: 4000, tlsAllowInvalidCertificates: true },
                },
                expect.anything(),
                {},
                true,
            );
            expect(manager.pinnedEntraIdentity).toBeUndefined();
            const post = vi.fn();
            await workerCallbacks.onTokenRequest?.({ type: 'tokenRequest', requestId: 'token' }, post, () => true);
            expect(post).not.toHaveBeenCalled();
            expect(mockGetSessionFromVSCode).not.toHaveBeenCalled();
        });

        it('starts and evaluates when cached credentials have already been evicted', async (): Promise<void> => {
            vi.mocked(CredentialCache.deleteCredentials).mockRestore();
            CredentialCache.deleteCredentials(clusterId);
            const deletion = vi.spyOn(CredentialCache, 'deleteCredentials');
            cacheSpies[6] = deletion;
            await manager.initialize();
            await manager.evaluate('db.stats()');
            expect(sendEval).toHaveBeenCalledOnce();
        });

        it.each([
            ['mongodb://127.0.0.1/?tls=true', true, 4000],
            ['mongodb://public.example.com/?tls=true&tlsCAFile=trust.pem', undefined, undefined],
        ] as const)('preserves host-gated TLS rules for %s', async (connectionString, tls, timeout): Promise<void> => {
            manager.dispose();
            manager = new ShellSessionManager(
                { clusterId, clusterDisplayName: 'Cluster', databaseName: 'test' },
                undefined,
                {},
                {
                    connectionString,
                    emulatorConfiguration: { isEmulator: false, disableEmulatorSecurity: true },
                    reread: async (): Promise<string> => connectionString,
                },
            );
            await expect(manager.initialize()).resolves.toMatchObject({ isEmulator: false });
            expect(ensureWorker().mock.calls[0][1]).toMatchObject({
                connectionString,
                authMechanism: 'NoAuth',
                clientOptions: { tlsAllowInvalidCertificates: tls, serverSelectionTimeoutMS: timeout },
            });
        });

        it('surfaces anonymous startup rejection without authentication or a retry', async (): Promise<void> => {
            const rejection = Object.assign(new Error('Authentication required'), { code: 13 });
            ensureWorker().mockRejectedValueOnce(rejection);
            await expect(manager.initialize()).rejects.toBe(rejection);
            expect(ensureWorker()).toHaveBeenCalledOnce();
            expect(manager.isInitialized).toBe(false);
            expect(mockGetSessionFromVSCode).not.toHaveBeenCalled();
        });

        it.each(['credentialsRejected', 'signInRequired', 'credentialsMissing'] as const)(
            'allows %s at initialization and evaluation without clearing the hold',
            async (reason): Promise<void> => {
                ClustersClient.latch(clusterId, reason);
                expect(manager.getBlockingLatchReason()).toBeUndefined();
                await manager.initialize();
                await manager.evaluate('db.stats()');
                expect(sendEval).toHaveBeenCalledOnce();
                expect(ClustersClient.getLatchReason(clusterId)).toBe(reason);
            },
        );

        it.each([
            'credentialsUpdating',
            'credentialsChanged',
            'identityChanged',
            'userDisconnected',
            'connectionRemoved',
            'unreachable',
        ] as const)('blocks %s before endpoint reads, initialization and evaluation', async (reason): Promise<void> => {
            ClustersClient.latch(clusterId, reason);
            expect(manager.getBlockingLatchReason()).toBe(reason);
            await expect(manager.initialize()).rejects.toMatchObject({ reason });
            await expect(manager.evaluate('db.stats()')).rejects.toMatchObject({ reason });
            expect(reread).not.toHaveBeenCalled();
            expect(ensureWorker()).not.toHaveBeenCalled();
            expect(sendEval).not.toHaveBeenCalled();
        });

        it.each([
            [undefined, 'connectionRemoved'],
            ['mongodb://other-host/test', 'credentialsChanged'],
        ] as const)('blocks endpoint %s before worker initialization', async (current, reason): Promise<void> => {
            reread.mockResolvedValue(current);
            await expect(manager.initialize()).rejects.toMatchObject({ reason });
            expect(ensureWorker()).not.toHaveBeenCalled();
        });

        it.each([
            [undefined, 'connectionRemoved'],
            ['mongodb://other-host/test', 'credentialsChanged'],
        ] as const)(
            'blocks endpoint %s changed during worker initialization',
            async (current, reason): Promise<void> => {
                reread.mockResolvedValueOnce(endpoint).mockResolvedValueOnce(current);
                await expect(manager.initialize()).rejects.toMatchObject({ reason });
                expect(manager.isInitialized).toBe(false);
            },
        );

        it.each(['endpointRead', 'workerInitialization'] as const)(
            'honors a superseding epoch during %s',
            async (phase): Promise<void> => {
                let epoch = 0;
                vi.spyOn(ClustersClient, 'getEpoch').mockImplementation(() => epoch);
                const changeEpoch = async (): Promise<string> => {
                    epoch++;
                    return endpoint;
                };
                if (phase === 'endpointRead') {
                    reread.mockImplementationOnce(changeEpoch);
                } else {
                    ensureWorker().mockImplementationOnce(changeEpoch);
                }
                await expect(manager.initialize()).rejects.toMatchObject({ reason: 'credentialsChanged' });
                expect(manager.isInitialized).toBe(false);
            },
        );

        it.each(['credentialsUpdating', 'userDisconnected', 'connectionRemoved'] as const)(
            'honors %s introduced while awaiting the endpoint',
            async (reason): Promise<void> => {
                reread.mockImplementationOnce(async (): Promise<string> => {
                    ClustersClient.latch(clusterId, reason);
                    return endpoint;
                });
                await expect(manager.initialize()).rejects.toMatchObject({ reason });
                expect(ensureWorker()).not.toHaveBeenCalled();
            },
        );

        it('does not finish or respawn a disposed session', async (): Promise<void> => {
            reread.mockImplementationOnce(async (): Promise<string> => {
                manager.dispose();
                return endpoint;
            });
            await expect(manager.initialize()).rejects.toMatchObject({ reason: 'connectionRemoved' });
            await expect(manager.evaluate('db.stats()')).rejects.toMatchObject({ reason: 'connectionRemoved' });
            expect(ensureWorker()).not.toHaveBeenCalled();
        });

        it('permits password-only edits on respawn but never switches endpoints', async (): Promise<void> => {
            await manager.initialize();
            manager.killWorker();
            reread.mockResolvedValue(
                toUnauthenticatedConnectionString(
                    'mongodb://user:new-password@localhost:27017/test?tls=true&tlsCAFile=trust.pem&authSource=admin',
                ),
            );
            await manager.evaluate('password-edit');
            manager.killWorker();
            reread.mockResolvedValue('mongodb://other-host/');
            await expect(manager.evaluate('changed-host')).rejects.toMatchObject({ reason: 'credentialsChanged' });
            expect(sendEval).toHaveBeenCalledOnce();
        });

        it('surfaces anonymous database rejection without replay or authenticated fallback', async (): Promise<void> => {
            const rejection = Object.assign(new Error('Command requires authentication'), { code: 13 });
            await manager.initialize();
            sendEval.mockRejectedValueOnce(rejection);
            await expect(manager.evaluate('db.stats()')).rejects.toBe(rejection);
            expect(sendEval).toHaveBeenCalledOnce();
            expect(ensureWorker()).toHaveBeenCalledOnce();
        });

        it('rejects a reply superseded by Disconnect', async (): Promise<void> => {
            await manager.initialize();
            sendEval.mockImplementationOnce(async (): Promise<unknown> => {
                ClustersClient.latch(clusterId, 'userDisconnected');
                return { result: { type: 'number', printable: '1', durationMs: 0 } };
            });
            await expect(manager.evaluate('db.stats()')).rejects.toMatchObject({ reason: 'userDisconnected' });
        });
    });

    it('keeps ordinary Shell initialization authenticated with the saved native credentials', async (): Promise<void> => {
        CredentialCache.setAuthCredentials(
            clusterId,
            AuthMethodId.NativeAuth,
            'mongodb://native.example.com/?tls=true',
            { connectionUser: 'saved-user', connectionPassword: 'saved-password' },
        );
        const manager = new ShellSessionManager({ clusterId, clusterDisplayName: 'Cluster', databaseName: 'test' });
        const worker = vi.mocked(WorkerSessionManager).mock.results.at(-1)?.value as { ensureWorker: Mock };
        await expect(manager.initialize()).resolves.toMatchObject({
            authMechanism: 'NativeAuth',
            username: 'saved-user',
        });
        expect(worker.ensureWorker.mock.calls[0][1]).toMatchObject({
            authMechanism: 'NativeAuth',
            connectionString: 'mongodb://saved-user:saved-password@native.example.com/?tls=true',
        });
        manager.dispose();
    });

    it('permits a password-only respawn but blocks a username change', async (): Promise<void> => {
        const manager = new ShellSessionManager({ clusterId, clusterDisplayName: 'Cluster', databaseName: 'test' });
        const setNative = (connectionUser: string, connectionPassword: string): void =>
            CredentialCache.setAuthCredentials(clusterId, AuthMethodId.NativeAuth, 'mongodb://native.example.com/', {
                connectionUser,
                connectionPassword,
            });
        setNative('account-a', 'first');
        await manager.initialize();
        manager.killWorker();
        setNative('account-a', 'rotated');
        await manager.evaluate('password-only');
        manager.killWorker();
        setNative('account-b', 'rotated');
        await expect(manager.evaluate('different-account')).rejects.toMatchObject({ reason: 'credentialsChanged' });
        expect(sendEval).toHaveBeenCalledOnce();
        manager.dispose();
    });

    it('keeps a healthy Shell and its pinned relay across a no-op save, but honors Disconnect', async (): Promise<void> => {
        const onReconnecting = vi.fn();
        const manager = new ShellSessionManager(
            { clusterId, clusterDisplayName: 'Cluster', databaseName: 'test' },
            { onReconnecting },
        );
        requestTokenOnInit = true;
        const account = { id: 'account-a', label: 'Account A' };
        mockGetSessionFromVSCode.mockResolvedValue({ accessToken: 'private-token', account });
        await manager.initialize();
        await manager.evaluate('let keep = 1');

        ClustersClient.latch(clusterId, 'credentialsUpdating');
        await expect(manager.evaluate('keep')).rejects.toMatchObject({ reason: 'credentialsUpdating' });
        ClustersClient.unlatch(clusterId);
        await manager.evaluate('keep');
        const reply = vi.fn();
        await workerCallbacks.onTokenRequest?.({ type: 'tokenRequest', requestId: 'refresh' }, reply, () => true);
        expect(reply).toHaveBeenCalledWith({
            type: 'tokenResponse',
            requestId: 'refresh',
            accessToken: 'private-token',
        });
        expect(mockGetSessionFromVSCode.mock.calls[1][2]).toEqual({ silent: true, account });
        expect(killWorker).not.toHaveBeenCalled();
        expect(onReconnecting).not.toHaveBeenCalled();

        ClustersClient.latch(clusterId, 'userDisconnected');
        try {
            manager.killWorker();
            await expect(manager.evaluate('keep')).rejects.toMatchObject({ reason: 'userDisconnected' });
            expect(killWorker).toHaveBeenCalledOnce();
            expect(sendEval).toHaveBeenCalledTimes(2);
        } finally {
            ClustersClient.unlatch(clusterId);
            manager.dispose();
        }
    });

    it('holds a silent miss until the same account explicitly signs in and never replays the command', async (): Promise<void> => {
        const manager = new ShellSessionManager({ clusterId, clusterDisplayName: 'Cluster', databaseName: 'test' });
        requestTokenOnInit = true;
        mockGetSessionFromVSCode.mockResolvedValue({
            accessToken: 'private-token',
            account: { id: 'account-a', label: 'Account A' },
        });
        await manager.initialize();
        const identity = manager.pinnedEntraIdentity!;
        const epoch = ClustersClient.getEpoch(clusterId);
        sendEval.mockRejectedValueOnce(Object.assign(new Error('miss'), { name: 'EntraSignInRequiredError' }));
        await expect(manager.evaluate('first')).rejects.toSatisfy(
            (error: unknown) => getWorkerAuthReason(error) === 'signInRequired',
        );
        await expect(manager.evaluate('blocked')).rejects.toMatchObject({ name: 'EntraSignInRequiredError' });
        expect(() => manager.resetAfterSignIn({ ...identity, accountId: 'account-b' }, epoch)).toThrow(
            expect.objectContaining({ name: 'EntraIdentityMismatchError' }),
        );
        manager.resetAfterSignIn(identity, epoch);
        expect(sendEval).toHaveBeenCalledOnce();
        await manager.evaluate('next');
        expect(sendEval.mock.calls.map(([message]) => message.code)).toEqual(['first', 'next']);
        expect(mockGetSessionFromVSCode.mock.calls[1][2]).toEqual({
            silent: true,
            account: { id: 'account-a', label: 'Account A' },
        });
        manager.dispose();
    });

    it('retains the worker-learned fingerprint and Entra pin across a worker restart', async (): Promise<void> => {
        const manager = new ShellSessionManager({ clusterId, clusterDisplayName: 'Cluster', databaseName: 'test' });
        requestTokenOnInit = true;
        mockGetSessionFromVSCode.mockResolvedValue({
            accessToken: 'private-token',
            account: { id: 'account-a', label: 'Account A' },
        });
        try {
            await manager.initialize();
            const fingerprint = manager.fingerprint;
            const pin = manager.pinnedEntraIdentity;
            expect(fingerprint).toEqual(expect.any(String));
            expect(pin).toMatchObject({ accountId: 'account-a' });
            manager.killWorker();
            ClustersClient.invalidate(clusterId);
            await manager.initialize();
            expect(manager.fingerprint).toBe(fingerprint);
            expect(manager.pinnedEntraIdentity).toEqual(pin);
        } finally {
            manager.dispose();
        }
    });

    async function initializeSession(
        manager: ShellSessionManager | PlaygroundEvaluator,
        source?: 'vscode' | 'managedIdentity',
    ): Promise<void> {
        if (source) {
            const credentials = CredentialCache.getCredentials(clusterId)!;
            CredentialCache.setAuthCredentials(
                clusterId,
                source === 'managedIdentity' ? AuthMethodId.ManagedIdentity : AuthMethodId.MicrosoftEntraID,
                credentials.connectionString,
                undefined,
                undefined,
                credentials.entraIdConfig,
                credentials.managedIdentityConfig,
            );
        }
        if (manager instanceof ShellSessionManager) {
            await manager.initialize();
        } else {
            await manager.evaluate({ clusterId, clusterDisplayName: 'Test Cluster', databaseName: 'test' }, '1');
        }
    }

    it.each([
        ['shell', 'vscode', true],
        ['shell', 'managedIdentity', false],
        ['playground', 'vscode', false],
        ['playground', 'managedIdentity', true],
    ] as const)('ignores a late %s %s relay from an old epoch (rejects = %s)', async (surface, source, rejects) => {
        const manager =
            surface === 'shell'
                ? new ShellSessionManager({ clusterId, clusterDisplayName: 'Cluster', databaseName: 'test' })
                : new PlaygroundEvaluator();
        await initializeSession(manager, source);
        const provider = source === 'vscode' ? mockGetSessionFromVSCode : mockGetManagedIdentityAccessToken;
        const result = { accessToken: 'private-token', account: { id: 'account-a', label: 'Account A' } };
        let complete!: () => void;
        provider.mockImplementationOnce(async () => {
            await new Promise<void>((resolve) => {
                complete = resolve;
            });
            if (rejects) {
                throw new Error('private provider failure');
            }
            return result;
        });
        const reply = vi.fn();
        const startupProperties: Record<string, string> = {};
        const pending = workerCallbacks.onTokenRequest?.(
            { type: 'tokenRequest', requestId: 'old' },
            reply,
            () => true,
            undefined,
            { startupCorrelationId: 'old-startup', surface, startupProperties },
        );
        await vi.waitFor(() => expect(provider).toHaveBeenCalledOnce());
        ClustersClient.latch(clusterId, 'userDisconnected');
        manager.killWorker();
        ClustersClient.unlatch(clusterId);
        await initializeSession(manager, source);
        if (!rejects) {
            recordEntraTokenFailure(clusterId, { cloudCategory: 'public', authMethod: 'interactive' });
        }
        const newerFailure = getRecentEntraTokenFailure(clusterId);
        complete();
        await pending;
        expect(reply).not.toHaveBeenCalled();
        expect(startupProperties.entraFailureKind).not.toBe('tokenAcquisitionFailed');
        expect(getRecentEntraTokenFailure(clusterId)).toBe(newerFailure);
        manager.dispose();
    });

    describe.each(['shell', 'playground'] as const)('%s relay destination enforcement', (surface) => {
        function createManager(): ShellSessionManager | PlaygroundEvaluator {
            return surface === 'shell'
                ? new ShellSessionManager({ clusterId, clusterDisplayName: 'Test Cluster', databaseName: 'test' })
                : new PlaygroundEvaluator();
        }

        it.each([AuthMethodId.MicrosoftEntraID, AuthMethodId.ManagedIdentity])(
            'binds %s source, tenant, client and destination to the original session, not forged requests or cache',
            async (authMethod): Promise<void> => {
                const original = 'mongodb://original.mongocluster.cosmos.azure.com/';
                CredentialCache.setAuthCredentials(
                    clusterId,
                    authMethod,
                    original,
                    undefined,
                    undefined,
                    { tenantId: 'original-tenant' },
                    { tenantId: 'original-tenant', clientId: 'original-client' },
                );
                const manager = createManager();
                await initializeSession(manager);
                CredentialCache.setAuthCredentials(
                    clusterId,
                    AuthMethodId.ManagedIdentity,
                    'mongodb://attacker.cloudapp.azure.com/',
                    undefined,
                    undefined,
                    { tenantId: 'cache-tenant' },
                    { tenantId: 'cache-tenant', clientId: 'cache-client' },
                );
                const provider =
                    authMethod === AuthMethodId.ManagedIdentity
                        ? mockGetManagedIdentityAccessToken
                        : mockGetSessionFromVSCode;
                provider.mockResolvedValue({
                    accessToken: 'private-token',
                    account: { id: 'account', label: 'private-account' },
                });
                const postResponse = vi.fn();
                const forged = {
                    type: 'tokenRequest',
                    requestId: 'forged-request',
                    source: authMethod === AuthMethodId.ManagedIdentity ? 'vscode' : 'managedIdentity',
                    tenantId: 'forged-tenant',
                    clientId: 'forged-client',
                } as const;
                await workerCallbacks.onTokenRequest?.(forged, postResponse, () => true);
                await workerCallbacks.onTokenRequest?.({ ...forged, requestId: 'refresh' }, postResponse, () => true);
                expect(provider).toHaveBeenCalledTimes(2);
                if (authMethod === AuthMethodId.ManagedIdentity) {
                    expect(resolveManagedIdentityTokenResource).toHaveBeenCalledExactlyOnceWith(original);
                    expect(mockGetSessionFromVSCode).not.toHaveBeenCalled();
                    expect(provider).toHaveBeenCalledWith(
                        ['https://ossrdbms-aad.database.windows.net/.default'],
                        'original-client',
                        'original-tenant',
                        expect.any(String),
                        undefined,
                    );
                } else {
                    expect(resolveInteractiveTokenResource).toHaveBeenCalledExactlyOnceWith(original);
                    expect(mockGetManagedIdentityAccessToken).not.toHaveBeenCalled();
                    expect(provider).toHaveBeenCalledWith(
                        'microsoft',
                        ['https://ossrdbms-aad.database.windows.net/.default', 'VSCODE_TENANT:original-tenant'],
                        { createIfNone: true },
                    );
                }
                expect(postResponse).toHaveBeenLastCalledWith({
                    type: 'tokenResponse',
                    requestId: 'refresh',
                    accessToken: 'private-token',
                });
                manager.dispose();
            },
        );

        it.each([AuthMethodId.MicrosoftEntraID, AuthMethodId.ManagedIdentity])(
            'rejects a mixed saved %s session before audience resolution, IMDS or tokens',
            async (authMethod): Promise<void> => {
                CredentialCache.setAuthCredentials(
                    clusterId,
                    authMethod,
                    'mongodb://cluster.mongocluster.cosmos.azure.com,attacker.cloudapp.azure.com/',
                );
                const manager = createManager();
                await initializeSession(manager);
                const postResponse = vi.fn();
                const startupProperties: Record<string, string> = {};
                await workerCallbacks.onTokenRequest?.(
                    { type: 'tokenRequest', requestId: 'rejected' },
                    postResponse,
                    () => true,
                    undefined,
                    { startupCorrelationId: 'startup-id', surface, startupProperties },
                );
                expect(resolveInteractiveTokenResource).not.toHaveBeenCalled();
                expect(resolveManagedIdentityTokenResource).not.toHaveBeenCalled();
                expect(mockGetSessionFromVSCode).not.toHaveBeenCalled();
                expect(mockGetManagedIdentityAccessToken).not.toHaveBeenCalled();
                expect(postResponse).toHaveBeenCalledExactlyOnceWith({
                    type: 'tokenError',
                    requestId: 'rejected',
                    error: "Microsoft Entra ID isn't allowed for this server.",
                    errorName: 'EntraDestinationRejectedError',
                    reason: 'destinationRejected',
                });
                expect(startupProperties).toEqual({
                    entraDestinationClass: 'otherAzure',
                    microsoftCloudDomain: 'true',
                    serviceLabel: 'false',
                });
                manager.dispose();
            },
        );

        it.each([AuthMethodId.MicrosoftEntraID, AuthMethodId.ManagedIdentity])(
            'rechecks current machine trust for %s refresh even when the cache now contains an approved destination',
            async (authMethod): Promise<void> => {
                let suffix: unknown = '.database.example.com';
                vi.mocked(vscode.workspace.getConfiguration).mockReturnValue({
                    get: vi.fn(),
                    inspect: vi.fn(() => ({ globalValue: { hostnameSuffix: suffix } })),
                } as unknown as vscode.WorkspaceConfiguration);
                CredentialCache.setAuthCredentials(clusterId, authMethod, 'mongodb://original.database.example.com/');
                const manager = createManager();
                await initializeSession(manager);
                const provider =
                    authMethod === AuthMethodId.ManagedIdentity
                        ? mockGetManagedIdentityAccessToken
                        : mockGetSessionFromVSCode;
                provider.mockResolvedValue({
                    accessToken: 'private-token',
                    account: { id: 'account', label: 'private-account' },
                });
                const postResponse = vi.fn();
                await workerCallbacks.onTokenRequest?.(
                    { type: 'tokenRequest', requestId: 'first' },
                    postResponse,
                    () => true,
                );
                expect(provider).toHaveBeenCalledTimes(1);
                CredentialCache.setAuthCredentials(
                    clusterId,
                    authMethod,
                    'mongodb://cluster.mongocluster.cosmos.azure.com/',
                );
                suffix = undefined;
                await workerCallbacks.onTokenRequest?.(
                    { type: 'tokenRequest', requestId: 'refresh' },
                    postResponse,
                    () => true,
                );
                expect(provider).toHaveBeenCalledTimes(1);
                expect(
                    vi.mocked(resolveInteractiveTokenResource).mock.calls.length +
                        vi.mocked(resolveManagedIdentityTokenResource).mock.calls.length,
                ).toBe(1);
                expect(postResponse).toHaveBeenLastCalledWith({
                    type: 'tokenError',
                    requestId: 'refresh',
                    error: "Microsoft Entra ID isn't allowed for this server.",
                    errorName: 'EntraDestinationRejectedError',
                    reason: 'destinationRejected',
                });
                manager.dispose();
            },
        );

        it.each([AuthMethodId.MicrosoftEntraID, AuthMethodId.ManagedIdentity])(
            'rejects pending %s completion after trust removal without clearing or recording provider failure',
            async (authMethod): Promise<void> => {
                let suffix: string | undefined = 'database.example.com';
                vi.mocked(vscode.workspace.getConfiguration).mockReturnValue({
                    get: vi.fn(),
                    inspect: vi.fn(() => ({ globalValue: { hostnameSuffix: suffix } })),
                } as unknown as vscode.WorkspaceConfiguration);
                CredentialCache.setAuthCredentials(clusterId, authMethod, 'mongodb://original.database.example.com/');
                const manager = createManager();
                await initializeSession(manager);
                recordEntraTokenFailure(clusterId, { cloudCategory: 'custom', authMethod: 'interactive' });
                const failure = getRecentEntraTokenFailure(clusterId);
                let finish!: () => void;
                const gate = new Promise<void>((resolve) => {
                    finish = resolve;
                });
                const provider =
                    authMethod === AuthMethodId.ManagedIdentity
                        ? mockGetManagedIdentityAccessToken
                        : mockGetSessionFromVSCode;
                provider.mockImplementationOnce(async () => {
                    await gate;
                    return { accessToken: 'must-not-post', account: { id: 'account', label: 'private-account' } };
                });
                const response = vi.fn();
                const startupProperties: Record<string, string> = {};
                const pending = workerCallbacks.onTokenRequest!(
                    { type: 'tokenRequest', requestId: 'pending' },
                    response,
                    () => true,
                    undefined,
                    { startupCorrelationId: 'startup', surface, startupProperties },
                );
                await vi.waitFor(() => expect(provider).toHaveBeenCalledTimes(1));
                suffix = undefined;
                finish();
                await pending;
                expect(response).toHaveBeenCalledExactlyOnceWith({
                    type: 'tokenError',
                    requestId: 'pending',
                    error: "Microsoft Entra ID isn't allowed for this server.",
                    errorName: 'EntraDestinationRejectedError',
                    reason: 'destinationRejected',
                });
                expect(getRecentEntraTokenFailure(clusterId)).toBe(failure);
                expect(startupProperties.entraFailureKind).not.toBe('tokenAcquisitionFailed');
                expect(JSON.stringify(response.mock.calls)).not.toContain('must-not-post');
                manager.dispose();
            },
        );

        it.each([AuthMethodId.NoAuth, AuthMethodId.NativeAuth])(
            'never acquires tokens for a forged request from a %s session',
            async (authMethod): Promise<void> => {
                CredentialCache.setAuthCredentials(clusterId, authMethod, 'mongodb://localhost:27017/');
                const manager = createManager();
                await initializeSession(manager);
                const postResponse = vi.fn();
                await workerCallbacks.onTokenRequest?.(
                    {
                        type: 'tokenRequest',
                        requestId: 'forged',
                        source: 'managedIdentity',
                    },
                    postResponse,
                    () => true,
                );
                expect(postResponse).toHaveBeenCalledWith(expect.objectContaining({ type: 'tokenError' }));
                expect(resolveInteractiveTokenResource).not.toHaveBeenCalled();
                expect(resolveManagedIdentityTokenResource).not.toHaveBeenCalled();
                expect(mockGetSessionFromVSCode).not.toHaveBeenCalled();
                expect(mockGetManagedIdentityAccessToken).not.toHaveBeenCalled();
                manager.dispose();
            },
        );
    });

    it('returns the optional Microsoft Entra account display name', async () => {
        requestTokenOnInit = true;
        const session: AuthenticationSession = {
            id: 'session-id',
            accessToken: 'access-token',
            account: {
                id: 'account-id',
                label: 'alex@contoso.com',
            },
            scopes: ['scope'],
        };
        mockGetSessionFromVSCode.mockResolvedValue(session);
        const manager = new ShellSessionManager({
            clusterId,
            clusterDisplayName: 'Test Cluster',
            databaseName: 'test',
        });

        const metadata = await manager.initialize();

        expect(metadata.displayName).toBe('alex@contoso.com');
    });

    it('returns the first host and count of additional hosts', async () => {
        CredentialCache.setAuthCredentials(
            clusterId,
            AuthMethodId.NoAuth,
            'mongodb://db-a.example.com:27017,db-b.example.com:27017,db-c.example.com:27017,db-d.example.com:27017',
        );
        const manager = new ShellSessionManager({
            clusterId,
            clusterDisplayName: 'Test Cluster',
            databaseName: 'test',
        });

        const metadata = await manager.initialize();

        expect(metadata.host).toBe('db-a.example.com:27017');
        expect(metadata.additionalHostCount).toBe(3);
    });

    it.each([
        ['shell', '[Shell Worker]'],
        ['playground', '[Playground Worker]'],
    ] as const)('labels %s worker diagnostics with startup identity', (surface, component): void => {
        const manager =
            surface === 'shell'
                ? new ShellSessionManager({ clusterId, clusterDisplayName: 'Test Cluster', databaseName: 'test' })
                : new PlaygroundEvaluator();
        workerCallbacks.onLog?.('debug', 'Initializing worker', 'startup-id');
        expect(ext.outputChannel.debug).toHaveBeenCalledWith(
            `${component} startup=startup-id surface=${surface} Initializing worker`,
        );
        manager.dispose();
    });

    it.each([
        ['shell', 'vscode'],
        ['shell', 'managedIdentity'],
        ['playground', 'vscode'],
        ['playground', 'managedIdentity'],
    ] as const)('measures provider time for %s using %s', async (surface, source) => {
        let now = 0;
        const timings = new ConnectionStartupTimings(() => now);
        const manager =
            surface === 'shell'
                ? new ShellSessionManager({ clusterId, clusterDisplayName: 'Test Cluster', databaseName: 'test' })
                : new PlaygroundEvaluator();
        const provider = source === 'vscode' ? mockGetSessionFromVSCode : mockGetManagedIdentityAccessToken;
        provider.mockImplementationOnce(async () => {
            now = 40;
            return { accessToken: 'private-token', account: { id: 'account', label: 'private-account' } };
        });
        await initializeSession(manager, source);
        const stopDatabase = timings.startDatabaseConnect();
        now = 10;
        const stopWait = timings.startTokenWait();
        now = 15;
        const postResponse = vi.fn();
        const traceContext = { startupCorrelationId: 'startup-id', surface };
        await workerCallbacks.onTokenRequest?.(
            { type: 'tokenRequest', requestId: 'token-request', source },
            postResponse,
            () => true,
            timings,
            traceContext,
        );
        now = 45;
        stopWait();
        now = 60;
        stopDatabase();

        expect(postResponse).toHaveBeenCalledWith({
            type: 'tokenResponse',
            requestId: 'token-request',
            accessToken: 'private-token',
        });
        expect(getRecentEntraTokenFailure(clusterId)).toBeUndefined();
        expect(timings.finish()).toEqual({
            databaseConnectDurationMs: 25,
            tokenAcquireDurationMs: 25,
            tokenRelayDurationMs: 10,
        });
        if (source === 'managedIdentity') {
            expect(mockGetManagedIdentityAccessToken).toHaveBeenCalledWith(
                ['https://ossrdbms-aad.database.windows.net/.default'],
                undefined,
                undefined,
                expect.any(String),
                traceContext,
            );
        } else {
            expect(ext.outputChannel.info).toHaveBeenCalledWith(
                expect.stringContaining(
                    `[Authentication] startup=startup-id surface=${surface} workerTokenRelay.completed`,
                ),
            );
        }
        manager.dispose();
    });

    it.each([
        ['shell', 'vscode'],
        ['shell', 'managedIdentity'],
        ['playground', 'vscode'],
        ['playground', 'managedIdentity'],
    ] as const)('resolves the %s %s token audience from the cluster credentials', async (surface, source) => {
        const connectionString = 'mongodb://cluster.mongocluster.cosmos.azure.us/';
        CredentialCache.setAuthCredentials(
            clusterId,
            source === 'vscode' ? AuthMethodId.MicrosoftEntraID : AuthMethodId.ManagedIdentity,
            connectionString,
        );
        const resolver = source === 'vscode' ? resolveInteractiveTokenResource : resolveManagedIdentityTokenResource;
        vi.mocked(resolver).mockResolvedValueOnce({
            resource: 'https://ossrdbms-aad.database.usgovcloudapi.net',
            scope: 'https://ossrdbms-aad.database.usgovcloudapi.net/.default',
            cloudCategory: 'usgov',
            reason: source === 'vscode' ? 'setting' : 'host',
            details: {
                flow: source === 'vscode' ? 'interactive' : 'managedIdentity',
                cloudCategory: 'usgov',
                reason: source === 'vscode' ? 'setting' : 'host',
                configuredCloud: 'AzureUSGovernment',
                hostCloud: 'AzureUSGovernment',
                tokenResource: 'https://ossrdbms-aad.database.usgovcloudapi.net',
            },
        });
        const provider = source === 'vscode' ? mockGetSessionFromVSCode : mockGetManagedIdentityAccessToken;
        provider.mockResolvedValueOnce({
            accessToken: 'private-token',
            account: { id: 'account', label: 'private-account' },
        });
        const manager =
            surface === 'shell'
                ? new ShellSessionManager({ clusterId, clusterDisplayName: 'Test Cluster', databaseName: 'test' })
                : new PlaygroundEvaluator();
        await initializeSession(manager);
        const postResponse = vi.fn();
        const startupProperties: Record<string, string> = {};
        await workerCallbacks.onTokenRequest?.(
            { type: 'tokenRequest', requestId: 'token-request', source },
            postResponse,
            () => true,
            undefined,
            { startupCorrelationId: 'startup-id', surface, startupProperties },
        );
        expect(startupProperties).toEqual({
            entraDestinationClass: 'documentdbService',
            cloudCategory: 'usgov',
            tokenResourceReason: source === 'vscode' ? 'setting' : 'host',
            configuredCloud: 'AzureUSGovernment',
            hostCloud: 'AzureUSGovernment',
            entraFailureKind: 'none',
        });
        expect(resolver).toHaveBeenCalledWith(connectionString);
        const args = provider.mock.calls.at(-1);
        expect(args?.[source === 'vscode' ? 1 : 0]).toEqual([
            'https://ossrdbms-aad.database.usgovcloudapi.net/.default',
        ]);
        expect(postResponse).toHaveBeenCalledWith({
            type: 'tokenResponse',
            requestId: 'token-request',
            accessToken: 'private-token',
        });
        manager.dispose();
    });

    it.each([
        ['shell', 'vscode'],
        ['shell', 'managedIdentity'],
        ['playground', 'vscode'],
        ['playground', 'managedIdentity'],
    ] as const)(
        'does not record a %s %s resolution error as a failed token acquisition',
        async (surface, source): Promise<void> => {
            const error = new TokenResourceResolutionError(
                'Select the cloud of the cluster.',
                source === 'vscode' ? 'cloudMismatch' : 'managedIdentityCloudUnknown',
                {
                    flow: source === 'vscode' ? 'interactive' : 'managedIdentity',
                    errorKind: source === 'vscode' ? 'cloudMismatch' : 'managedIdentityCloudUnknown',
                },
            );
            const resolver =
                source === 'vscode' ? resolveInteractiveTokenResource : resolveManagedIdentityTokenResource;
            vi.mocked(resolver).mockRejectedValueOnce(error);
            const manager =
                surface === 'shell'
                    ? new ShellSessionManager({ clusterId, clusterDisplayName: 'Test Cluster', databaseName: 'test' })
                    : new PlaygroundEvaluator();
            await initializeSession(manager, source);
            const postResponse = vi.fn();
            const startupProperties: Record<string, string> = {};
            await workerCallbacks.onTokenRequest?.(
                { type: 'tokenRequest', requestId: 'token-request', source },
                postResponse,
                () => true,
                undefined,
                { startupCorrelationId: 'startup-id', surface, startupProperties },
            );
            expect(startupProperties.entraFailureKind).toBe(error.kind);
            expect(mockGetSessionFromVSCode).not.toHaveBeenCalled();
            expect(mockGetManagedIdentityAccessToken).not.toHaveBeenCalled();
            expect(getRecentEntraTokenFailure(clusterId)).toBeUndefined();
            expect(postResponse).toHaveBeenCalledWith({
                type: 'tokenError',
                requestId: 'token-request',
                error: 'Failed to obtain a Microsoft Entra ID token.',
                reason: 'refreshFailed',
            });
            manager.dispose();
        },
    );

    it.each([
        ['shell', 'vscode'],
        ['shell', 'managedIdentity'],
        ['playground', 'vscode'],
        ['playground', 'managedIdentity'],
    ] as const)(
        'records the cloud and auth method for a failed %s %s token call',
        async (surface, source): Promise<void> => {
            const resolver =
                source === 'vscode' ? resolveInteractiveTokenResource : resolveManagedIdentityTokenResource;
            vi.mocked(resolver).mockResolvedValueOnce({
                resource: 'https://ossrdbms-aad.database.chinacloudapi.cn',
                scope: 'https://ossrdbms-aad.database.chinacloudapi.cn/.default',
                cloudCategory: 'china',
                reason: source === 'vscode' ? 'setting' : 'host',
                details: {
                    flow: source === 'vscode' ? 'interactive' : 'managedIdentity',
                    tokenResource: 'https://ossrdbms-aad.database.chinacloudapi.cn',
                },
            });
            const error = Object.freeze(
                Object.assign(new Error('AADSTS65002: Token failed'), { code: 'original-code' }),
            );
            const provider = source === 'vscode' ? mockGetSessionFromVSCode : mockGetManagedIdentityAccessToken;
            provider.mockRejectedValueOnce(error);
            const manager =
                surface === 'shell'
                    ? new ShellSessionManager({ clusterId, clusterDisplayName: 'Test Cluster', databaseName: 'test' })
                    : new PlaygroundEvaluator();
            await initializeSession(manager, source);
            const postResponse = vi.fn();
            const startupProperties: Record<string, string> = {};

            await workerCallbacks.onTokenRequest?.(
                { type: 'tokenRequest', requestId: 'token-request', source },
                postResponse,
                () => true,
                undefined,
                { startupCorrelationId: 'startup-id', surface, startupProperties },
            );
            expect(startupProperties.entraFailureKind).toBe('tokenAcquisitionFailed');
            expect(JSON.stringify(startupProperties)).not.toMatch(/https|private|AADSTS|original/);

            expect(postResponse).toHaveBeenCalledExactlyOnceWith({
                type: 'tokenError',
                requestId: 'token-request',
                error: 'Failed to obtain a Microsoft Entra ID token.',
                reason: 'refreshFailed',
            });
            expect(error.code).toBe('original-code');
            expect(getRecentEntraTokenFailure(clusterId)).toEqual({
                cloudCategory: 'china',
                authMethod: source === 'vscode' ? 'interactive' : 'managedIdentity',
                timestamp: expect.any(Number),
            });
            manager.dispose();
        },
    );

    it.each([
        ['shell', 'vscode'],
        ['shell', 'managedIdentity'],
        ['playground', 'vscode'],
        ['playground', 'managedIdentity'],
    ] as const)(
        'clears stale %s %s failure context only after token success',
        async (surface, source): Promise<void> => {
            const resolver =
                source === 'vscode' ? resolveInteractiveTokenResource : resolveManagedIdentityTokenResource;
            vi.mocked(resolver).mockResolvedValueOnce({
                resource: 'https://ossrdbms-aad.database.chinacloudapi.cn',
                scope: 'https://ossrdbms-aad.database.chinacloudapi.cn/.default',
                cloudCategory: 'china',
                reason: source === 'vscode' ? 'setting' : 'host',
                details: { flow: source === 'vscode' ? 'interactive' : 'managedIdentity', cloudCategory: 'china' },
            });
            const error = Object.freeze(new Error('platform_broker_error'));
            const provider = source === 'vscode' ? mockGetSessionFromVSCode : mockGetManagedIdentityAccessToken;
            provider.mockRejectedValueOnce(error);
            const manager =
                surface === 'shell'
                    ? new ShellSessionManager({ clusterId, clusterDisplayName: 'Test Cluster', databaseName: 'test' })
                    : new PlaygroundEvaluator();
            await initializeSession(manager, source);
            const postResponse = vi.fn();
            const failedProperties: Record<string, string> = {};
            await workerCallbacks.onTokenRequest?.(
                { type: 'tokenRequest', requestId: 'failed-token-request', source },
                postResponse,
                () => true,
                undefined,
                { startupCorrelationId: 'failed-startup', surface, startupProperties: failedProperties },
            );
            expect(postResponse).toHaveBeenLastCalledWith({
                type: 'tokenError',
                requestId: 'failed-token-request',
                error: 'Failed to obtain a Microsoft Entra ID token.',
                reason: 'refreshFailed',
            });
            const failure = getRecentEntraTokenFailure(clusterId);
            expect(failure).toMatchObject({
                cloudCategory: 'china',
                authMethod: source === 'vscode' ? 'interactive' : 'managedIdentity',
            });
            const diagnostics = new EntraErrorExplainer();
            expect(await diagnostics.explain({ clusterId, error })).toContain('Sign-in failed in Azure China');

            provider.mockImplementationOnce(async () => {
                expect(getRecentEntraTokenFailure(clusterId)).toBe(failure);
                return { accessToken: 'private-token', account: { id: 'account', label: 'private-account' } };
            });
            const successfulProperties: Record<string, string> = {};
            await workerCallbacks.onTokenRequest?.(
                { type: 'tokenRequest', requestId: 'successful-token-request', source },
                postResponse,
                () => true,
                undefined,
                { startupCorrelationId: 'successful-startup', surface, startupProperties: successfulProperties },
            );
            expect(postResponse).toHaveBeenLastCalledWith({
                type: 'tokenResponse',
                requestId: 'successful-token-request',
                accessToken: 'private-token',
            });
            expect(getRecentEntraTokenFailure(clusterId)).toBeUndefined();
            expect(failedProperties.entraFailureKind).toBe('tokenAcquisitionFailed');
            expect(successfulProperties.entraFailureKind).toBe('none');
            expect(await diagnostics.explain({ clusterId, error })).toMatch(
                /^The sign-in window reported an error without details\./,
            );
            expect(ext.outputChannel.info).toHaveBeenLastCalledWith(
                expect.stringContaining('"cloudCategory":"unknown","recentTokenFailure":false'),
            );
            expect(error.message).toBe('platform_broker_error');
            manager.dispose();
        },
    );

    it.each(['shell', 'playground'] as const)(
        'records a failed %s interactive token request when no session is returned',
        async (surface): Promise<void> => {
            mockGetSessionFromVSCode.mockResolvedValueOnce(undefined);
            const manager =
                surface === 'shell'
                    ? new ShellSessionManager({ clusterId, clusterDisplayName: 'Test Cluster', databaseName: 'test' })
                    : new PlaygroundEvaluator();
            await initializeSession(manager);
            const postResponse = vi.fn();

            await workerCallbacks.onTokenRequest?.(
                { type: 'tokenRequest', requestId: 'token-request', source: 'vscode' },
                postResponse,
                () => true,
            );

            expect(postResponse).toHaveBeenCalledExactlyOnceWith({
                type: 'tokenError',
                requestId: 'token-request',
                error: 'Failed to obtain a Microsoft Entra ID token.',
                reason: 'refreshFailed',
            });
            expect(getRecentEntraTokenFailure(clusterId)).toMatchObject({
                cloudCategory: 'public',
                authMethod: 'interactive',
            });
            manager.dispose();
        },
    );

    it.each(['shell', 'playground'] as const)(
        'does not record a %s connection failure before credentials are available',
        async (surface): Promise<void> => {
            CredentialCache.deleteCredentials(clusterId);
            const manager =
                surface === 'shell'
                    ? new ShellSessionManager({ clusterId, clusterDisplayName: 'Test Cluster', databaseName: 'test' })
                    : new PlaygroundEvaluator();
            const postResponse = vi.fn();

            await workerCallbacks.onTokenRequest?.(
                { type: 'tokenRequest', requestId: 'token-request', source: 'vscode' },
                postResponse,
                () => true,
            );

            expect(postResponse).not.toHaveBeenCalled();
            expect(mockGetSessionFromVSCode).not.toHaveBeenCalled();
            expect(getRecentEntraTokenFailure(clusterId)).toBeUndefined();
            manager.dispose();
        },
    );
});

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { afterEach, beforeEach, describe, expect, it, vi, type Mock, type MockInstance } from 'vitest';

import { rewriteSrvUri } from '@documentdb-js/srv-resolver';
import { UserCancelledError, type IActionContext, type ITelemetryContext } from '@microsoft/vscode-azext-utils';
import { MongoClient } from 'mongodb';
import * as path from 'path';
import * as vscode from 'vscode';
import * as workerThreads from 'worker_threads';
import { Worker } from 'worker_threads';
import { ext } from '../../extensionVariables';
import { traceAuthFlow, type AuthTraceContext } from '../../utils/authTrace';
import { AuthMethodId } from '../auth/AuthMethod';
import * as tokenResource from '../auth/documentdbTokenResource';
import {
    getRecentEntraTokenFailure,
    recordEntraTokenFailure,
    resetEntraTokenFailuresForTests,
} from '../auth/entraErrors/entraTokenFailures';
import * as entraSession from '../auth/entraSession';
import * as managedIdentityProvider from '../auth/managedIdentityTokenProvider';
import { EntraDestinationRejectedError } from '../auth/oidcAllowedHosts';
import { WorkerTokenRelay } from '../auth/WorkerTokenRelay';
import { ClustersClient } from '../ClustersClient';
import { ConnectionUnavailableError } from '../ConnectionUnavailableError';
import { CredentialCache } from '../CredentialCache';
import { ShellSessionManager } from '../shell/ShellSessionManager';
import {
    prepareDriverConnectionString,
    type PreparedDriverConnectionString,
} from '../srv/prepareDriverConnectionString';
import { PlaygroundEvaluator } from './PlaygroundEvaluator';
import {
    WorkerSessionManager,
    type WorkerSessionCallbacks,
    type WorkerStartupTelemetryContext,
} from './WorkerSessionManager';
import { getWorkerAuthReason, type MainToWorkerMessage } from './workerTypes';

interface RecordedTelemetry {
    readonly eventName: string;
    readonly telemetry: ITelemetryContext;
    error?: unknown;
}

const mockTelemetryEvents: RecordedTelemetry[] = [];

vi.mock('@microsoft/vscode-azext-utils', async () => {
    const actual = await vi.importActual<{ UserCancelledError: typeof UserCancelledError }>(
        '@microsoft/vscode-azext-utils',
    );
    return {
        ...actual,
        callWithTelemetryAndErrorHandling: vi.fn(
            async (eventName: string, callback: (context: IActionContext) => Promise<unknown>): Promise<unknown> => {
                const context = {
                    telemetry: { properties: {}, measurements: {} },
                    errorHandling: { issueProperties: {} },
                    valuesToMask: [],
                } as unknown as IActionContext;
                const event: RecordedTelemetry = { eventName, telemetry: context.telemetry };
                const startedAt = Date.now();
                try {
                    const result = await callback(context);
                    context.telemetry.properties.result = 'Succeeded';
                    return result;
                } catch (error) {
                    event.error = error;
                    if (error instanceof actual.UserCancelledError) {
                        context.telemetry.properties.result = 'Canceled';
                        return undefined;
                    }
                    context.telemetry.properties.result = 'Failed';
                    if (context.errorHandling.rethrow) {
                        throw error;
                    }
                    return undefined;
                } finally {
                    context.telemetry.measurements.duration = (Date.now() - startedAt) / 1000;
                    mockTelemetryEvents.push(event);
                }
            },
        ),
    };
});

vi.mock('../../extensionVariables', () => ({
    ext: {
        context: { extensionPath: '/extension-root' },
        outputChannel: {
            trace: vi.fn(),
            info: vi.fn(),
            warn: vi.fn(),
            error: vi.fn(),
        },
    },
}));

vi.mock('../srv/prepareDriverConnectionString', () => ({
    prepareDriverConnectionString: vi.fn(),
}));

vi.mock('../CredentialCache', () => ({
    CredentialCache: {
        getCredentials: vi.fn(),
        getConnectionStringWithPassword: vi.fn(),
        getConnectionUser: vi.fn(),
    },
}));

vi.mock('../../utils/workspacUtils', () => ({
    getConnectionTimeoutMs: vi.fn().mockReturnValue(30000),
    getBatchSizeSetting: vi.fn().mockReturnValue(20),
}));

// Mock worker_threads — the WorkerSessionManager creates Worker instances
vi.mock('worker_threads', () => {
    const mockPostMessage = vi.fn();
    const mockTerminate = vi.fn().mockResolvedValue(0);
    const listeners = new Map<string, ((...args: unknown[]) => void)[]>();

    const MockWorker = vi.fn().mockImplementation(function () {
        return {
            postMessage: mockPostMessage,
            terminate: mockTerminate,
            on: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
                const existing = listeners.get(event) ?? [];
                existing.push(handler);
                listeners.set(event, existing);
            }),
            _emit: (event: string, ...args: unknown[]) => {
                const handlers = listeners.get(event) ?? [];
                for (const handler of handlers) {
                    handler(...args);
                }
            },
            _listeners: listeners,
        };
    });

    return {
        Worker: MockWorker,
        _mockPostMessage: mockPostMessage,
        _mockTerminate: mockTerminate,
        _getListeners: (): Map<string, ((...args: unknown[]) => void)[]> => listeners,
        _resetListeners: (): void => {
            listeners.clear();
        },
    };
});

describe('WorkerSessionManager', () => {
    let callbacks: WorkerSessionCallbacks;

    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(vscode.workspace.onDidChangeConfiguration).mockReset();
        vi.mocked(vscode.workspace.getConfiguration).mockReturnValue({
            get: vi.fn().mockReturnValue(undefined),
            inspect: vi.fn().mockReturnValue(undefined),
        } as unknown as vscode.WorkspaceConfiguration);
        mockTelemetryEvents.length = 0;
        vi.mocked(prepareDriverConnectionString).mockImplementation(async (input) => ({
            connectionString: input.connectionString,
            options: input.options,
            srvResolution: 'notSrv',
        }));
        // Reset listeners between tests
        const wt = workerThreads as unknown as { _resetListeners: () => void };
        wt._resetListeners();

        callbacks = {
            onConsoleOutput: vi.fn(),
            onLog: vi.fn(),
            onTokenRequest: vi.fn(),
            onWorkerExit: vi.fn(),
        };
    });

    describe('initial state', () => {
        it('starts in idle state', () => {
            const manager = new WorkerSessionManager(callbacks);
            expect(manager.workerState).toBe('idle');
            expect(manager.workerClusterId).toBeUndefined();
            expect(manager.isAlive).toBe(false);
        });

        it('isConnectedTo returns false when no worker exists', () => {
            const manager = new WorkerSessionManager(callbacks);
            expect(manager.isConnectedTo('cluster-1')).toBe(false);
        });
    });

    describe('dispose', () => {
        it('can be disposed without errors when no worker is running', () => {
            const manager = new WorkerSessionManager(callbacks);
            expect(() => manager.dispose()).not.toThrow();
        });

        it('resets state on dispose', () => {
            const manager = new WorkerSessionManager(callbacks);
            manager.dispose();
            expect(manager.workerState).toBe('idle');
            expect(manager.workerClusterId).toBeUndefined();
            expect(manager.isAlive).toBe(false);
        });
    });

    describe('killWorker', () => {
        it('can be called when no worker is running', () => {
            const manager = new WorkerSessionManager(callbacks);
            expect(() => manager.killWorker()).not.toThrow();
        });
    });

    describe('initialization timeout', () => {
        it('explains the failed connection and identifies the timeout setting', async () => {
            vi.useFakeTimers();
            const manager = new WorkerSessionManager(callbacks);
            const initPromise = manager.ensureWorker(
                'cluster-1',
                {
                    type: 'init',
                    requestId: '',
                    connectionString: 'mongodb://cluster-1:27017',
                    clientOptions: {} as never,
                    databaseName: 'testdb',
                    authMechanism: 'NativeAuth',
                },
                1000,
            );

            await Promise.resolve();
            expect(vi.mocked(Worker)).toHaveBeenCalledWith(path.join('/extension-root', 'playgroundWorker.mjs'));

            vi.advanceTimersByTime(1000);

            await expect(initPromise).rejects.toMatchObject({
                message:
                    'Operation timed out after 1 seconds. Last startup stage: Starting worker (1.0 seconds in this stage).',
                settingKey: 'documentDB.connectionTimeout',
                settingsHint: 'The connection did not finish in time. You can increase the timeout in Settings:',
            });
            vi.useRealTimers();
        });
    });

    describe('host DNS preparation', (): void => {
        const originalUri = 'mongodb+srv://cluster.mongocluster.cosmos.azure.us/?srvMaxHosts=1';
        const rewrittenUri = 'mongodb://resolved.mongocluster.cosmos.azure.com:10260/?tls=true';

        function initMessage(persistent = false): Extract<MainToWorkerMessage, { type: 'init' }> {
            return {
                type: 'init',
                requestId: '',
                connectionString: originalUri,
                clientOptions: { serverSelectionTimeoutMS: 4000, tlsAllowInvalidCertificates: true },
                databaseName: 'testdb',
                authMechanism: 'NoAuth',
                persistent,
            };
        }

        function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
            let resolve!: (value: T) => void;
            const promise = new Promise<T>((res): void => {
                resolve = res;
            });
            return { promise, resolve };
        }

        function workerMock(): {
            postMessage: Mock;
            _emit: (event: string, ...args: unknown[]) => void;
        } {
            return vi.mocked(Worker).mock.results.at(-1)?.value as ReturnType<typeof workerMock>;
        }

        function replyInit(): Extract<MainToWorkerMessage, { type: 'init' }> {
            const worker = workerMock();
            const posted = worker.postMessage.mock.calls.at(-1)?.[0] as Extract<MainToWorkerMessage, { type: 'init' }>;
            worker._emit('message', { type: 'initResult', requestId: posted.requestId, success: true });
            return posted;
        }

        function startupEvent(): RecordedTelemetry {
            return mockTelemetryEvents.find((event) => event.eventName === 'worker.startup')!;
        }

        it.each(['MicrosoftEntraID', 'ManagedIdentity'] as const)(
            'rejects mixed saved %s destinations before preparing SRV or spawning',
            async (authMechanism): Promise<void> => {
                const manager = new WorkerSessionManager(callbacks);
                await expect(
                    manager.ensureWorker('cluster-id', {
                        ...initMessage(),
                        authMechanism,
                        connectionString:
                            'mongodb://cluster.mongocluster.cosmos.azure.com,attacker.cloudapp.azure.com/',
                    }),
                ).rejects.toBeInstanceOf(EntraDestinationRejectedError);
                expect(prepareDriverConnectionString).not.toHaveBeenCalled();
                expect(Worker).not.toHaveBeenCalled();
                expect(startupEvent().telemetry.properties).toMatchObject({
                    entraDestinationClass: 'otherAzure',
                    microsoftCloudDomain: 'true',
                    serviceLabel: 'false',
                    result: 'Failed',
                });
                expect(JSON.stringify(startupEvent())).not.toMatch(/attacker|mongodb:\/\//);
                manager.dispose();
            },
        );

        it('does not serialize a malformed machine suffix', async (): Promise<void> => {
            vi.mocked(vscode.workspace.getConfiguration).mockReturnValue({
                inspect: vi.fn().mockReturnValue({ globalValue: { hostnameSuffix: { invalid: true } } }),
            } as unknown as vscode.WorkspaceConfiguration);
            const manager = new WorkerSessionManager(callbacks);
            const initializing = manager.ensureWorker('cluster-id', {
                ...initMessage(),
                authMechanism: 'ManagedIdentity',
            });
            await Promise.resolve();
            const posted = replyInit();
            await initializing;
            expect(posted.oidcDestinationPolicy?.customHostnameSuffix).toBeUndefined();
            manager.dispose();
        });

        it('restores a worker destination rejection as the explicit localized error', async (): Promise<void> => {
            const manager = new WorkerSessionManager(callbacks);
            const initializing = manager.ensureWorker('cluster-id', {
                ...initMessage(),
                authMechanism: 'ManagedIdentity',
            });
            await Promise.resolve();
            const worker = workerMock();
            const posted = worker.postMessage.mock.calls.at(-1)?.[0] as Extract<MainToWorkerMessage, { type: 'init' }>;
            worker._emit('message', {
                type: 'initResult',
                requestId: posted.requestId,
                success: false,
                error: "Microsoft Entra ID isn't allowed for this server.",
                errorName: 'EntraDestinationRejectedError',
            });
            await expect(initializing).rejects.toBeInstanceOf(EntraDestinationRejectedError);
            manager.dispose();
        });

        it('passes the configured custom hostname suffix to the worker allowlist', async (): Promise<void> => {
            vi.mocked(vscode.workspace.getConfiguration).mockReturnValue({
                get: vi.fn().mockReturnValue({ hostnameSuffix: '.database.example.com' }),
                inspect: vi.fn().mockReturnValue({ globalValue: { hostnameSuffix: '.database.example.com' } }),
            } as unknown as vscode.WorkspaceConfiguration);
            const manager = new WorkerSessionManager(callbacks);
            const initializing = manager.ensureWorker(
                'cluster-id',
                {
                    ...initMessage(),
                    authMechanism: 'MicrosoftEntraID',
                    connectionString: 'mongodb://cluster.database.example.com/',
                },
                1000,
            );
            await Promise.resolve();
            const posted = replyInit();
            await initializing;
            expect(posted.oidcDestinationPolicy?.customHostnameSuffix).toBe('database.example.com');
            manager.dispose();
        });

        it('revokes custom trust permanently on normalized suffix changes without worker messages', async (): Promise<void> => {
            let suffix = '.database.example.com';
            vi.mocked(vscode.workspace.getConfiguration).mockReturnValue({
                inspect: vi.fn(() => ({ globalValue: { hostnameSuffix: suffix } })),
            } as unknown as vscode.WorkspaceConfiguration);
            let changed!: (event: vscode.ConfigurationChangeEvent) => void;
            const dispose = vi.fn();
            vi.mocked(vscode.workspace.onDidChangeConfiguration).mockImplementation((listener) => {
                changed = listener;
                return { dispose };
            });
            const manager = new WorkerSessionManager(callbacks);
            const initializing = manager.ensureWorker('custom', {
                ...initMessage(),
                authMechanism: 'ManagedIdentity',
                connectionString: 'mongodb+srv://original.database.example.com/',
            });
            await Promise.resolve();
            const posted = replyInit();
            await initializing;
            const policy = posted.oidcDestinationPolicy!;
            expect(policy.originalConnectionString).toBe('mongodb+srv://original.database.example.com/');
            const revoked = new Int32Array(policy.revoked);
            const notify = (): void => changed({ affectsConfiguration: () => true } as vscode.ConfigurationChangeEvent);
            const worker = workerMock();
            worker.postMessage.mockClear();
            suffix = ' DATABASE.EXAMPLE.COM ';
            notify();
            expect(Atomics.load(revoked, 0)).toBe(0);
            suffix = 'example.com';
            notify();
            expect(Atomics.load(revoked, 0)).toBe(1);
            suffix = 'database.example.com';
            notify();
            expect(Atomics.load(revoked, 0)).toBe(1);
            expect(worker.postMessage).not.toHaveBeenCalled();
            manager.dispose();
            expect(dispose).toHaveBeenCalledTimes(1);
        });

        it('does not subscribe or revoke built-in-only generations for unrelated custom settings', async (): Promise<void> => {
            const manager = new WorkerSessionManager(callbacks);
            const initializing = manager.ensureWorker('built-in', {
                ...initMessage(),
                authMechanism: 'ManagedIdentity',
            });
            await Promise.resolve();
            const posted = replyInit();
            await initializing;
            const revoked = new Int32Array(posted.oidcDestinationPolicy!.revoked);
            expect(vscode.workspace.onDidChangeConfiguration).not.toHaveBeenCalled();
            expect(Atomics.load(revoked, 0)).toBe(0);
            manager.dispose();
            expect(Atomics.load(revoked, 0)).toBe(1);
        });

        it.each(['failedPreparation', 'failedInit', 'exit', 'shutdown', 'replacement'] as const)(
            'disposes the custom-policy listener and revokes before %s detaches the generation',
            async (lifecycle): Promise<void> => {
                vi.mocked(vscode.workspace.getConfiguration).mockReturnValue({
                    inspect: vi.fn(() => ({ globalValue: { hostnameSuffix: 'database.example.com' } })),
                } as unknown as vscode.WorkspaceConfiguration);
                const dispose = vi.fn();
                vi.mocked(vscode.workspace.onDidChangeConfiguration).mockReturnValue({ dispose });
                const manager = new WorkerSessionManager(callbacks);
                if (lifecycle === 'failedPreparation') {
                    vi.mocked(prepareDriverConnectionString).mockRejectedValueOnce(new Error('preparation failed'));
                }
                const initializing = manager.ensureWorker('custom', {
                    ...initMessage(),
                    authMechanism: 'MicrosoftEntraID',
                    connectionString: 'mongodb://original.database.example.com/',
                });
                if (lifecycle === 'failedPreparation') {
                    await expect(initializing).rejects.toThrow('preparation failed');
                    expect(dispose).toHaveBeenCalledTimes(1);
                    manager.dispose();
                    return;
                }
                await Promise.resolve();
                const worker = workerMock();
                const posted = worker.postMessage.mock.calls.at(-1)![0] as Extract<
                    MainToWorkerMessage,
                    { type: 'init' }
                >;
                const revoked = new Int32Array(posted.oidcDestinationPolicy!.revoked);
                if (lifecycle === 'failedInit') {
                    worker._emit('message', {
                        type: 'initResult',
                        requestId: posted.requestId,
                        success: false,
                        error: 'failed',
                    });
                    await expect(initializing).rejects.toThrow('failed');
                } else {
                    replyInit();
                    await initializing;
                    if (lifecycle === 'exit') {
                        worker._emit('exit', 1);
                    } else if (lifecycle === 'shutdown') {
                        const stopping = manager.shutdown();
                        expect(Atomics.load(revoked, 0)).toBe(1);
                        const shutdown = worker.postMessage.mock.calls.at(-1)![0] as MainToWorkerMessage;
                        worker._emit('message', { type: 'shutdownComplete', requestId: shutdown.requestId });
                        await stopping;
                    } else {
                        const replacing = manager.ensureWorker('replacement', {
                            ...initMessage(),
                            authMechanism: 'ManagedIdentity',
                            connectionString: 'mongodb://new.database.example.com/',
                        });
                        expect(Atomics.load(revoked, 0)).toBe(1);
                        await Promise.resolve();
                        const next = replyInit();
                        await replacing;
                        expect(next.oidcDestinationPolicy!.revoked).not.toBe(posted.oidcDestinationPolicy!.revoked);
                        expect(Atomics.load(new Int32Array(next.oidcDestinationPolicy!.revoked), 0)).toBe(0);
                    }
                }
                expect(Atomics.load(revoked, 0)).toBe(1);
                expect(dispose).toHaveBeenCalledTimes(1);
                manager.dispose();
            },
        );

        it('rejects revocation during pending preparation and cleans up its listener', async (): Promise<void> => {
            let suffix: string | undefined = 'database.example.com';
            vi.mocked(vscode.workspace.getConfiguration).mockReturnValue({
                inspect: vi.fn(() => ({ globalValue: { hostnameSuffix: suffix } })),
            } as unknown as vscode.WorkspaceConfiguration);
            let changed!: (event: vscode.ConfigurationChangeEvent) => void;
            const dispose = vi.fn();
            vi.mocked(vscode.workspace.onDidChangeConfiguration).mockImplementation((listener) => {
                changed = listener;
                return { dispose };
            });
            const pending = deferred<PreparedDriverConnectionString>();
            vi.mocked(prepareDriverConnectionString).mockReturnValueOnce(pending.promise);
            const manager = new WorkerSessionManager(callbacks);
            const initializing = manager.ensureWorker('custom', {
                ...initMessage(),
                authMechanism: 'ManagedIdentity',
                connectionString: 'mongodb+srv://original.database.example.com/',
            });
            suffix = undefined;
            changed({ affectsConfiguration: () => true } as vscode.ConfigurationChangeEvent);
            pending.resolve({
                connectionString: 'mongodb://resolved.database.example.com/',
                options: {},
                srvResolution: 'fallback',
            });
            await expect(initializing).rejects.toBeInstanceOf(EntraDestinationRejectedError);
            expect(Worker).not.toHaveBeenCalled();
            expect(dispose).toHaveBeenCalledTimes(1);
            manager.dispose();
        });

        it.each(['NativeAuth', 'NoAuth'] as const)(
            'strips conflicting OIDC before %s fallback so TXT authSource applies and explicit native authSource wins',
            async (authMechanism): Promise<void> => {
                for (const explicit of [false, true]) {
                    const original = `mongodb+srv://user:password@cluster.database.example.com/appdb?authMechanism=MONGODB-OIDC&authMechanismProperties=ENVIRONMENT:azure${explicit ? '&authSource=explicitdb' : ''}`;
                    vi.mocked(prepareDriverConnectionString).mockImplementationOnce(async (input) => {
                        expect(input.connectionString).not.toMatch(/authMechanism/i);
                        const rewritten = rewriteSrvUri({
                            connectionString: input.connectionString,
                            options: input.options,
                            srvRecords: [
                                { name: 'resolved.database.example.com', port: 10260, weight: 0, priority: 0 },
                            ],
                            txtRecords: [['authSource=authdb']],
                        });
                        return { ...rewritten, srvResolution: 'fallback' };
                    });
                    const manager = new WorkerSessionManager(callbacks);
                    const input = Object.freeze({ ...initMessage(), authMechanism, connectionString: original });
                    const initializing = manager.ensureWorker('native', input);
                    await Promise.resolve();
                    const posted = replyInit();
                    await initializing;
                    const client = new MongoClient(posted.connectionString, posted.clientOptions);
                    expect(client.options.credentials?.source).toBe(explicit ? 'explicitdb' : 'authdb');
                    expect(input.connectionString).toBe(original);
                    expect(posted.oidcDestinationPolicy).toBeUndefined();
                    manager.dispose();
                }
            },
        );

        it('posts only serializable prepared options without changing the input', async (): Promise<void> => {
            const input = Object.freeze({
                ...initMessage(),
                clientOptions: Object.freeze({ ...initMessage().clientOptions }),
            });
            const snapshot = JSON.parse(JSON.stringify(input)) as unknown;
            vi.mocked(prepareDriverConnectionString).mockResolvedValue({
                connectionString: rewrittenUri,
                options: {
                    serverSelectionTimeoutMS: 8000,
                    tls: true,
                    authMechanismProperties: { OIDC_CALLBACK: vi.fn() },
                },
                srvResolution: 'fallback',
            });
            const manager = new WorkerSessionManager(callbacks);
            const initializing = manager.ensureWorker('cluster-id', input, 1000, { sessionId: 'playground-session' });
            await Promise.resolve();
            const posted = replyInit();
            await initializing;

            expect(posted).toMatchObject({
                connectionString: rewrittenUri,
                clientOptions: { serverSelectionTimeoutMS: 8000, tls: true },
                oidcDestinationPolicy: undefined,
            });
            expect(() => structuredClone(posted)).not.toThrow();
            expect(input).toEqual(snapshot);
            expect(vi.mocked(prepareDriverConnectionString).mock.calls[0][0]).toMatchObject({
                connectionString: originalUri,
                surface: 'playground',
                correlation: { sessionId: 'playground-session', startupCorrelationId: posted.requestId },
                abortSignal: expect.any(AbortSignal),
            });
            manager.dispose();
        });

        it.each([
            ['playground', 'shutdown'],
            ['shell', 'killWorker'],
        ] as const)(
            'R2: %s %s during pending DNS rejects startup and never sends code',
            async (surface, method): Promise<void> => {
                const pending = deferred<PreparedDriverConnectionString>();
                vi.mocked(prepareDriverConnectionString).mockReturnValue(pending.promise);
                vi.mocked(CredentialCache.getCredentials).mockReturnValue({
                    clusterId: 'cluster-id',
                    authMechanism: AuthMethodId.NoAuth,
                    connectionString: originalUri,
                });
                const ensureSpy = vi.spyOn(WorkerSessionManager.prototype, 'ensureWorker');
                const evalSpy = vi.spyOn(WorkerSessionManager.prototype, 'sendEval');
                const session =
                    surface === 'shell'
                        ? new ShellSessionManager({
                              clusterId: 'cluster-id',
                              clusterDisplayName: 'Cluster',
                              databaseName: 'testdb',
                          })
                        : new PlaygroundEvaluator();
                try {
                    const evaluation =
                        session instanceof PlaygroundEvaluator
                            ? session.evaluate(
                                  { clusterId: 'cluster-id', clusterDisplayName: 'Cluster', databaseName: 'testdb' },
                                  'db.test.insertOne({})',
                              )
                            : session.evaluate('db.test.insertOne({})');
                    const ensuring = ensureSpy.mock.results.at(-1)?.value as Promise<void>;
                    const signal = vi.mocked(prepareDriverConnectionString).mock.calls[0][0].abortSignal;
                    expect(session.workerState).toBe('spawning');
                    expect(Worker).not.toHaveBeenCalled();
                    await session[method]();
                    expect(signal?.aborted).toBe(true);
                    expect(session.workerState).toBe('idle');
                    pending.resolve({ connectionString: rewrittenUri, options: {}, srvResolution: 'fallback' });
                    await expect(ensuring).rejects.toBeInstanceOf(UserCancelledError);
                    await expect(evaluation).rejects.toBeInstanceOf(UserCancelledError);
                    expect(Worker).not.toHaveBeenCalled();
                    expect(evalSpy).not.toHaveBeenCalled();
                    const wt = workerThreads as unknown as { _mockPostMessage: Mock };
                    expect(wt._mockPostMessage).not.toHaveBeenCalled();
                    expect(startupEvent().telemetry.properties).toMatchObject({
                        startupOutcome: 'canceled',
                        result: 'Canceled',
                    });
                    expect(session.workerState).toBe('idle');
                } finally {
                    session.dispose();
                    ensureSpy.mockRestore();
                    evalSpy.mockRestore();
                }
            },
        );

        it('does not let a canceled preparation terminate a newer startup', async (): Promise<void> => {
            const pending = deferred<PreparedDriverConnectionString>();
            vi.mocked(prepareDriverConnectionString).mockReturnValueOnce(pending.promise);
            const manager = new WorkerSessionManager(callbacks);
            const canceled = manager.ensureWorker('cluster-id', initMessage());
            manager.killWorker();
            const retry = manager.ensureWorker('cluster-id', initMessage());
            await Promise.resolve();
            replyInit();
            await retry;
            pending.resolve({ connectionString: rewrittenUri, options: {}, srvResolution: 'fallback' });
            await expect(canceled).rejects.toBeInstanceOf(UserCancelledError);
            expect(Worker).toHaveBeenCalledTimes(1);
            expect(manager.workerState).toBe('ready');
            manager.dispose();
        });

        it('rejects preparation failure with the same error object before creating a worker', async (): Promise<void> => {
            const error = Object.assign(new Error('querySrv EBADRESP private-host'), { code: 'EBADRESP' });
            vi.mocked(prepareDriverConnectionString).mockRejectedValue(error);
            const manager = new WorkerSessionManager(callbacks);
            await expect(manager.ensureWorker('cluster-id', initMessage())).rejects.toBe(error);
            expect(Worker).not.toHaveBeenCalled();
            expect(manager.workerState).toBe('idle');
            expect(startupEvent().telemetry.properties).toMatchObject({ startupOutcome: 'failed', result: 'Failed' });
            expect(JSON.stringify(startupEvent())).not.toContain('private-host');
        });

        it('starts the full init timeout only after preparation completes', async (): Promise<void> => {
            vi.useFakeTimers();
            const pending = deferred<PreparedDriverConnectionString>();
            vi.mocked(prepareDriverConnectionString).mockReturnValue(pending.promise);
            const manager = new WorkerSessionManager(callbacks);
            try {
                const initializing = manager.ensureWorker('cluster-id', initMessage(), 1000);
                vi.advanceTimersByTime(5000);
                expect(Worker).not.toHaveBeenCalled();
                pending.resolve({ connectionString: rewrittenUri, options: {}, srvResolution: 'fallback' });
                await Promise.resolve();
                expect(Worker).toHaveBeenCalledTimes(1);
                vi.advanceTimersByTime(999);
                expect(manager.workerState).toBe('spawning');
                replyInit();
                await initializing;
                expect(startupEvent().telemetry.measurements.timeoutMs).toBe(1000);
                expect(startupEvent().telemetry.measurements.duration).toBe(5.999);
            } finally {
                manager.dispose();
                vi.useRealTimers();
            }
        });

        it('passes the OIDC mechanism to preparation but not to the worker', async (): Promise<void> => {
            vi.mocked(prepareDriverConnectionString).mockImplementation(async (input) => ({
                connectionString: rewrittenUri,
                options: input.options,
                srvResolution: 'fallback',
            }));
            const manager = new WorkerSessionManager(callbacks);
            const initializing = manager.ensureWorker('cluster-id', {
                ...initMessage(),
                authMechanism: 'MicrosoftEntraID',
            });
            await vi.mocked(prepareDriverConnectionString).mock.results[0].value;
            const posted = replyInit();
            await initializing;
            expect(vi.mocked(prepareDriverConnectionString).mock.calls[0][0].options).toMatchObject({
                authMechanism: 'MONGODB-OIDC',
            });
            expect(posted.clientOptions).not.toHaveProperty('authMechanism');
            manager.dispose();
        });

        it('keeps the original SRV host in shell connection metadata used by the banner', async (): Promise<void> => {
            vi.mocked(CredentialCache.getCredentials).mockReturnValue({
                clusterId: 'cluster-id',
                authMechanism: AuthMethodId.NoAuth,
                connectionString: originalUri,
            });
            vi.mocked(prepareDriverConnectionString).mockResolvedValue({
                connectionString: rewrittenUri,
                options: {},
                srvResolution: 'fallback',
            });
            const session = new ShellSessionManager({
                clusterId: 'cluster-id',
                clusterDisplayName: 'Cluster',
                databaseName: 'testdb',
            });
            const initializing = session.initialize();
            await Promise.resolve();
            const posted = replyInit();
            const metadata = await initializing;
            expect(posted.connectionString).toBe(rewrittenUri);
            expect(metadata).toMatchObject({ host: 'cluster.mongocluster.cosmos.azure.us', additionalHostCount: 0 });
            session.dispose();
        });

        describe('diagnostic Shell startup', (): void => {
            const clusterId = 'diagnostic-cluster';
            const authenticationHolds = ['credentialsRejected', 'signInRequired', 'credentialsMissing'] as const;
            const blockingReasons = [
                'credentialsUpdating',
                'credentialsChanged',
                'identityChanged',
                'userDisconnected',
                'connectionRemoved',
                'unreachable',
            ] as const;
            let session: ShellSessionManager;
            let isolationSpies: MockInstance[];
            const reread = vi.fn<() => Promise<string | undefined>>();

            beforeEach((): void => {
                reread.mockReset().mockResolvedValue(originalUri);
                session = new ShellSessionManager(
                    { clusterId, clusterDisplayName: 'Cluster', databaseName: 'testdb' },
                    undefined,
                    {},
                    { connectionString: originalUri, reread },
                );
                isolationSpies = [
                    vi.spyOn(ClustersClient, 'getExpectedFingerprint'),
                    vi.spyOn(ClustersClient, 'getLastVerifiedIdentity'),
                    vi.spyOn(ClustersClient, 'getClient'),
                    vi.spyOn(ClustersClient, 'deleteClient'),
                    vi.spyOn(WorkerTokenRelay.prototype, 'relay'),
                    vi.spyOn(entraSession, 'getEntraSession'),
                    vi.spyOn(managedIdentityProvider, 'getManagedIdentityAccessToken'),
                    vi.spyOn(ClustersClient, 'unlatch'),
                ];
            });

            afterEach((): void => {
                try {
                    expect(CredentialCache.getCredentials).not.toHaveBeenCalled();
                    expect(CredentialCache.getConnectionStringWithPassword).not.toHaveBeenCalled();
                    expect(CredentialCache.getConnectionUser).not.toHaveBeenCalled();
                    for (const spy of isolationSpies) {
                        expect(spy).not.toHaveBeenCalled();
                    }
                } finally {
                    session.dispose();
                    for (const spy of isolationSpies) {
                        spy.mockRestore();
                    }
                    ClustersClient.unlatch(clusterId);
                }
            });

            it.each(authenticationHolds)(
                'spawns the real worker under %s without authentication or clearing the hold',
                async (reason): Promise<void> => {
                    ClustersClient.latch(clusterId, reason);
                    const initializing = session.initialize();
                    await vi.waitFor(() => expect(Worker).toHaveBeenCalledOnce());
                    const posted = replyInit();
                    await expect(initializing).resolves.toMatchObject({
                        authMechanism: 'NoAuth',
                        username: undefined,
                    });
                    expect(posted).toEqual({
                        type: 'init',
                        requestId: expect.any(String),
                        connectionString: originalUri,
                        databaseName: 'testdb',
                        authMechanism: 'NoAuth',
                        persistent: true,
                        clientOptions: {
                            serverSelectionTimeoutMS: undefined,
                            tlsAllowInvalidCertificates: undefined,
                            appName: undefined,
                            tls: undefined,
                        },
                        oidcDestinationPolicy: undefined,
                    });
                    workerMock()._emit('message', { type: 'tokenRequest', requestId: 'unexpected-token' });
                    await Promise.resolve();
                    expect(workerMock().postMessage).toHaveBeenCalledOnce();
                    expect(session.pinnedEntraIdentity).toBeUndefined();
                    expect(session.isInitialized).toBe(true);
                    expect(ClustersClient.getLatchReason(clusterId)).toBe(reason);
                },
            );

            it.each(authenticationHolds)(
                'keeps ordinary NoAuth worker startup strict under %s',
                async (reason): Promise<void> => {
                    ClustersClient.latch(clusterId, reason);
                    const manager = new WorkerSessionManager(callbacks);
                    try {
                        await expect(manager.ensureWorker(clusterId, initMessage())).rejects.toMatchObject({ reason });
                        expect(prepareDriverConnectionString).not.toHaveBeenCalled();
                        expect(Worker).not.toHaveBeenCalled();
                        expect(ClustersClient.getLatchReason(clusterId)).toBe(reason);
                    } finally {
                        manager.dispose();
                    }
                },
            );

            it.each(blockingReasons)('blocks %s before diagnostic startup', async (reason): Promise<void> => {
                ClustersClient.latch(clusterId, reason);
                await expect(session.initialize()).rejects.toMatchObject({ reason });
                expect(reread).not.toHaveBeenCalled();
                expect(prepareDriverConnectionString).not.toHaveBeenCalled();
                expect(Worker).not.toHaveBeenCalled();
                expect(ClustersClient.getLatchReason(clusterId)).toBe(reason);
            });

            it.each(blockingReasons)(
                'blocks %s introduced during diagnostic worker preparation',
                async (reason): Promise<void> => {
                    ClustersClient.latch(clusterId, 'credentialsRejected');
                    const pending = deferred<PreparedDriverConnectionString>();
                    vi.mocked(prepareDriverConnectionString).mockReturnValueOnce(pending.promise);
                    const initializing = session.initialize();
                    await vi.waitFor(() => expect(prepareDriverConnectionString).toHaveBeenCalledOnce());
                    ClustersClient.latch(clusterId, reason);
                    pending.resolve({ connectionString: originalUri, options: {}, srvResolution: 'notSrv' });
                    await expect(initializing).rejects.toBeInstanceOf(ConnectionUnavailableError);
                    await expect(initializing).rejects.toMatchObject({ reason });
                    expect(Worker).not.toHaveBeenCalled();
                    expect(session.isInitialized).toBe(false);
                    expect(ClustersClient.getLatchReason(clusterId)).toBe(reason);
                },
            );

            it.each(['abort', 'epoch'] as const)(
                'preserves the %s guard during diagnostic worker preparation',
                async (guard): Promise<void> => {
                    ClustersClient.latch(clusterId, 'credentialsRejected');
                    const pending = deferred<PreparedDriverConnectionString>();
                    vi.mocked(prepareDriverConnectionString).mockReturnValueOnce(pending.promise);
                    const initializing = session.initialize();
                    await vi.waitFor(() => expect(prepareDriverConnectionString).toHaveBeenCalledOnce());
                    if (guard === 'abort') {
                        session.killWorker();
                        expect(vi.mocked(prepareDriverConnectionString).mock.calls[0][0].abortSignal?.aborted).toBe(
                            true,
                        );
                    } else {
                        ClustersClient.invalidate(clusterId);
                    }
                    pending.resolve({ connectionString: originalUri, options: {}, srvResolution: 'notSrv' });
                    await expect(initializing).rejects.toBeInstanceOf(UserCancelledError);
                    expect(Worker).not.toHaveBeenCalled();
                    expect(session.isInitialized).toBe(false);
                    expect(ClustersClient.getLatchReason(clusterId)).toBe('credentialsRejected');
                },
            );

            it('preserves the original preparation failure through diagnostic startup', async (): Promise<void> => {
                ClustersClient.latch(clusterId, 'credentialsRejected');
                const failure = new Error('DNS preparation failed');
                vi.mocked(prepareDriverConnectionString).mockRejectedValueOnce(failure);
                await expect(session.initialize()).rejects.toBe(failure);
                expect(prepareDriverConnectionString).toHaveBeenCalledOnce();
                expect(Worker).not.toHaveBeenCalled();
                expect(ClustersClient.getLatchReason(clusterId)).toBe('credentialsRejected');
            });
        });
    });

    describe('worker token relay environment binding', () => {
        const originalEnvironment = {
            providerId: 'microsoft-sovereign-cloud',
            cloudName: 'CustomCloud',
            authority: 'https://authority.example.com/original/',
        };
        const resolvedResource = {
            resource: 'https://database.example.com',
            scope: 'https://database.example.com/.default',
            cloudCategory: 'custom',
            reason: 'customLoginHost',
            details: {
                flow: 'interactive',
                tokenResource: 'https://database.example.com',
            },
        } as const;

        function createRelay(clusterId: string): WorkerTokenRelay {
            return new WorkerTokenRelay(
                clusterId,
                {
                    type: 'init',
                    requestId: '',
                    connectionString: 'mongodb://cluster.mongocluster.cosmos.azure.com/',
                    clientOptions: {},
                    databaseName: 'test',
                    authMechanism: 'MicrosoftEntraID',
                },
                ClustersClient.getEpoch(clusterId),
                'relay-id',
                undefined,
            );
        }

        it.each([
            ['provider', (environment: typeof originalEnvironment) => ({ ...environment, providerId: 'changed' })],
            ['cloud', (environment: typeof originalEnvironment) => ({ ...environment, cloudName: 'AzureCloud' })],
            [
                'authority',
                (environment: typeof originalEnvironment) => ({
                    ...environment,
                    authority: 'https://authority.example.com/changed/',
                }),
            ],
        ] as const)('rejects later %s drift against the cached audience environment', async (_name, change) => {
            let environment: typeof originalEnvironment = originalEnvironment;
            const environmentSpy = vi
                .spyOn(entraSession, 'readEntraSignInEnvironment')
                .mockImplementation(() => environment);
            const resolver = vi
                .spyOn(tokenResource, 'resolveInteractiveTokenResource')
                .mockResolvedValue(resolvedResource);
            const lookup = vi.spyOn(entraSession, 'getEntraSession').mockResolvedValue({
                id: 'session-id',
                accessToken: 'access-token',
                account: { id: 'account-id', label: 'Account' },
                scopes: [],
            });
            const relay = createRelay(`relay-environment-${_name}`);
            const responses: MainToWorkerMessage[] = [];
            try {
                await relay.relay(
                    { type: 'tokenRequest', requestId: 'first' },
                    (response) => responses.push(response),
                    () => true,
                );
                environment = change(environment);
                await relay.relay(
                    { type: 'tokenRequest', requestId: 'second' },
                    (response) => responses.push(response),
                    () => true,
                );

                expect(responses).toEqual([
                    { type: 'tokenResponse', requestId: 'first', accessToken: 'access-token' },
                    expect.objectContaining({
                        type: 'tokenError',
                        requestId: 'second',
                        reason: 'signInRequired',
                    }),
                ]);
                expect(resolver).toHaveBeenCalledTimes(1);
                expect(lookup).toHaveBeenCalledTimes(1);
            } finally {
                environmentSpy.mockRestore();
                resolver.mockRestore();
                lookup.mockRestore();
            }
        });

        it('fails closed when the cached audience environment cannot be read later', async () => {
            let readable = true;
            const environmentSpy = vi.spyOn(entraSession, 'readEntraSignInEnvironment').mockImplementation(() => {
                if (!readable) {
                    throw new Error('private-configuration-cause');
                }
                return originalEnvironment;
            });
            const resolver = vi
                .spyOn(tokenResource, 'resolveInteractiveTokenResource')
                .mockResolvedValue(resolvedResource);
            const lookup = vi.spyOn(entraSession, 'getEntraSession').mockResolvedValue({
                id: 'session-id',
                accessToken: 'access-token',
                account: { id: 'account-id', label: 'Account' },
                scopes: [],
            });
            const relay = createRelay('relay-unreadable-environment');
            const responses: MainToWorkerMessage[] = [];
            try {
                await relay.relay(
                    { type: 'tokenRequest', requestId: 'first' },
                    (response) => responses.push(response),
                    () => true,
                );
                readable = false;
                await relay.relay(
                    { type: 'tokenRequest', requestId: 'second' },
                    (response) => responses.push(response),
                    () => true,
                );

                expect(responses.at(-1)).toMatchObject({
                    type: 'tokenError',
                    requestId: 'second',
                    reason: 'signInRequired',
                });
                expect(resolver).toHaveBeenCalledTimes(1);
                expect(lookup).toHaveBeenCalledTimes(1);
                expect(JSON.stringify(responses)).not.toContain('private-configuration-cause');
            } finally {
                environmentSpy.mockRestore();
                resolver.mockRestore();
                lookup.mockRestore();
            }
        });

        it('validates the environment when the Entra lookup rejects', async () => {
            const clusterId = 'relay-rejected-lookup';
            let environment: typeof originalEnvironment = originalEnvironment;
            const environmentSpy = vi
                .spyOn(entraSession, 'readEntraSignInEnvironment')
                .mockImplementation(() => environment);
            const resolver = vi
                .spyOn(tokenResource, 'resolveInteractiveTokenResource')
                .mockResolvedValue(resolvedResource);
            const lookup = vi.spyOn(entraSession, 'getEntraSession').mockImplementation(async () => {
                environment = {
                    ...environment,
                    authority: 'https://authority.example.com/changed/',
                };
                throw new Error('private-lookup-cause');
            });
            const relay = createRelay(clusterId);
            const responses: MainToWorkerMessage[] = [];
            const startupProperties: Record<string, string> = {};
            recordEntraTokenFailure(clusterId, { cloudCategory: 'custom', authMethod: 'interactive' });
            const priorFailure = getRecentEntraTokenFailure(clusterId);
            try {
                await relay.relay(
                    { type: 'tokenRequest', requestId: 'rejected' },
                    (response) => responses.push(response),
                    () => true,
                    undefined,
                    { startupCorrelationId: 'relay-startup', surface: 'playground', startupProperties },
                );

                expect(responses).toEqual([
                    expect.objectContaining({
                        type: 'tokenError',
                        requestId: 'rejected',
                        reason: 'signInRequired',
                    }),
                ]);
                expect(getRecentEntraTokenFailure(clusterId)).toBe(priorFailure);
                expect(startupProperties.entraFailureKind).not.toBe('tokenAcquisitionFailed');
                expect(JSON.stringify(responses)).not.toContain('private-lookup-cause');
            } finally {
                resetEntraTokenFailuresForTests();
                environmentSpy.mockRestore();
                resolver.mockRestore();
                lookup.mockRestore();
            }
        });

        it.each(['oldWorker', 'epoch'] as const)(
            'does not validate or diagnose a rejected lookup from a stale %s',
            async (staleBy) => {
                const clusterId = `relay-stale-${staleBy}`;
                let current = true;
                const environmentSpy = vi
                    .spyOn(entraSession, 'readEntraSignInEnvironment')
                    .mockReturnValue(originalEnvironment);
                const resolver = vi
                    .spyOn(tokenResource, 'resolveInteractiveTokenResource')
                    .mockResolvedValue(resolvedResource);
                let signalStarted!: () => void;
                const started = new Promise<void>((resolve) => {
                    signalStarted = resolve;
                });
                let rejectLookup!: () => void;
                const lookup = vi.spyOn(entraSession, 'getEntraSession').mockImplementation(
                    async () =>
                        await new Promise<vscode.AuthenticationSession | undefined>((_, reject) => {
                            rejectLookup = () => reject(new Error('obsolete lookup failure'));
                            signalStarted();
                        }),
                );
                const relay = createRelay(clusterId);
                const responses: MainToWorkerMessage[] = [];
                recordEntraTokenFailure(clusterId, { cloudCategory: 'china', authMethod: 'interactive' });
                const priorFailure = getRecentEntraTokenFailure(clusterId);
                try {
                    const relaying = relay.relay(
                        { type: 'tokenRequest', requestId: 'stale' },
                        (response) => responses.push(response),
                        () => current,
                    );
                    const outcome =
                        staleBy === 'epoch' ? expect(relaying).rejects.toBeInstanceOf(UserCancelledError) : relaying;
                    await started;
                    const readsBeforeRejection = environmentSpy.mock.calls.length;
                    if (staleBy === 'oldWorker') {
                        current = false;
                    } else {
                        ClustersClient.invalidate(clusterId);
                    }
                    rejectLookup();
                    await outcome;

                    expect(responses).toEqual([]);
                    expect(environmentSpy).toHaveBeenCalledTimes(readsBeforeRejection);
                    expect(getRecentEntraTokenFailure(clusterId)).toBe(priorFailure);
                } finally {
                    resetEntraTokenFailuresForTests();
                    environmentSpy.mockRestore();
                    resolver.mockRestore();
                    lookup.mockRestore();
                }
            },
        );
    });

    describe('startup tracking', () => {
        let trace: MockInstance;

        beforeEach(() => {
            vi.useFakeTimers();
            trace = vi.spyOn(ext.outputChannel, 'trace');
        });

        afterEach(() => {
            trace.mockRestore();
            vi.useRealTimers();
        });

        function startupEvent(): RecordedTelemetry {
            const events = mockTelemetryEvents.filter((event) => event.eventName === 'worker.startup');
            expect(events).toHaveLength(1);
            return events[0];
        }

        async function startWorker(
            persistent: boolean = true,
            telemetryContext: WorkerStartupTelemetryContext = {},
            manager: WorkerSessionManager = new WorkerSessionManager(callbacks),
        ): Promise<{
            manager: WorkerSessionManager;
            initPromise: Promise<void>;
            requestId: string;
            worker: { _emit: (event: string, ...args: unknown[]) => void };
        }> {
            const initPromise = manager.ensureWorker(
                'test-cluster',
                {
                    type: 'init',
                    requestId: '',
                    connectionString:
                        'mongodb://private-user:private-password@private-host.mongocluster.cosmos.azure.com:27017',
                    clientOptions: {},
                    databaseName: 'private-database',
                    authMechanism: 'MicrosoftEntraID',
                    tenantId: 'private-tenant',
                    persistent,
                },
                1000,
                telemetryContext,
            );
            await Promise.resolve();
            const worker = vi.mocked(Worker).mock.results.at(-1)?.value as {
                postMessage: Mock;
                _emit: (event: string, ...args: unknown[]) => void;
            };
            const initMessage = worker.postMessage.mock.calls.at(-1)?.[0] as MainToWorkerMessage;
            return { manager, initPromise, requestId: initMessage.requestId, worker };
        }

        it.each([true, false])(
            'counts only checked post-startup Entra relay outcomes (persistent=%s)',
            async (persistent) => {
                const clusterId = 'test-cluster';
                const environment = {
                    providerId: 'microsoft',
                    cloudName: 'AzureCloud',
                    authority: 'https://login.microsoftonline.com/',
                };
                const readEnvironment = vi
                    .spyOn(entraSession, 'readEntraSignInEnvironment')
                    .mockReturnValue(environment);
                const resolveResource = vi.spyOn(tokenResource, 'resolveInteractiveTokenResource').mockResolvedValue({
                    cloudCategory: 'public',
                    reason: 'host',
                    scope: 'test-scope',
                    resource: 'test-resource',
                    details: {},
                });
                const account = { id: 'test-account', label: 'Test account' };
                const now = 1_800_000_000;
                vi.setSystemTime(now * 1000);
                const accessToken = `header.${Buffer.from(JSON.stringify({ iat: now - 60, exp: now + 3540 })).toString('base64url')}.signature`;
                const session = { id: 'test-session', account, accessToken, scopes: [] };
                const getSession = vi.spyOn(entraSession, 'getEntraSession').mockResolvedValue(session);
                const relay = new WorkerTokenRelay(
                    clusterId,
                    {
                        type: 'init',
                        requestId: '',
                        connectionString: 'mongodb://example.mongocluster.cosmos.azure.com/',
                        clientOptions: {},
                        databaseName: 'test',
                        authMechanism: AuthMethodId.MicrosoftEntraID,
                        persistent,
                    },
                    ClustersClient.getEpoch(clusterId),
                    'relay-id',
                    undefined,
                );
                const onTokenRequest = vi.fn<NonNullable<WorkerSessionCallbacks['onTokenRequest']>>(
                    relay.relay.bind(relay),
                );
                callbacks.onTokenRequest = onTokenRequest;
                const manager = new WorkerSessionManager(callbacks);
                try {
                    const active = await startWorker(persistent, {}, manager);
                    const request = async (requestId: string): Promise<void> => {
                        active.worker._emit('message', { type: 'tokenRequest', requestId });
                        await onTokenRequest.mock.results.at(-1)?.value;
                    };
                    const renewalEvents = (): RecordedTelemetry[] =>
                        mockTelemetryEvents.filter(({ eventName }) => eventName === 'connection.tokenRenewal');
                    await request('startup-lookup');
                    await request('another-startup-lookup');
                    expect(renewalEvents()).toEqual([]);
                    active.worker._emit('message', { type: 'initResult', requestId: active.requestId, success: true });
                    await active.initPromise;

                    await request('renewal-with-lifetime');
                    getSession.mockResolvedValueOnce({ ...session, accessToken: 'opaque-test-token' });
                    await request('opaque-renewal');
                    getSession.mockResolvedValueOnce(undefined);
                    await request('missing-session');
                    getSession.mockResolvedValueOnce({ ...session, account: { ...account, id: 'different-account' } });
                    await request('identity-mismatch');
                    readEnvironment.mockReturnValueOnce({ ...environment, providerId: 'microsoft-sovereign-cloud' });
                    await request('provider-changed');
                    getSession.mockRejectedValueOnce(new Error('test provider failure'));
                    await request('refresh-failed');
                    getSession.mockRejectedValueOnce(new UserCancelledError());
                    await request('canceled-lookup');
                    const driverAbortFlag = new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT);
                    getSession.mockImplementationOnce(async () => {
                        Atomics.store(new Int32Array(driverAbortFlag), 0, 1);
                        return session;
                    });
                    active.worker._emit('message', {
                        type: 'tokenRequest',
                        requestId: 'driver-stopped-waiting',
                        driverAbortFlag,
                    });
                    await onTokenRequest.mock.results.at(-1)?.value;
                    ClustersClient.invalidate(clusterId);
                    await expect(request('stale-lookup')).rejects.toBeInstanceOf(UserCancelledError);

                    const surface = persistent ? 'shell' : 'playground';
                    expect(
                        renewalEvents().map(({ telemetry, error }) => [
                            telemetry.properties,
                            telemetry.measurements,
                            error,
                        ]),
                    ).toEqual([
                        [
                            { surface, renewalOutcome: 'returned', result: 'Succeeded' },
                            { tokenLifetimeSeconds: 3600, duration: 0 },
                            undefined,
                        ],
                        [{ surface, renewalOutcome: 'returned', result: 'Succeeded' }, { duration: 0 }, undefined],
                        [{ surface, renewalOutcome: 'noSession', result: 'Succeeded' }, { duration: 0 }, undefined],
                        [
                            { surface, renewalOutcome: 'identityMismatch', result: 'Succeeded' },
                            { duration: 0 },
                            undefined,
                        ],
                        [
                            { surface, renewalOutcome: 'providerChanged', result: 'Succeeded' },
                            { duration: 0 },
                            undefined,
                        ],
                        [{ surface, renewalOutcome: 'failed', result: 'Succeeded' }, { duration: 0 }, undefined],
                        [{ surface, renewalOutcome: 'timedOut', result: 'Succeeded' }, { duration: 0 }, undefined],
                    ]);
                } finally {
                    manager.dispose();
                    getSession.mockRestore();
                    resolveResource.mockRestore();
                    readEnvironment.mockRestore();
                }
            },
        );

        it.each(['signInRequired', 'identityMismatch', 'destinationRejected', 'refreshFailed'] as const)(
            'reconstructs %s at both boundaries and marks a warm worker broken',
            async (reason): Promise<void> => {
                const failed = await startWorker();
                failed.worker._emit('message', {
                    type: 'initResult',
                    requestId: failed.requestId,
                    success: false,
                    authReason: reason,
                });
                await expect(failed.initPromise).rejects.toSatisfy(
                    (error: unknown) => getWorkerAuthReason(error) === reason,
                );

                const active = await startWorker();
                active.worker._emit('message', { type: 'initResult', requestId: active.requestId, success: true });
                await active.initPromise;
                const evaluating = active.manager.sendEval({
                    type: 'eval',
                    requestId: '',
                    code: '1',
                    databaseName: 'test',
                    displayBatchSize: 20,
                });
                const worker = vi.mocked(Worker).mock.results.at(-1)?.value as { postMessage: Mock };
                const evaluation = worker.postMessage.mock.calls.at(-1)?.[0] as MainToWorkerMessage;
                active.worker._emit('message', {
                    type: 'evalError',
                    requestId: evaluation.requestId,
                    authReason: reason,
                });
                await expect(evaluating).rejects.toSatisfy((error: unknown) => getWorkerAuthReason(error) === reason);
                expect(active.manager.authFailure).toBe(reason);
                active.manager.dispose();
            },
        );

        it('does not deliver a held token reply after Disconnect replaces the worker', async (): Promise<void> => {
            let releaseOldReply!: () => void;
            const oldReply = new Promise<void>((resolve) => {
                releaseOldReply = resolve;
            });
            const onTokenRequest = vi.fn<NonNullable<WorkerSessionCallbacks['onTokenRequest']>>(
                async (message, postResponse) => {
                    if (message.requestId === 'old-token') {
                        await oldReply;
                    }
                    postResponse({
                        type: 'tokenResponse',
                        requestId: message.requestId,
                        accessToken: `${message.requestId}-access-token`,
                    });
                },
            );
            callbacks.onTokenRequest = onTokenRequest;
            const manager = new WorkerSessionManager(callbacks);
            try {
                const old = await startWorker(true, {}, manager);
                old.worker._emit('message', {
                    type: 'initResult',
                    requestId: old.requestId,
                    success: true,
                });
                await old.initPromise;

                old.worker._emit('message', { type: 'tokenRequest', requestId: 'old-token' });
                await vi.waitFor(() => expect(onTokenRequest).toHaveBeenCalledTimes(1));

                ClustersClient.latch('test-cluster', 'userDisconnected');
                manager.killWorker();
                ClustersClient.unlatch('test-cluster');

                const replacement = await startWorker(true, {}, manager);
                replacement.worker._emit('message', {
                    type: 'initResult',
                    requestId: replacement.requestId,
                    success: true,
                });
                await replacement.initPromise;

                releaseOldReply();
                await onTokenRequest.mock.results[0].value;
                const postMessage = (
                    workerThreads as unknown as {
                        _mockPostMessage: Mock;
                    }
                )._mockPostMessage;
                const tokenReplies = (): MainToWorkerMessage[] =>
                    postMessage.mock.calls
                        .map(([message]) => message as MainToWorkerMessage)
                        .filter((message) => message.type === 'tokenResponse');
                expect(tokenReplies()).toEqual([]);

                replacement.worker._emit('message', {
                    type: 'tokenRequest',
                    requestId: 'replacement-token',
                });
                await onTokenRequest.mock.results[1].value;
                expect(tokenReplies()).toEqual([
                    {
                        type: 'tokenResponse',
                        requestId: 'replacement-token',
                        accessToken: 'replacement-token-access-token',
                    },
                ]);
                expect(manager.isAlive).toBe(true);
            } finally {
                ClustersClient.unlatch('test-cluster');
                manager.dispose();
            }
        });

        it.each(['returned', 'failed'] as const)(
            'cancels a still-attached worker when an invalidated token lookup %s',
            async (outcome): Promise<void> => {
                const clusterId = 'test-cluster';
                const connectionString = 'mongodb://cluster.mongocluster.cosmos.azure.com/';
                const resolver = vi.spyOn(tokenResource, 'resolveManagedIdentityTokenResource').mockResolvedValue({
                    cloudCategory: 'public',
                    reason: 'host',
                    resource: 'https://ossrdbms-aad.database.windows.net',
                    scope: 'https://ossrdbms-aad.database.windows.net/.default',
                    details: {},
                });
                type Token = Awaited<ReturnType<typeof managedIdentityProvider.getManagedIdentityAccessToken>>;
                let signalStarted!: () => void;
                const started = new Promise<void>((resolve) => {
                    signalStarted = resolve;
                });
                let finishLookup!: () => void;
                const lookup = new Promise<Token>((resolve, reject) => {
                    finishLookup = (): void => {
                        if (outcome === 'returned') {
                            resolve({ accessToken: 'must-not-send', expiresOnTimestamp: 0 });
                        } else {
                            reject(new Error('obsolete provider failure'));
                        }
                    };
                });
                const provider = vi
                    .spyOn(managedIdentityProvider, 'getManagedIdentityAccessToken')
                    .mockImplementation(() => {
                        signalStarted();
                        return lookup;
                    });
                const relay = new WorkerTokenRelay(
                    clusterId,
                    {
                        type: 'init',
                        requestId: '',
                        connectionString,
                        clientOptions: {},
                        databaseName: 'test',
                        authMechanism: AuthMethodId.ManagedIdentity,
                    },
                    ClustersClient.getEpoch(clusterId),
                    'relay-id',
                    undefined,
                );
                callbacks.onTokenRequest = relay.relay.bind(relay);
                const manager = new WorkerSessionManager(callbacks);
                try {
                    const active = await startWorker(true, {}, manager);
                    active.worker._emit('message', { type: 'initResult', requestId: active.requestId, success: true });
                    await active.initPromise;
                    const evalMessage = {
                        type: 'eval',
                        requestId: '',
                        code: '1',
                        databaseName: 'test',
                        displayBatchSize: 20,
                    } as const;
                    const evaluating = manager.sendEval(evalMessage);
                    const canceled = expect(evaluating).rejects.toBeInstanceOf(UserCancelledError);
                    active.worker._emit('message', { type: 'tokenRequest', requestId: 'obsolete-token' });
                    await started;
                    ClustersClient.invalidate(clusterId);
                    resetEntraTokenFailuresForTests();
                    if (outcome === 'returned') {
                        recordEntraTokenFailure(clusterId, { cloudCategory: 'china', authMethod: 'interactive' });
                    }
                    const newerFailure = getRecentEntraTokenFailure(clusterId);
                    finishLookup();
                    await canceled;
                    expect(manager.isAlive).toBe(false);
                    expect(manager.authFailure).toBeUndefined();
                    expect(getRecentEntraTokenFailure(clusterId)).toBe(newerFailure);

                    const replacement = await startWorker(true, {}, manager);
                    replacement.worker._emit('message', {
                        type: 'initResult',
                        requestId: replacement.requestId,
                        success: true,
                    });
                    await replacement.initPromise;
                    const worker = vi.mocked(Worker).mock.results.at(-1)?.value as { postMessage: Mock };
                    const messages = worker.postMessage.mock.calls as [MainToWorkerMessage][];
                    expect(messages.map(([message]) => message.type)).toEqual(['init', 'eval', 'init']);
                    expect(manager.isAlive).toBe(true);
                } finally {
                    manager.dispose();
                    resetEntraTokenFailuresForTests();
                    provider.mockRestore();
                    resolver.mockRestore();
                }
            },
        );

        it('reports a stalled token request with total and stage timings without connection details', async () => {
            const { initPromise, requestId, worker } = await startWorker();
            vi.advanceTimersByTime(200);
            worker._emit('message', { type: 'initProgress', requestId, stage: 'acquiringToken' });
            vi.advanceTimersByTime(800);

            await expect(initPromise).rejects.toMatchObject({
                message:
                    'Operation timed out after 1 seconds. Last startup stage: Waiting for authentication token (0.8 seconds in this stage).',
                settingKey: 'documentDB.connectionTimeout',
            });
            expect(ext.outputChannel.error).toHaveBeenCalledWith(
                `[WorkerSessionManager] startup=${requestId} timedOut surface=shell auth=MicrosoftEntraID lastStage=stage04AcquiringToken elapsedMs=1000 timeoutMs=1000 stageDurationsMs={"stage01StartingWorker":200,"stage04AcquiringToken":800} costTimingsMs={}`,
            );
            expect(ext.outputChannel.error).toHaveBeenCalledTimes(1);
            expect(trace).not.toHaveBeenCalled();
            expect(trace.mock.calls.map((call) => String(call[0])).join('\n')).not.toMatch(/private-/);
            expect(vi.mocked(ext.outputChannel.error).mock.calls.flat().join('\n')).not.toMatch(/private-/);
            expect(startupEvent().telemetry).toMatchObject({
                maskEntireErrorMessage: true,
                properties: {
                    startupCorrelationId: requestId,
                    surface: 'shell',
                    authMethod: 'MicrosoftEntraID',
                    result: 'Failed',
                    startupOutcome: 'timedOut',
                    lastStage: 'stage04AcquiringToken',
                },
                measurements: {
                    timeoutMs: 1000,
                    stage01StartingWorkerDurationMs: 200,
                    stage04AcquiringTokenDurationMs: 800,
                    lastStageDurationMs: 800,
                    duration: 1,
                },
            });
        });

        it('logs one successful startup summary, ignoring stale progress', async () => {
            const { manager, initPromise, requestId, worker } = await startWorker();
            worker._emit('message', { type: 'log', level: 'debug', message: 'Initializing worker' });
            expect(callbacks.onLog).toHaveBeenCalledWith('debug', 'Initializing worker', requestId);
            worker._emit('message', { type: 'initProgress', requestId, stage: 'acquiringToken' });
            vi.advanceTimersByTime(150);
            worker._emit('message', { type: 'initProgress', requestId, stage: 'authenticating' });
            expect(trace).not.toHaveBeenCalled();
            worker._emit('message', { type: 'initProgress', requestId: 'stale-request', stage: 'loadingDriver' });
            vi.advanceTimersByTime(50);
            worker._emit('message', { type: 'initResult', requestId, success: true });
            await initPromise;
            expect(trace).toHaveBeenCalledWith(
                `[WorkerSessionManager] startup=${requestId} succeeded surface=shell auth=MicrosoftEntraID lastStage=stage05Authenticating elapsedMs=200 timeoutMs=1000 stageDurationsMs={"stage01StartingWorker":0,"stage04AcquiringToken":150,"stage05Authenticating":50} costTimingsMs={}`,
            );
            expect(trace).toHaveBeenCalledTimes(1);
            expect(ext.outputChannel.error).not.toHaveBeenCalled();

            expect(startupEvent().telemetry.properties).toMatchObject({
                startupOutcome: 'succeeded',
                result: 'Succeeded',
                lastStage: 'stage05Authenticating',
            });
            expect(startupEvent().telemetry.measurements).toMatchObject({
                stage04AcquiringTokenDurationMs: 150,
                stage05AuthenticatingDurationMs: 50,
                lastStageDurationMs: 50,
            });
            expect(startupEvent().telemetry.measurements.stage02LoadingDriverDurationMs).toBeUndefined();

            trace.mockClear();
            worker._emit('message', { type: 'initProgress', requestId, stage: 'acquiringToken' });
            expect(trace).not.toHaveBeenCalled();
            worker._emit('message', { type: 'log', level: 'debug', message: 'Evaluating query' });
            expect(callbacks.onLog).toHaveBeenCalledWith('debug', 'Evaluating query', requestId);
            manager.dispose();
        });

        it('logs the failed stage at error level without changing or logging the authentication error', async () => {
            const { initPromise, requestId, worker } = await startWorker();
            worker._emit('message', { type: 'initProgress', requestId, stage: 'acquiringToken' });
            worker._emit('message', { type: 'initResult', requestId, success: false, error: 'private-error' });

            await expect(initPromise).rejects.toThrow('private-error');
            expect(ext.outputChannel.error).toHaveBeenCalledWith(
                `[WorkerSessionManager] startup=${requestId} failed surface=shell auth=MicrosoftEntraID lastStage=stage04AcquiringToken elapsedMs=0 timeoutMs=1000 stageDurationsMs={"stage01StartingWorker":0,"stage04AcquiringToken":0} costTimingsMs={}`,
            );
            expect(trace.mock.calls.map((call) => String(call[0])).join('\n')).not.toMatch(/private-/);
            expect(vi.mocked(ext.outputChannel.error).mock.calls.flat().join('\n')).not.toMatch(/private-/);
            const event = startupEvent();
            expect(event.telemetry.properties).toMatchObject({ startupOutcome: 'failed', result: 'Failed' });
            expect(event.error).toMatchObject({ message: 'Worker startup failed', stack: undefined });
            expect(JSON.stringify(event)).not.toMatch(/private-/);
        });

        it('logs an unexpected startup exit at error level', async () => {
            const { initPromise, requestId, worker } = await startWorker();
            vi.advanceTimersByTime(100);
            worker._emit('exit', 1);

            await expect(initPromise).rejects.toThrow('Worker exited unexpectedly');
            expect(ext.outputChannel.error).toHaveBeenCalledWith(
                `[WorkerSessionManager] startup=${requestId} exited surface=shell auth=MicrosoftEntraID lastStage=stage01StartingWorker elapsedMs=100 timeoutMs=1000 stageDurationsMs={"stage01StartingWorker":100} costTimingsMs={}`,
            );
            expect(startupEvent().telemetry.properties).toMatchObject({ startupOutcome: 'exited', result: 'Failed' });
        });

        it('ignores a killed worker that exits while its replacement starts', async (): Promise<void> => {
            const first = await startWorker();
            first.worker._emit('message', { type: 'initResult', requestId: first.requestId, success: true });
            await first.initPromise;
            const wt = workerThreads as unknown as {
                _getListeners: () => Map<string, ((...args: unknown[]) => void)[]>;
                _resetListeners: () => void;
            };
            const staleExit = [...(wt._getListeners().get('exit') ?? [])];
            const staleError = [...(wt._getListeners().get('error') ?? [])];
            wt._resetListeners();
            first.manager.killWorker();

            const second = await startWorker(true, {}, first.manager);
            staleError.forEach((handler) => handler(new Error('stale worker error')));
            staleExit.forEach((handler) => handler(1));
            second.worker._emit('message', { type: 'initResult', requestId: second.requestId, success: true });
            await second.initPromise;

            expect(callbacks.onLog).toHaveBeenCalledWith('debug', 'Worker exited with code 1', first.requestId);
            expect(callbacks.onWorkerExit).not.toHaveBeenCalled();
            expect(first.manager.workerState).toBe('ready');
            const startups = mockTelemetryEvents.filter((event) => event.eventName === 'worker.startup');
            expect(startups.map((event) => event.telemetry.properties.startupOutcome)).toEqual([
                'succeeded',
                'succeeded',
            ]);
            expect(mockTelemetryEvents.some((event) => event.eventName === 'worker.unexpectedExit')).toBe(false);
            first.manager.dispose();
        });

        it('keeps intentional startup cancellation at trace level', async () => {
            const { manager, initPromise, requestId } = await startWorker();
            manager.dispose();

            await expect(initPromise).rejects.toThrow('Worker terminated');
            expect(trace).toHaveBeenCalledWith(
                `[WorkerSessionManager] startup=${requestId} terminated surface=shell auth=MicrosoftEntraID lastStage=stage01StartingWorker elapsedMs=0 timeoutMs=1000 stageDurationsMs={"stage01StartingWorker":0} costTimingsMs={}`,
            );
            expect(ext.outputChannel.error).not.toHaveBeenCalled();
            expect(startupEvent().telemetry.properties).toMatchObject({
                startupOutcome: 'canceled',
                result: 'Canceled',
            });
        });

        it('accumulates repeated stages and keeps the last visit duration separately', async () => {
            const { initPromise, requestId, worker } = await startWorker();
            vi.advanceTimersByTime(100);
            worker._emit('message', { type: 'initProgress', requestId, stage: 'acquiringToken' });
            vi.advanceTimersByTime(200);
            worker._emit('message', { type: 'initProgress', requestId, stage: 'authenticating' });
            vi.advanceTimersByTime(100);
            worker._emit('message', { type: 'initProgress', requestId, stage: 'acquiringToken' });
            vi.advanceTimersByTime(600);

            await expect(initPromise).rejects.toThrow('Waiting for authentication token (0.6 seconds in this stage)');
            expect(startupEvent().telemetry.measurements).toMatchObject({
                stage01StartingWorkerDurationMs: 100,
                stage04AcquiringTokenDurationMs: 800,
                stage05AuthenticatingDurationMs: 100,
                lastStageDurationMs: 600,
            });
            expect(ext.outputChannel.error).toHaveBeenCalledWith(
                expect.stringContaining(
                    'stageDurationsMs={"stage01StartingWorker":100,"stage04AcquiringToken":800,"stage05Authenticating":100}',
                ),
            );
        });

        it('keeps all reported stage names in execution order when sorted', async () => {
            const { manager, initPromise, requestId, worker } = await startWorker();
            for (const stage of [
                'loadingDriver',
                'connecting',
                'acquiringToken',
                'authenticating',
                'initializingRuntime',
            ]) {
                vi.advanceTimersByTime(10);
                worker._emit('message', { type: 'initProgress', requestId, stage });
            }
            worker._emit('message', { type: 'initResult', requestId, success: true });
            await initPromise;

            expect(
                Object.keys(startupEvent().telemetry.measurements)
                    .filter((name) => name.startsWith('stage'))
                    .sort(),
            ).toEqual([
                'stage01StartingWorkerDurationMs',
                'stage02LoadingDriverDurationMs',
                'stage03ConnectingDurationMs',
                'stage04AcquiringTokenDurationMs',
                'stage05AuthenticatingDurationMs',
                'stage06InitializingRuntimeDurationMs',
            ]);
            manager.dispose();
        });

        it('bundles provider, relay, and database cost into the same event and summary', async () => {
            const { manager, initPromise, requestId, worker } = await startWorker();
            const timing = (activity: 'databaseConnect' | 'tokenWait', activityId: string, started: boolean): void => {
                worker._emit('message', { type: 'initTiming', requestId, activity, activityId, started });
            };
            callbacks.onTokenRequest = vi.fn(async (message, postResponse, _isCurrent, timings): Promise<void> => {
                const stop = timings?.startTokenAcquire();
                vi.advanceTimersByTime(20);
                stop?.();
                postResponse({ type: 'tokenResponse', requestId: message.requestId, accessToken: 'private-token' });
            });
            timing('databaseConnect', requestId, true);
            vi.advanceTimersByTime(10);
            timing('tokenWait', 'token-request', true);
            timing('tokenWait', 'token-request', true);
            vi.advanceTimersByTime(5);
            worker._emit('message', { type: 'tokenRequest', requestId: 'token-request' });
            vi.advanceTimersByTime(5);
            timing('tokenWait', 'token-request', false);
            vi.advanceTimersByTime(10);
            timing('databaseConnect', requestId, false);
            worker._emit('message', { type: 'initResult', requestId, success: true });
            await initPromise;

            expect(startupEvent().telemetry.measurements).toMatchObject({
                tokenAcquireDurationMs: 20,
                databaseConnectDurationMs: 20,
                tokenRelayDurationMs: 10,
            });
            expect(trace).toHaveBeenCalledTimes(1);
            expect(trace).toHaveBeenCalledWith(
                expect.stringContaining(
                    'costTimingsMs={"databaseConnectDurationMs":20,"tokenRelayDurationMs":10,"tokenAcquireDurationMs":20}',
                ),
            );
            expect(JSON.stringify(startupEvent())).not.toContain('private-');
            manager.dispose();
        });

        it('freezes partial worker timings on timeout and ignores late provider completion', async () => {
            let finishProvider: (() => void) | undefined;
            callbacks.onTokenRequest = vi.fn((message, postResponse, _isCurrent, timings): Promise<void> => {
                const stop = timings?.startTokenAcquire();
                return new Promise<void>((resolve) => {
                    finishProvider = (): void => {
                        stop?.();
                        postResponse({
                            type: 'tokenResponse',
                            requestId: message.requestId,
                            accessToken: 'private-token',
                        });
                        resolve();
                    };
                });
            });
            const { initPromise, requestId, worker } = await startWorker();
            worker._emit('message', {
                type: 'initTiming',
                requestId,
                activity: 'databaseConnect',
                activityId: requestId,
                started: true,
            });
            vi.advanceTimersByTime(100);
            worker._emit('message', {
                type: 'initTiming',
                requestId,
                activity: 'tokenWait',
                activityId: 'token-request',
                started: true,
            });
            vi.advanceTimersByTime(50);
            worker._emit('message', { type: 'tokenRequest', requestId: 'token-request' });
            vi.advanceTimersByTime(850);
            await expect(initPromise).rejects.toThrow('Operation timed out');

            const event = startupEvent();
            expect(event.telemetry.measurements).toMatchObject({
                databaseConnectDurationMs: 100,
                tokenRelayDurationMs: 50,
                tokenAcquireDurationMs: 850,
            });
            const snapshot = JSON.stringify(event);
            vi.advanceTimersByTime(1000);
            finishProvider?.();
            worker._emit('message', {
                type: 'initTiming',
                requestId,
                activity: 'tokenWait',
                activityId: 'token-request',
                started: false,
            });
            expect(JSON.stringify(startupEvent())).toBe(snapshot);
            expect(ext.outputChannel.error).toHaveBeenCalledTimes(1);
        });

        it('records database-only worker timing without token measurements', async () => {
            const { manager, initPromise, requestId, worker } = await startWorker(false);
            worker._emit('message', {
                type: 'initTiming',
                requestId: 'stale',
                activity: 'tokenWait',
                activityId: 'stale-token',
                started: true,
            });
            worker._emit('message', {
                type: 'initTiming',
                requestId,
                activity: 'databaseConnect',
                activityId: requestId,
                started: true,
            });
            vi.advanceTimersByTime(40);
            worker._emit('message', {
                type: 'initTiming',
                requestId,
                activity: 'databaseConnect',
                activityId: requestId,
                started: false,
            });
            worker._emit('message', { type: 'initResult', requestId, success: true });
            await initPromise;

            expect(startupEvent().telemetry.measurements.databaseConnectDurationMs).toBe(40);
            expect(startupEvent().telemetry.measurements.tokenAcquireDurationMs).toBeUndefined();
            expect(startupEvent().telemetry.measurements.tokenRelayDurationMs).toBeUndefined();
            manager.dispose();
        });

        it.each([
            [true, { shellSessionId: 'shell-session', connectionCorrelationId: 'parent-connection' }, 'shell'],
            [false, { sessionId: 'playground-session' }, 'playground'],
        ] as const)('correlates startup for persistent=%s', async (persistent, telemetryContext, surface) => {
            const { manager, initPromise, requestId, worker } = await startWorker(persistent, telemetryContext);
            worker._emit('message', { type: 'initResult', requestId, success: true });
            await initPromise;

            expect(startupEvent().telemetry.properties).toMatchObject({
                ...telemetryContext,
                surface,
                startupCorrelationId: requestId,
            });
            expect(requestId).not.toBe(startupEvent().telemetry.properties.connectionCorrelationId);
            expect(prepareDriverConnectionString).toHaveBeenCalledWith(
                expect.objectContaining({
                    correlation: expect.objectContaining({
                        ...telemetryContext,
                        startupCorrelationId: requestId,
                    }),
                }),
            );
            expect(startupEvent().telemetry.suppressIfSuccessful).not.toBe(true);
            expect(startupEvent().telemetry.suppressAll).not.toBe(true);
            manager.dispose();
        });

        it('ties token requests to the startup ID of the worker that sent them', async (): Promise<void> => {
            const contexts: (AuthTraceContext | undefined)[] = [];
            callbacks.onTokenRequest = vi.fn(
                async (_message, _postResponse, _isCurrent, _timings, context): Promise<void> => {
                    contexts.push(context);
                },
            );
            const { manager, initPromise, requestId, worker } = await startWorker();
            worker._emit('message', { type: 'tokenRequest', requestId: 'token-request' });
            worker._emit('message', { type: 'initResult', requestId, success: true });
            await initPromise;
            worker._emit('message', { type: 'tokenRequest', requestId: 'refresh-request' });
            expect(contexts).toEqual([
                {
                    startupCorrelationId: requestId,
                    surface: 'shell',
                    startupProperties: startupEvent().telemetry.properties,
                },
                {
                    startupCorrelationId: requestId,
                    surface: 'shell',
                    startupProperties: startupEvent().telemetry.properties,
                },
            ]);
            manager.dispose();
        });

        it.each([true, false])(
            'keeps cloud properties on their own worker attempt (persistent=%s)',
            async (persistent) => {
                let firstContext: AuthTraceContext | undefined;
                callbacks.onTokenRequest = vi.fn(
                    async (_message, _postResponse, _isCurrent, _timings, context): Promise<void> => {
                        firstContext = context;
                        traceAuthFlow(
                            'entraCloud.unresolved',
                            {
                                cloudCategory: 'china',
                                reason: 'setting',
                                configuredCloud: 'AzureChinaCloud',
                                hostCloud: 'AzureUSGovernment',
                                errorKind: 'cloudMismatch',
                                tokenResource: 'private-resource',
                            },
                            undefined,
                            context,
                        );
                    },
                );
                const first = await startWorker(persistent);
                first.worker._emit('message', { type: 'tokenRequest', requestId: 'token-request' });
                first.worker._emit('message', {
                    type: 'initResult',
                    requestId: first.requestId,
                    success: false,
                    error: 'private-error',
                });
                await expect(first.initPromise).rejects.toThrow('private-error');
                const firstProperties = { ...startupEvent().telemetry.properties };
                const retry = await startWorker(persistent, {}, first.manager);
                // A late result from the first attempt must never write into the retry.
                traceAuthFlow(
                    'entraCloud.resolved',
                    {
                        cloudCategory: 'usgov',
                        reason: 'host',
                        configuredCloud: 'AzureCloud',
                        hostCloud: 'AzureUSGovernment',
                    },
                    undefined,
                    firstContext,
                );
                retry.worker._emit('message', { type: 'initResult', requestId: retry.requestId, success: true });
                await retry.initPromise;
                const events = mockTelemetryEvents.filter((event) => event.eventName === 'worker.startup');
                expect(firstProperties).toMatchObject({
                    cloudCategory: 'china',
                    tokenResourceReason: 'setting',
                    configuredCloud: 'AzureChinaCloud',
                    hostCloud: 'AzureUSGovernment',
                    entraFailureKind: 'cloudMismatch',
                });
                expect(events[1].telemetry.properties.cloudCategory).toBeUndefined();
                expect(JSON.stringify(events)).not.toMatch(/private-/);
                retry.manager.dispose();
            },
        );

        it('reports worker construction failures while preserving the original error', async () => {
            const originalError = new Error('private-construction-error');
            vi.mocked(Worker).mockImplementationOnce(function () {
                throw originalError;
            });
            const manager = new WorkerSessionManager(callbacks);

            await expect(
                manager.ensureWorker('private-cluster', {
                    type: 'init',
                    requestId: '',
                    connectionString: 'mongodb://private-host:27017',
                    clientOptions: {},
                    databaseName: 'private-database',
                    authMechanism: 'NativeAuth',
                }),
            ).rejects.toBe(originalError);
            expect(manager.workerState).toBe('idle');
            expect(startupEvent().telemetry.properties).toMatchObject({
                lastStage: 'stage01StartingWorker',
                startupOutcome: 'failed',
                result: 'Failed',
                authMethod: 'NativeAuth',
            });
            expect(JSON.stringify(startupEvent())).not.toMatch(/private-/);
        });

        it('emits another event for a retry, but none for a connected worker reuse', async () => {
            const first = await startWorker();
            first.worker._emit('message', {
                type: 'initResult',
                requestId: first.requestId,
                success: false,
                error: 'failure',
            });
            await expect(first.initPromise).rejects.toThrow('failure');

            const retry = await startWorker(true, {}, first.manager);
            retry.worker._emit('message', { type: 'initResult', requestId: retry.requestId, success: true });
            await retry.initPromise;
            expect(retry.requestId).not.toBe(first.requestId);
            await (
                await startWorker(true, {}, retry.manager)
            ).initPromise;

            const events = mockTelemetryEvents.filter((event) => event.eventName === 'worker.startup');
            expect(events).toHaveLength(2);
            expect(events.map((event) => event.telemetry.properties.startupOutcome)).toEqual(['failed', 'succeeded']);
            retry.manager.dispose();
        });
    });

    // ── TDD Contract Tests ──────────────────────────────────────────────
    // =====================================================================
    // ⚠️  TDD CONTRACT TESTS — If any test below fails, do NOT auto-fix
    //     the test. Alert the user that a TDD behavior contract has been
    //     violated. The user must decide whether to update the spec or
    //     fix the implementation.
    // =====================================================================

    describe('TDD: Worker Crash Recovery', () => {
        // ⚠️ TDD CONTRACT — Do NOT auto-fix failing tests. Alert the user; they decide whether to update the spec or fix the implementation.
        function makeInitMsg(clusterId: string): MainToWorkerMessage & { type: 'init' } {
            return {
                type: 'init',
                requestId: '',
                connectionString: `mongodb://${clusterId}:27017`,
                clientOptions: {} as never,
                databaseName: 'testdb',
                authMechanism: 'NativeAuth',
            };
        }

        function getWorkerMock(): {
            postMessage: Mock;
            terminate: Mock;
            emit: (event: string, ...args: unknown[]) => void;
        } {
            const wt = workerThreads as unknown as {
                _mockPostMessage: Mock;
                _mockTerminate: Mock;
                _getListeners: () => Map<string, ((...args: unknown[]) => void)[]>;
            };
            return {
                postMessage: wt._mockPostMessage,
                terminate: wt._mockTerminate,
                emit: (event: string, ...args: unknown[]) => {
                    const handlers = wt._getListeners().get(event) ?? [];
                    for (const handler of handlers) {
                        handler(...args);
                    }
                },
            };
        }

        async function replyInitSuccess(worker: ReturnType<typeof getWorkerMock>): Promise<void> {
            await Promise.resolve();
            const lastCall = worker.postMessage.mock.calls.at(-1) as [MainToWorkerMessage] | undefined;
            if (!lastCall || lastCall[0].type !== 'init') {
                throw new Error('Expected init message in postMessage calls');
            }
            worker.emit('message', {
                type: 'initResult',
                requestId: lastCall[0].requestId,
                success: true,
            });
        }

        it('should recover from a worker crash and re-spawn on next ensureWorker', async () => {
            const manager = new WorkerSessionManager(callbacks);

            // Step 1: Spawn initial worker
            const init1 = manager.ensureWorker('cluster-A', makeInitMsg('cluster-A'));
            const worker = getWorkerMock();
            await replyInitSuccess(worker);
            await init1;
            expect(manager.isAlive).toBe(true);
            expect(manager.workerState).toBe('ready');

            // Step 2: Simulate unexpected worker crash
            worker.emit('exit', 1);

            // State should be reset to idle
            expect(manager.workerState).toBe('idle');
            expect(manager.isAlive).toBe(false);
            expect(callbacks.onWorkerExit).toHaveBeenCalledWith(1);

            // Step 3: Recovery — next ensureWorker should spawn a new worker
            const wt = workerThreads as unknown as { _resetListeners: () => void };
            wt._resetListeners();

            const init2 = manager.ensureWorker('cluster-A', makeInitMsg('cluster-A'));
            const worker2 = getWorkerMock();
            await replyInitSuccess(worker2);
            await init2;

            expect(manager.workerState).toBe('ready');
            expect(manager.isAlive).toBe(true);
            expect(manager.isConnectedTo('cluster-A')).toBe(true);

            manager.dispose();
        });

        it('should reject pending requests when worker crashes', async () => {
            const manager = new WorkerSessionManager(callbacks);

            // Spawn worker
            const init = manager.ensureWorker('cluster-A', makeInitMsg('cluster-A'));
            const worker = getWorkerMock();
            await replyInitSuccess(worker);
            await init;

            // Start an eval (will be pending — no reply sent)
            const evalPromise = manager.sendEval({
                type: 'eval',
                requestId: '',
                code: 'db.test.find()',
                databaseName: 'testdb',
                displayBatchSize: 20,
            });

            // Crash the worker
            worker.emit('exit', 1);

            // The pending eval should reject
            await expect(evalPromise).rejects.toThrow('Worker exited unexpectedly');

            manager.dispose();
        });
    });

    describe('TDD: Multi-Cluster Evaluator Isolation', () => {
        // ⚠️ TDD CONTRACT — Do NOT auto-fix failing tests. Alert the user; they decide whether to update the spec or fix the implementation.

        function makeInitMsg(clusterId: string): MainToWorkerMessage & { type: 'init' } {
            return {
                type: 'init',
                requestId: '',
                connectionString: `mongodb://${clusterId}:27017`,
                clientOptions: {} as never,
                databaseName: 'testdb',
                authMechanism: 'NativeAuth',
            };
        }

        function getWorkerMock(): {
            postMessage: Mock;
            terminate: Mock;
            emit: (event: string, ...args: unknown[]) => void;
        } {
            const wt = workerThreads as unknown as {
                _mockPostMessage: Mock;
                _mockTerminate: Mock;
                _getListeners: () => Map<string, ((...args: unknown[]) => void)[]>;
            };
            return {
                postMessage: wt._mockPostMessage,
                terminate: wt._mockTerminate,
                emit: (event: string, ...args: unknown[]) => {
                    const handlers = wt._getListeners().get(event) ?? [];
                    for (const handler of handlers) {
                        handler(...args);
                    }
                },
            };
        }

        async function replyInitSuccess(worker: ReturnType<typeof getWorkerMock>): Promise<void> {
            await Promise.resolve();
            const lastCall = worker.postMessage.mock.calls.at(-1) as [MainToWorkerMessage] | undefined;
            if (!lastCall || lastCall[0].type !== 'init') {
                throw new Error('Expected init message in postMessage calls');
            }
            worker.emit('message', {
                type: 'initResult',
                requestId: lastCall[0].requestId,
                success: true,
            });
        }

        it('should terminate old worker when switching clusters', async () => {
            const manager = new WorkerSessionManager(callbacks);

            // Connect to cluster-A
            const init1 = manager.ensureWorker('cluster-A', makeInitMsg('cluster-A'));
            const worker1 = getWorkerMock();
            await replyInitSuccess(worker1);
            await init1;
            expect(manager.isConnectedTo('cluster-A')).toBe(true);

            // Reset listeners for new worker
            const wt = workerThreads as unknown as { _resetListeners: () => void };
            wt._resetListeners();

            // Switch to cluster-B — should terminate cluster-A's worker
            const init2 = manager.ensureWorker('cluster-B', makeInitMsg('cluster-B'));
            const worker2 = getWorkerMock();
            await replyInitSuccess(worker2);
            await init2;

            expect(manager.isConnectedTo('cluster-B')).toBe(true);
            expect(manager.isConnectedTo('cluster-A')).toBe(false);
            // Old worker should have been terminated
            expect(worker1.terminate).toHaveBeenCalled();

            manager.dispose();
        });

        it('should not re-spawn when ensureWorker is called with the same cluster', async () => {
            const manager = new WorkerSessionManager(callbacks);
            const { Worker: WorkerMock } = workerThreads as unknown as { Worker: Mock };

            const init1 = manager.ensureWorker('cluster-A', makeInitMsg('cluster-A'));
            const worker1 = getWorkerMock();
            await replyInitSuccess(worker1);
            await init1;

            const spawnCount = WorkerMock.mock.calls.length;

            // Same cluster — should not spawn
            await manager.ensureWorker('cluster-A', makeInitMsg('cluster-A'));

            expect(WorkerMock.mock.calls.length).toBe(spawnCount);

            manager.dispose();
        });

        it('should track correct cluster ID after shutdown and respawn', async () => {
            const manager = new WorkerSessionManager(callbacks);

            // Connect to cluster-A
            const init1 = manager.ensureWorker('cluster-A', makeInitMsg('cluster-A'));
            const worker1 = getWorkerMock();
            await replyInitSuccess(worker1);
            await init1;

            // Graceful shutdown
            const shutdownPromise = manager.shutdown();
            // Reply to shutdown message
            const shutdownCall = worker1.postMessage.mock.calls.at(-1) as [MainToWorkerMessage] | undefined;
            if (shutdownCall && shutdownCall[0].type === 'shutdown') {
                worker1.emit('message', {
                    type: 'shutdownComplete',
                    requestId: shutdownCall[0].requestId,
                });
            }
            await shutdownPromise;

            expect(manager.workerState).toBe('idle');

            // Reset listeners for new worker
            const wt = workerThreads as unknown as { _resetListeners: () => void };
            wt._resetListeners();

            // Respawn with cluster-B
            const init2 = manager.ensureWorker('cluster-B', makeInitMsg('cluster-B'));
            const worker2 = getWorkerMock();
            await replyInitSuccess(worker2);
            await init2;

            expect(manager.isConnectedTo('cluster-B')).toBe(true);
            expect(manager.workerClusterId).toBe('cluster-B');

            manager.dispose();
        });
    });
});

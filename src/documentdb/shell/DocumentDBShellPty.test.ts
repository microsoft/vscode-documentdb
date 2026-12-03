/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { afterEach, beforeEach, describe, expect, it, vi, type Mock, type MockInstance } from 'vitest';

import { type UserCancelledError } from '@microsoft/vscode-azext-utils';
import * as vscode from 'vscode';
import { ext } from '../../extensionVariables';
import { ErrorExplanationService } from '../../services/errorExplanationService';
import { accumulateTelemetry } from '../../utils/accumulatingTelemetry';
import { AuthMethodId } from '../auth/AuthMethod';
import { ClustersClient } from '../ClustersClient';
import { ConnectionUnavailableError } from '../ConnectionUnavailableError';
import { CredentialCache } from '../CredentialCache';
import { SchemaStore } from '../SchemaStore';
import { DocumentDBShellPty, type DocumentDBShellPtyOptions } from './DocumentDBShellPty';
import { ShellCompletionProvider } from './ShellCompletionProvider';
import {
    ShellSessionManager,
    type ShellConnectionInfo,
    type ShellSessionCallbacks,
    type UnauthenticatedShellEndpoint,
} from './ShellSessionManager';
import { ShellSpinner } from './ShellSpinner';

const mockSessionTelemetry: Record<string, string | undefined>[] = [];
const workerSignIn = vi.hoisted(() => ({
    canRecover: vi.fn(),
    recover: vi.fn(),
    fingerprint: undefined as string | undefined,
    pin: undefined as
        | {
              kind: 'entra';
              providerId: string;
              accountId: string;
              accountLabel: string;
              tenantId: string;
          }
        | undefined,
}));

// callWithTelemetryAndErrorHandling from @microsoft/vscode-azext-utils silently swallows
// errors in the test environment because its internal error handling relies on extension
// infrastructure (ext._internalReporter, etc.) that is not initialized in unit tests.
// With rethrow=true set by the callback, the framework's handleError() never reaches the
// rethrow check — it hits an error state first and calls sendHandlerFailedEvent() instead.
// This mock runs the callback transparently so errors propagate correctly to callers.
vi.mock('@microsoft/vscode-azext-utils', async () => {
    const actual = await vi.importActual<{ UserCancelledError: typeof UserCancelledError }>(
        '@microsoft/vscode-azext-utils',
    );
    return {
        ...actual,
        callWithTelemetryAndErrorHandling: vi.fn(
            async (_callbackId: string, callback: (ctx: unknown) => Promise<unknown>) => {
                const ctx = {
                    telemetry: {
                        properties: {} as Record<string, string | undefined>,
                        measurements: {} as Record<string, number | undefined>,
                        suppressIfSuccessful: false,
                        suppressAll: false,
                    },
                    errorHandling: { suppressDisplay: false, rethrow: false, issueProperties: {} },
                    valuesToMask: [] as string[],
                    ui: undefined,
                };
                if (_callbackId === 'shell.sessionStart') {
                    mockSessionTelemetry.push(ctx.telemetry.properties);
                }
                return callback(ctx);
            },
        ),
    };
});

// Connection failures are logged so they survive in a shared output channel; the extension's
// output channel is not initialized in unit tests.
vi.mock('../../extensionVariables', () => ({
    ext: {
        outputChannel: {
            error: vi.fn(),
            warn: vi.fn(),
            info: vi.fn(),
            debug: vi.fn(),
            trace: vi.fn(),
            appendLine: vi.fn(),
        },
    },
}));

vi.mock('../../utils/accumulatingTelemetry', () => ({
    accumulateTelemetry: vi.fn(
        (_eventName: string, update: (sample: { measurements: Record<string, number> }) => void) => {
            update({ measurements: {} });
        },
    ),
}));

vi.mock('../../commands/signInAgain/signInAgain', () => ({
    canSignInAgainForWorker: workerSignIn.canRecover,
    signInAgainForWorker: workerSignIn.recover,
}));

// Mock ShellSessionManager
const mockInitialize = vi.fn().mockResolvedValue({
    host: 'test-host.documents.azure.com:10255',
    additionalHostCount: 0,
    authMechanism: 'NativeAuth',
    isEmulator: false,
});
const mockEvaluate = vi.fn();
const mockDispose = vi.fn();
const mockKillWorker = vi.fn();
const mockSetActiveDatabase = vi.fn();
const mockResetAfterSignIn = vi.fn();

vi.mock('./ShellSessionManager', () => ({
    ShellSessionManager: vi.fn().mockImplementation(function (
        connectionInfo: ShellConnectionInfo,
        callbacks: ShellSessionCallbacks,
        _telemetry: unknown,
        unauthenticated?: UnauthenticatedShellEndpoint,
    ) {
        // Store callbacks so tests can trigger events
        (mockInitialize as Mock & { _callbacks?: unknown })._callbacks = callbacks;
        return {
            initialize: mockInitialize,
            evaluate: mockEvaluate,
            dispose: mockDispose,
            killWorker: mockKillWorker,
            setActiveDatabase: mockSetActiveDatabase,
            resetAfterSignIn: mockResetAfterSignIn,
            pinnedEntraIdentity: workerSignIn.pin,
            get fingerprint(): string | undefined {
                return workerSignIn.fingerprint;
            },
            isInitialized: true,
            getBlockingLatchReason: (): ReturnType<typeof ClustersClient.getLatchReason> => {
                const reason = ClustersClient.getLatchReason(connectionInfo.clusterId);
                return unauthenticated &&
                    reason &&
                    ['credentialsRejected', 'signInRequired', 'credentialsMissing'].includes(reason)
                    ? undefined
                    : reason;
            },
        };
    }),
}));

describe('DocumentDBShellPty', () => {
    let pty: DocumentDBShellPty;
    let written: string;
    let closeCode: number | void | undefined;
    let terminalName: string | undefined;
    /** Per-test overrides for top-level (unsectioned) settings. */
    let settingOverrides: Record<string, unknown>;

    const defaultOptions: DocumentDBShellPtyOptions = {
        connectionInfo: {
            clusterId: 'test-cluster-id',
            clusterDisplayName: 'TestCluster',
            databaseName: 'testdb',
        },
    };

    beforeEach(() => {
        vi.clearAllMocks();
        mockSessionTelemetry.length = 0;
        workerSignIn.pin = undefined;
        workerSignIn.fingerprint = undefined;
        workerSignIn.canRecover.mockReturnValue(false);
        written = '';
        closeCode = undefined;
        terminalName = undefined;
        settingOverrides = {};

        // Mock settings
        vi.spyOn(vscode.workspace, 'getConfiguration').mockImplementation((section?: string) => {
            return {
                get: vi.fn((_key: string, defaultValue?: unknown) => {
                    if (section === undefined || section === '') {
                        if (_key in settingOverrides) {
                            return settingOverrides[_key];
                        }
                        if (_key === 'documentDB.shell.display.colorSupport') {
                            return false; // Disable colors for easier test assertions
                        }
                        if (_key === 'documentDB.shell.multiLinePasteBehavior') {
                            return 'runLineByLine'; // Default to line-by-line in tests for backward compat
                        }
                    }
                    return defaultValue;
                }),
            } as unknown as vscode.WorkspaceConfiguration;
        });

        pty = new DocumentDBShellPty(defaultOptions);

        // Subscribe to events
        pty.onDidWrite((data) => {
            written += data;
        });
        pty.onDidClose((code) => {
            closeCode = code;
        });
        pty.onDidChangeName((name) => {
            terminalName = name;
        });
    });

    afterEach(() => {
        // The shell has exactly two hint markers: nothing (appendable) and 🛈
        // (informational). It names no keys. Asserted for every test so a new
        // hint cannot quietly reintroduce a third marker or a `(Tab)` suffix.
        if (written.includes('→') || written.includes('(Tab)')) {
            throw new Error('Shell output contains a deprecated hint marker');
        }

        vi.restoreAllMocks();
    });

    describe('Playground handoff origins', () => {
        it('has no origin before the shell learns its fingerprint', (): void => {
            expect(pty.getPlaygroundOrigin()).toEqual({ kind: 'none' });
        });

        it('keeps the original pin and live origin through host-only same-account repair', (): void => {
            pty.close();
            workerSignIn.pin = {
                kind: 'entra',
                providerId: 'microsoft',
                accountId: 'original-account',
                accountLabel: 'Original account',
                tenantId: 'tenant',
            };
            workerSignIn.fingerprint = 'original-fingerprint';
            pty = new DocumentDBShellPty(defaultOptions);
            const origin = pty.getPlaygroundOrigin();
            expect(origin).toMatchObject({
                kind: 'shell',
                fingerprint: 'original-fingerprint',
                entraIdentity: workerSignIn.pin,
            });
            ClustersClient.invalidate(defaultOptions.connectionInfo.clusterId);
            expect(origin.kind === 'shell' && origin.isCurrent()).toBe(true);
            expect(pty.getTerminalInfo().getPlaygroundOrigin?.()).toMatchObject({
                kind: 'shell',
                fingerprint: 'original-fingerprint',
            });
        });

        it('retires captured origins and terminal-info callbacks when the shell closes', (): void => {
            workerSignIn.fingerprint = 'current-fingerprint';
            const origin = pty.getPlaygroundOrigin();
            const getPlaygroundOrigin = pty.getTerminalInfo().getPlaygroundOrigin;

            expect(origin.kind === 'shell' && origin.isCurrent()).toBe(true);
            expect(getPlaygroundOrigin?.()).toMatchObject({
                kind: 'shell',
                fingerprint: 'current-fingerprint',
            });

            pty.close();

            expect(origin.kind === 'shell' && origin.isCurrent()).toBe(false);
            expect(pty.getPlaygroundOrigin()).toEqual({ kind: 'none' });
            expect(getPlaygroundOrigin?.()).toEqual({ kind: 'none' });
        });

        it('permanently retires old and newly rescanned origins after explicit disconnect without a host client', (): void => {
            workerSignIn.fingerprint = 'password-identity-fingerprint';
            const host = vi.spyOn(ClustersClient, 'getBinding').mockReturnValue(undefined);
            const origin = pty.getPlaygroundOrigin();
            expect(origin.kind === 'shell' && origin.isCurrent()).toBe(true);
            pty.disconnect();
            expect(origin.kind === 'shell' && origin.isCurrent()).toBe(false);
            expect(pty.getPlaygroundOrigin()).toEqual({ kind: 'none' });
            // Restarting the worker cannot make this old terminal's scrollback a new origin.
            workerSignIn.fingerprint = 'password-identity-fingerprint';
            expect(pty.getTerminalInfo().getPlaygroundOrigin?.()).toEqual({ kind: 'none' });
            expect(host).not.toHaveBeenCalled();
            expect(mockKillWorker).toHaveBeenCalledOnce();
        });
    });

    describe('unauthenticated isolation', () => {
        const unauthenticated: UnauthenticatedShellEndpoint = {
            connectionString: 'mongodb://anonymous-host/',
            reread: async (): Promise<string> => 'mongodb://anonymous-host/',
        };
        let noCache: MockInstance;
        let noClient: MockInstance;
        let noSchema: MockInstance;
        let noExplanation: MockInstance;
        let noPrewarm: MockInstance;

        beforeEach((): void => {
            pty.close();
            noCache = vi.spyOn(CredentialCache, 'getCredentials');
            noClient = vi.spyOn(ClustersClient, 'getExistingClient');
            noSchema = vi.spyOn(SchemaStore, 'getInstance');
            noExplanation = vi.spyOn(ErrorExplanationService, 'explain');
            noPrewarm = vi.spyOn(ShellCompletionProvider.prototype, 'prewarmCollections');
            pty = new DocumentDBShellPty({ ...defaultOptions, unauthenticated });
            pty.onDidWrite((data): void => {
                written += data;
            });
            mockInitialize.mockResolvedValueOnce({
                host: 'anonymous-host',
                additionalHostCount: 0,
                authMechanism: 'NoAuth',
                isEmulator: false,
            });
            mockEvaluate.mockResolvedValue({ type: 'string', printable: '"x"', durationMs: 1 });
        });

        afterEach((): void => {
            pty.close();
            for (const spy of [noCache, noClient, noSchema, noExplanation, noPrewarm]) {
                expect(spy).not.toHaveBeenCalled();
            }
        });

        async function openAnonymous(): Promise<void> {
            pty.open(undefined);
            await new Promise((resolve) => setTimeout(resolve, 10));
            written = '';
        }

        it('never exposes a saved-auth Playground origin from the diagnostic shell', (): void => {
            workerSignIn.fingerprint = 'saved-auth-fingerprint';
            expect(pty.getPlaygroundOrigin()).toEqual({ kind: 'none' });
            expect(pty.getTerminalInfo().getPlaygroundOrigin?.()).toEqual({ kind: 'none' });
        });

        it('passes the anonymous option to the session and metadata-free context to local completions', async (): Promise<void> => {
            const completions = vi.spyOn(ShellCompletionProvider.prototype, 'getCompletions');
            await openAnonymous();
            expect(vi.mocked(ShellSessionManager).mock.calls.at(-1)?.[3]).toBe(unauthenticated);
            pty.handleInput('hel');
            await new Promise((resolve) => setTimeout(resolve, 80));
            expect(completions).toHaveBeenCalledWith('hel', 3, {
                clusterId: 'test-cluster-id',
                databaseName: 'testdb',
                includeClusterMetadata: false,
            });
            pty.handleInput('\t');
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 20));
            expect(mockEvaluate).toHaveBeenLastCalledWith('help', 80);
        });

        it('keeps local history suggestions without schema hints', async (): Promise<void> => {
            settingOverrides['documentDB.shell.display.colorSupport'] = true;
            await openAnonymous();
            pty.handleInput("db['restaurants-something'].find()");
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 20));
            written = '';
            pty.handleInput('db[');
            await new Promise((resolve) => setTimeout(resolve, 80));
            expect(written).toContain("\x1b[2m'restaurants-something'].find()");
        });

        it('keeps closing-bracket ghosts even when shared schema is unavailable', async (): Promise<void> => {
            await openAnonymous();
            pty.handleInput('db.c.find({ _id: 1 ');
            await new Promise((resolve) => setTimeout(resolve, 80));
            pty.handleInput('\x1b[C');
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 20));
            expect(mockEvaluate).toHaveBeenLastCalledWith('db.c.find({ _id: 1 })', 80);
        });

        it('uses the shared anonymous latch policy and reports rejection without authenticated fallback', async (): Promise<void> => {
            await openAnonymous();
            ClustersClient.latch('test-cluster-id', 'credentialsRejected');
            try {
                mockEvaluate.mockRejectedValueOnce(new Error('Command requires authentication'));
                pty.handleInput('db.stats()');
                pty.handleInput('\r');
                await new Promise((resolve) => setTimeout(resolve, 20));
                expect(written).toContain('Command requires authentication');
                expect(written).not.toContain('saved credentials were rejected');
                expect(mockEvaluate).toHaveBeenCalledOnce();
                expect(workerSignIn.recover).not.toHaveBeenCalled();
            } finally {
                ClustersClient.unlatch('test-cluster-id');
            }
        });

        it('does not prewarm after use or feed anonymous query documents into shared schema', async (): Promise<void> => {
            await openAnonymous();
            mockEvaluate.mockResolvedValueOnce({ type: 'string', printable: '"switched to db next"', durationMs: 1 });
            pty.handleInput('use next');
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 20));
            mockEvaluate.mockResolvedValueOnce({
                type: 'Document',
                printable: '{"_id":1,"name":"value"}',
                durationMs: 1,
                source: { namespace: { db: 'next', collection: 'users' } },
            });
            pty.handleInput('db.users.find()');
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 20));
            expect(mockSetActiveDatabase).toHaveBeenCalledWith('next');
            expect(mockEvaluate).toHaveBeenCalledTimes(2);
        });

        it('omits only the shared-schema ghost hint for unknown fields', async (): Promise<void> => {
            await openAnonymous();
            pty.handleInput('db.users.find({ nam');
            await new Promise((resolve) => setTimeout(resolve, 80));
            expect(mockEvaluate).not.toHaveBeenCalled();
            expect(noSchema).not.toHaveBeenCalled();
        });

        it('handles anonymous initialization failures without cache-backed explanations or redaction', async (): Promise<void> => {
            const notification = vi.spyOn(vscode.window, 'showErrorMessage');
            mockInitialize.mockReset().mockRejectedValueOnce(new Error('Server requires authentication'));
            pty.open(undefined);
            await new Promise((resolve) => setTimeout(resolve, 20));
            expect(written).toContain('Server requires authentication');
            expect(ext.outputChannel.error).toHaveBeenCalled();
            expect(notification).not.toHaveBeenCalled();
            mockInitialize.mockResolvedValue({
                host: 'test-host.documents.azure.com:10255',
                additionalHostCount: 0,
                authMechanism: 'NativeAuth',
                isEmulator: false,
            });
        });
    });

    describe('open', () => {
        it.each([false, true])(
            'offers one non-modal pinned recovery, respecting a superseding epoch (%s)',
            async (superseded): Promise<void> => {
                workerSignIn.pin = {
                    kind: 'entra',
                    providerId: 'microsoft',
                    accountId: 'account',
                    accountLabel: 'Account',
                    tenantId: 'tenant',
                };
                workerSignIn.canRecover.mockReturnValue(true);
                let epoch = 0;
                vi.spyOn(ClustersClient, 'getEpoch').mockImplementation(() => epoch);
                workerSignIn.recover.mockImplementationOnce(async () => {
                    const signInEpoch = ++epoch;
                    if (superseded) {
                        epoch++;
                    }
                    return { identity: workerSignIn.pin, epoch: signInEpoch };
                });
                pty = new DocumentDBShellPty(defaultOptions);
                pty.onDidWrite((data) => {
                    written += data;
                });
                pty.open(undefined);
                await new Promise((resolve) => setTimeout(resolve, 10));
                written = '';
                mockEvaluate.mockRejectedValueOnce(
                    Object.assign(new Error('private session miss'), { name: 'EntraSignInRequiredError' }),
                );
                const action = vi
                    .spyOn(vscode.window, 'showWarningMessage')
                    .mockResolvedValue('Sign in again' as unknown as vscode.MessageItem);
                const modal = vi.spyOn(vscode.window, 'showErrorMessage');

                pty.handleInput('db.stats()');
                pty.handleInput('\r');
                await new Promise((resolve) => setTimeout(resolve, 20));

                expect(written).toContain('Microsoft sign-in is required for this shell. Sign in again to continue.');
                expect(written).not.toContain('private session miss');
                expect(action).toHaveBeenCalledExactlyOnceWith(
                    'Microsoft sign-in is required for this shell. Sign in again to continue.',
                    'Sign in again',
                );
                expect(modal).not.toHaveBeenCalled();
                expect(workerSignIn.recover).toHaveBeenCalledOnce();
                expect(mockEvaluate).toHaveBeenCalledOnce();
                if (superseded) {
                    expect(mockResetAfterSignIn).not.toHaveBeenCalled();
                } else {
                    expect(mockResetAfterSignIn).toHaveBeenCalledExactlyOnceWith(workerSignIn.pin, 1);
                }
            },
        );

        describe('stale sign-in notifications', () => {
            let chooseAction: (choice: vscode.MessageItem | undefined) => void;
            let warning: MockInstance;
            let modal: MockInstance;
            let getLatchReason: MockInstance;
            let getEpoch: MockInstance;
            let connectionStateCalls: MockInstance[];

            beforeEach(async (): Promise<void> => {
                workerSignIn.pin = {
                    kind: 'entra',
                    providerId: 'microsoft',
                    accountId: 'account',
                    accountLabel: 'Account',
                    tenantId: 'tenant',
                };
                workerSignIn.canRecover.mockReturnValue(true);
                getEpoch = vi.spyOn(ClustersClient, 'getEpoch').mockReturnValue(0);
                getLatchReason = vi.spyOn(ClustersClient, 'getLatchReason').mockReturnValue(undefined);
                pty = new DocumentDBShellPty(defaultOptions);
                pty.onDidWrite((data): void => {
                    written += data;
                });
                pty.open(undefined);
                await new Promise((resolve) => setTimeout(resolve, 10));
                warning = vi.spyOn(vscode.window, 'showWarningMessage').mockImplementationOnce(
                    () =>
                        new Promise<vscode.MessageItem | undefined>((resolve) => {
                            chooseAction = resolve;
                        }),
                );
                modal = vi.spyOn(vscode.window, 'showErrorMessage');
                mockEvaluate.mockRejectedValueOnce(
                    Object.assign(new Error('private session miss'), { name: 'EntraSignInRequiredError' }),
                );
                pty.handleInput('db.stats()');
                pty.handleInput('\r');
                await vi.waitFor(() => expect(warning).toHaveBeenCalledOnce());
                await new Promise((resolve) => setTimeout(resolve, 10));
                written = '';
                mockInitialize.mockClear();
                vi.mocked(ShellSessionManager).mockClear();
                connectionStateCalls = [
                    vi.spyOn(CredentialCache, 'getCredentials'),
                    vi.spyOn(CredentialCache, 'setCredentials'),
                    vi.spyOn(CredentialCache, 'deleteCredentials'),
                    vi.spyOn(ClustersClient, 'getLastVerifiedIdentity'),
                    vi.spyOn(ClustersClient, 'clearLastVerifiedIdentity'),
                    vi.spyOn(ClustersClient, 'getClient'),
                    vi.spyOn(ClustersClient, 'startAfterSignIn'),
                    vi.spyOn(ClustersClient, 'deleteClient'),
                    vi.spyOn(ClustersClient, 'latch'),
                    vi.spyOn(ClustersClient, 'unlatch'),
                    vi.spyOn(ClustersClient, 'invalidate'),
                ];
            });

            it.each([
                [
                    'before click',
                    'connectionRemoved',
                    'This connection was removed. Open a shell from another connection.',
                ],
                [
                    'before click',
                    'credentialsChanged',
                    'This shell is bound to the previous connection. Open a new shell from the tree.',
                ],
                [
                    'before click',
                    'identityChanged',
                    'This shell is bound to the previous connection. Open a new shell from the tree.',
                ],
                [
                    'during sign-in',
                    'connectionRemoved',
                    'This connection was removed. Open a shell from another connection.',
                ],
                [
                    'during sign-in',
                    'credentialsChanged',
                    'This shell is bound to the previous connection. Open a new shell from the tree.',
                ],
                [
                    'during sign-in',
                    'identityChanged',
                    'This shell is bound to the previous connection. Open a new shell from the tree.',
                ],
            ] as const)(
                'explains %s %s on the existing terminal only',
                async (stage, reason, message): Promise<void> => {
                    if (stage === 'before click') {
                        getEpoch.mockReturnValue(1);
                        getLatchReason.mockReturnValue(reason);
                    } else {
                        workerSignIn.recover.mockImplementationOnce(async (): Promise<undefined> => {
                            getLatchReason.mockReturnValue(reason);
                            return undefined;
                        });
                    }

                    chooseAction('Sign in again' as unknown as vscode.MessageItem);
                    await vi.waitFor(() => expect(written).toContain(message));

                    expect(written).toBe(`\r\x1b[8C\x1b[J\r\n${message}\r\ntestdb> \r\x1b[8C\x1b[J`);
                    expect(warning).toHaveBeenCalledExactlyOnceWith(
                        'Microsoft sign-in is required for this shell. Sign in again to continue.',
                        'Sign in again',
                    );
                    expect(modal).not.toHaveBeenCalled();
                    expect(workerSignIn.recover).toHaveBeenCalledTimes(stage === 'before click' ? 0 : 1);
                    expect(mockEvaluate).toHaveBeenCalledOnce();
                    expect(mockResetAfterSignIn).not.toHaveBeenCalled();
                    expect(mockInitialize).not.toHaveBeenCalled();
                    expect(ShellSessionManager).not.toHaveBeenCalled();
                    expect(mockKillWorker).not.toHaveBeenCalled();
                    expect(mockDispose).not.toHaveBeenCalled();
                    expect(workerSignIn.canRecover).toHaveBeenCalledOnce();
                    for (const call of connectionStateCalls) {
                        expect(call).not.toHaveBeenCalled();
                    }
                },
            );

            it.each([
                ['success', '', 0, 80, '\r\x1b[8C\x1b[J', '\r\x1b[8C\x1b[J', 'X'],
                ['success', 'abcdef', 2, 80, '\r\x1b[8Cabcdef\x1b[J', '\r\x1b[8Cabcdef\x1b[J\r\x1b[10C', 'abXcdef'],
                [
                    'before click',
                    'abcdef',
                    2,
                    80,
                    '\r\x1b[8Cabcdef\x1b[J',
                    '\r\x1b[8Cabcdef\x1b[J\r\x1b[10C',
                    'abXcdef',
                ],
                [
                    'during sign-in',
                    'abcdef',
                    2,
                    80,
                    '\r\x1b[8Cabcdef\x1b[J',
                    '\r\x1b[8Cabcdef\x1b[J\r\x1b[10C',
                    'abXcdef',
                ],
                [
                    'success',
                    'db.collection.find()',
                    15,
                    20,
                    '\x1b[1A\r\x1b[8Cdb.collection.find()\x1b[J',
                    '\r\x1b[8Cdb.collection.find()\x1b[J\r\x1b[3C',
                    'db.collection.fXind()',
                ],
                [
                    'before click',
                    'db.collection.find()',
                    2,
                    20,
                    '\r\x1b[8Cdb.collection.find()\x1b[J',
                    '\r\x1b[8Cdb.collection.find()\x1b[J\r\x1b[1A\x1b[10C',
                    'dbX.collection.find()',
                ],
                [
                    'during sign-in',
                    'db.c.find(1)',
                    0,
                    20,
                    '\r\x1b[8Cdb.c.find(1)\x1b[J',
                    '\r\x1b[8Cdb.c.find(1)\x1b[J\r\x1b[8C',
                    'Xdb.c.find(1)',
                ],
            ] as const)(
                'redraws %s feedback around "%s" at cursor %s, width %s without resetting or submitting it',
                async (stage, input, cursor, columns, oldRender, newRender, nextCommand): Promise<void> => {
                    const message =
                        stage === 'success'
                            ? 'Sign-in restored. Run your command again.'
                            : 'This connection was removed. Open a shell from another connection.';
                    if (stage === 'before click') {
                        getEpoch.mockReturnValue(1);
                        getLatchReason.mockReturnValue('connectionRemoved');
                    } else {
                        workerSignIn.recover.mockImplementationOnce(async () => {
                            if (stage === 'during sign-in') {
                                getLatchReason.mockReturnValue('connectionRemoved');
                                return undefined;
                            }
                            return { identity: workerSignIn.pin, epoch: 0 };
                        });
                    }
                    pty.setDimensions({ columns, rows: 24 });
                    pty.handleInput(input);
                    pty.handleInput('\x1b[H');
                    for (let i = 0; i < cursor; i++) {
                        pty.handleInput('\x1b[C');
                    }
                    const resetLine = vi.spyOn(pty['_inputHandler'], 'resetLine');
                    written = '';

                    chooseAction('Sign in again' as unknown as vscode.MessageItem);
                    await vi.waitFor(() => expect(written).toContain(message));

                    expect(written).toBe(`${oldRender}\r\n${message}\r\ntestdb> ${newRender}`);
                    expect(resetLine).not.toHaveBeenCalled();
                    expect(mockEvaluate).toHaveBeenCalledOnce();
                    expect(mockResetAfterSignIn).toHaveBeenCalledTimes(stage === 'success' ? 1 : 0);
                    expect(mockInitialize).not.toHaveBeenCalled();
                    expect(mockKillWorker).not.toHaveBeenCalled();
                    expect(modal).not.toHaveBeenCalled();
                    for (const call of connectionStateCalls) {
                        expect(call).not.toHaveBeenCalled();
                    }

                    getLatchReason.mockReturnValue(undefined);
                    mockEvaluate.mockResolvedValueOnce({ type: 'string', printable: '"continued"', durationMs: 1 });
                    pty.handleInput('X');
                    pty.handleInput('\r');
                    await vi.waitFor(() => expect(mockEvaluate).toHaveBeenCalledTimes(2));
                    expect(mockEvaluate).toHaveBeenLastCalledWith(nextCommand, columns);
                },
            );

            it.each(['success', 'failure'] as const)(
                'preserves the continuation prompt and accumulated lines after delayed %s',
                async (outcome): Promise<void> => {
                    const message =
                        outcome === 'success'
                            ? 'Sign-in restored. Run your command again.'
                            : 'This shell is bound to the previous connection. Open a new shell from the tree.';
                    workerSignIn.recover.mockImplementationOnce(async () => {
                        if (outcome === 'failure') {
                            getLatchReason.mockReturnValue('identityChanged');
                            return undefined;
                        }
                        return { identity: workerSignIn.pin, epoch: 0 };
                    });
                    pty.handleInput('db.test.find({');
                    pty.handleInput('\r');
                    pty.handleInput('name: "partial"');
                    pty.handleInput('\x1b[H');
                    const resetLine = vi.spyOn(pty['_inputHandler'], 'resetLine');
                    written = '';

                    chooseAction('Sign in again' as unknown as vscode.MessageItem);
                    await vi.waitFor(() => expect(written).toContain(message));

                    expect(written).toBe(
                        `\r\x1b[4Cname: "partial"\x1b[J\r\n${message}\r\n┆ > \r\x1b[4Cname: "partial"\x1b[J\r\x1b[4C`,
                    );
                    expect(resetLine).not.toHaveBeenCalled();
                    expect(mockEvaluate).toHaveBeenCalledOnce();

                    getLatchReason.mockReturnValue(undefined);
                    mockEvaluate.mockResolvedValueOnce({ type: null, printable: null, durationMs: 1 });
                    pty.handleInput('// ');
                    pty.handleInput('\r');
                    expect(mockEvaluate).toHaveBeenCalledOnce();
                    expect(written.endsWith('\r\n┆ > ')).toBe(true);
                    pty.handleInput('})');
                    pty.handleInput('\r');
                    await vi.waitFor(() => expect(mockEvaluate).toHaveBeenCalledTimes(2));
                    expect(mockEvaluate).toHaveBeenLastCalledWith('db.test.find({\n// name: "partial"\n})', 80);
                },
            );

            it.each(['success', 'before click', 'during sign-in'] as const)(
                'defers %s feedback during evaluation until the next database prompt',
                async (stage): Promise<void> => {
                    let resolveEvaluation!: (result: unknown) => void;
                    mockEvaluate.mockImplementationOnce(
                        () =>
                            new Promise((resolve) => {
                                resolveEvaluation = resolve;
                            }),
                    );
                    pty.handleInput('use 日本語');
                    pty.handleInput('\r');
                    written = '';
                    const message =
                        stage === 'success'
                            ? 'Sign-in restored. Run your command again.'
                            : 'This connection was removed. Open a shell from another connection.';
                    if (stage === 'before click') {
                        getEpoch.mockReturnValue(1);
                        getLatchReason.mockReturnValue('connectionRemoved');
                    } else {
                        workerSignIn.recover.mockImplementationOnce(async () => {
                            if (stage === 'during sign-in') {
                                getLatchReason.mockReturnValue('connectionRemoved');
                                return undefined;
                            }
                            return { identity: workerSignIn.pin, epoch: 0 };
                        });
                    }

                    chooseAction('Sign in again' as unknown as vscode.MessageItem);
                    await new Promise((resolve) => setTimeout(resolve, 20));

                    expect(written).toBe('');
                    expect(mockEvaluate).toHaveBeenCalledTimes(2);
                    resolveEvaluation({ type: null, printable: '"switched to db 日本語"', durationMs: 1 });
                    await vi.waitFor(() => expect(written).toContain('日本語> '));

                    expect(written).toBe(`switched to db 日本語\r\n${message}\r\n日本語> `);
                    expect(mockEvaluate).toHaveBeenCalledTimes(2);
                    getLatchReason.mockReturnValue(undefined);
                    written = '';
                    pty.handleInput('\r');
                    expect(written).toBe('\r\n日本語> ');
                    written = '';
                    pty.handleInput('x');
                    expect(written).toBe('\r\x1b[8Cx\x1b[J');
                },
            );

            it.each([
                ['success', 'closed'],
                ['success', 'disconnected'],
                ['failure', 'closed'],
                ['failure', 'disconnected'],
            ] as const)(
                'discards queued %s feedback when the terminal is %s',
                async (outcome, terminalState): Promise<void> => {
                    let resolveEvaluation!: (result: unknown) => void;
                    mockEvaluate.mockImplementationOnce(
                        () =>
                            new Promise((resolve) => {
                                resolveEvaluation = resolve;
                            }),
                    );
                    pty.handleInput('pending()');
                    pty.handleInput('\r');
                    written = '';
                    workerSignIn.recover.mockImplementationOnce(async () => {
                        if (outcome === 'failure') {
                            getLatchReason.mockReturnValue('connectionRemoved');
                            return undefined;
                        }
                        return { identity: workerSignIn.pin, epoch: 0 };
                    });

                    chooseAction('Sign in again' as unknown as vscode.MessageItem);
                    await new Promise((resolve) => setTimeout(resolve, 20));
                    expect(written).toBe('');
                    if (terminalState === 'closed') {
                        pty.close();
                    } else {
                        pty.disconnect();
                    }
                    const boundaryOutput = terminalState === 'closed' ? '' : 'Disconnected\r\ntestdb> ';
                    expect(written).toBe(boundaryOutput);
                    resolveEvaluation({ type: 'string', printable: '"obsolete result"', durationMs: 1 });
                    await new Promise((resolve) => setTimeout(resolve, 20));

                    expect(written).toBe(boundaryOutput);
                    expect(mockEvaluate).toHaveBeenCalledTimes(2);
                    if (terminalState === 'disconnected') {
                        getLatchReason.mockReturnValue(undefined);
                        pty.handleInput('\r');
                        expect(written).toBe(`${boundaryOutput}\r\ntestdb> `);
                    }
                },
            );

            it('waits for a safe prompt when input is disabled without an evaluation', async (): Promise<void> => {
                workerSignIn.recover.mockResolvedValueOnce({ identity: workerSignIn.pin, epoch: 0 });
                pty['_inputHandler'].setEnabled(false);

                chooseAction('Sign in again' as unknown as vscode.MessageItem);
                await vi.waitFor(() => expect(mockResetAfterSignIn).toHaveBeenCalledOnce());

                expect(written).toBe('');
                expect(mockEvaluate).toHaveBeenCalledOnce();
                pty['_inputHandler'].setEnabled(true);
                pty.handleInput('\r');
                expect(written).toBe('\r\nSign-in restored. Run your command again.\r\ntestdb> ');
                written = '';
                pty.handleInput('\r');
                expect(written).toBe('\r\ntestdb> ');
            });

            it('keeps the history selection and its saved draft after delayed success', async (): Promise<void> => {
                workerSignIn.recover.mockResolvedValueOnce({ identity: workerSignIn.pin, epoch: 0 });
                pty.handleInput('draft()');
                pty.handleInput('\x1b[A');
                written = '';

                chooseAction('Sign in again' as unknown as vscode.MessageItem);
                await vi.waitFor(() => expect(written).toContain('Sign-in restored.'));

                expect(written).toBe(
                    '\r\x1b[8Cdb.stats()\x1b[J\r\nSign-in restored. Run your command again.\r\ntestdb> \r\x1b[8Cdb.stats()\x1b[J',
                );
                expect(mockEvaluate).toHaveBeenCalledOnce();
                written = '';
                pty.handleInput('\x1b[B');
                expect(written).toBe('\r\x1b[8Cdraft()\x1b[J');
                mockEvaluate.mockResolvedValueOnce({ type: null, printable: null, durationMs: 1 });
                pty.handleInput('\r');
                await vi.waitFor(() => expect(mockEvaluate).toHaveBeenCalledTimes(2));
                expect(mockEvaluate).toHaveBeenLastCalledWith('draft()', 80);
            });

            it.each(['pending ghost', 'visible ghost', 'completion list'] as const)(
                'clears %s without resurrecting or accepting a suggestion after delayed success',
                async (suggestionState): Promise<void> => {
                    workerSignIn.recover.mockResolvedValueOnce({ identity: workerSignIn.pin, epoch: 0 });
                    const completions = vi.spyOn(ShellCompletionProvider.prototype, 'getCompletions').mockReturnValue({
                        candidates:
                            suggestionState === 'completion list'
                                ? [
                                      { label: 'help', insertText: 'help', kind: 'method' },
                                      { label: 'hello', insertText: 'hello', kind: 'method' },
                                  ]
                                : [{ label: 'help', insertText: 'help', kind: 'method' }],
                        prefix: 'hel',
                        replacementStart: 0,
                    });
                    pty.handleInput('hel');
                    if (suggestionState === 'visible ghost') {
                        await vi.waitFor(() => expect(written).toContain('p\x1b[1D'));
                    } else if (suggestionState === 'completion list') {
                        pty.handleInput('\x09');
                        expect(written).toContain('hello');
                    }
                    completions.mockClear();
                    written = '';

                    chooseAction('Sign in again' as unknown as vscode.MessageItem);
                    await vi.waitFor(() => expect(written).toContain('Sign-in restored.'));

                    const feedbackOutput = written;
                    expect(written).toBe(
                        `${suggestionState === 'visible ghost' ? '\x1b[K' : ''}\r\x1b[8Chel\x1b[J\r\nSign-in restored. Run your command again.\r\ntestdb> \r\x1b[8Chel\x1b[J`,
                    );
                    expect(pty['_completionListVisible']).toBe(false);
                    await new Promise((resolve) => setTimeout(resolve, 80));
                    expect(written).toBe(feedbackOutput);
                    expect(completions).not.toHaveBeenCalled();
                    expect(mockEvaluate).toHaveBeenCalledOnce();
                    mockEvaluate.mockResolvedValueOnce({ type: null, printable: null, durationMs: 1 });
                    pty.handleInput('\x1b[C');
                    pty.handleInput('\r');
                    await vi.waitFor(() => expect(mockEvaluate).toHaveBeenCalledTimes(2));
                    expect(mockEvaluate).toHaveBeenLastCalledWith('hel', 80);
                },
            );

            it.each([
                ['before click', 'cancelled'],
                ['before click', 'closed'],
                ['before click', 'revision changed'],
                ['before click', 'epoch only'],
                ['before click', 'unproven no latch'],
                ['before click', 'already completed'],
                ['during sign-in', 'cancelled'],
                ['during sign-in', 'closed'],
                ['during sign-in', 'revision changed'],
                ['during sign-in', 'epoch only'],
                ['during sign-in', 'unproven no latch'],
                ['during sign-in', 'already completed'],
            ] as const)('keeps %s %s quiet without reviving the worker', async (stage, outcome): Promise<void> => {
                const supersede = (): void => {
                    if (outcome === 'closed') {
                        pty.close();
                    } else if (outcome === 'revision changed') {
                        pty.disconnect();
                    }
                    getEpoch.mockReturnValue(2);
                    getLatchReason.mockReturnValue(
                        outcome === 'closed' || outcome === 'revision changed' || outcome === 'cancelled'
                            ? 'connectionRemoved'
                            : undefined,
                    );
                    written = '';
                    mockDispose.mockClear();
                    mockKillWorker.mockClear();
                };
                if (stage === 'before click') {
                    supersede();
                } else {
                    workerSignIn.recover.mockImplementationOnce(async () => {
                        supersede();
                        if (outcome === 'cancelled') {
                            const { UserCancelledError } = await import('@microsoft/vscode-azext-utils');
                            throw new UserCancelledError('shell.signInAgain');
                        }
                        return outcome === 'unproven no latch' ? undefined : { identity: workerSignIn.pin, epoch: 1 };
                    });
                }

                chooseAction(
                    stage === 'before click' && outcome === 'cancelled'
                        ? undefined
                        : ('Sign in again' as unknown as vscode.MessageItem),
                );
                await new Promise((resolve) => setTimeout(resolve, 20));

                expect(written).toBe('');
                expect(warning).toHaveBeenCalledOnce();
                expect(modal).not.toHaveBeenCalled();
                expect(workerSignIn.recover).toHaveBeenCalledTimes(stage === 'before click' ? 0 : 1);
                expect(mockEvaluate).toHaveBeenCalledOnce();
                expect(mockResetAfterSignIn).not.toHaveBeenCalled();
                expect(mockInitialize).not.toHaveBeenCalled();
                expect(ShellSessionManager).not.toHaveBeenCalled();
                expect(mockKillWorker).not.toHaveBeenCalled();
                expect(mockDispose).not.toHaveBeenCalled();
                expect(workerSignIn.canRecover).toHaveBeenCalledOnce();
                for (const call of connectionStateCalls) {
                    expect(call).not.toHaveBeenCalled();
                }
            });
        });

        it('carries URL attribution into actual shell startup', async (): Promise<void> => {
            const deepLink = { deepLinkCorrelationId: 'link-attempt', deepLinkSource: 'docs' };
            pty = new DocumentDBShellPty({ ...defaultOptions, deepLink });
            pty.open(undefined);
            await new Promise((resolve) => setTimeout(resolve, 10));
            expect(mockSessionTelemetry).toHaveLength(1);
            expect(mockSessionTelemetry[0]).toMatchObject({
                ...deepLink,
                activationSource: 'deepLink',
                shellSessionId: pty.shellSessionId,
            });
            pty.close();
        });

        it('keeps the metadata link captured when the shell was created', async (): Promise<void> => {
            const existingClient = vi.spyOn(ClustersClient, 'getExistingClient');
            existingClient.mockReturnValue({ connectionCorrelationId: 'original-id' } as ClustersClient);
            pty = new DocumentDBShellPty(defaultOptions);
            existingClient.mockReturnValue({ connectionCorrelationId: 'replacement-id' } as ClustersClient);
            pty.open(undefined);
            await new Promise((resolve) => setTimeout(resolve, 10));
            expect(mockSessionTelemetry).toHaveLength(1);
            expect(mockSessionTelemetry[0]).toMatchObject({ connectionCorrelationId: 'original-id' });
            pty.close();
        });

        it('should display welcome banner immediately', () => {
            pty.open(undefined);

            expect(written).toContain('DocumentDB Shell');
        });

        it('should display the shell logo with connection details', async () => {
            pty.open(undefined);

            await new Promise((resolve) => setTimeout(resolve, 10));

            expect(written).toContain('╭────╮\r\n│ >_ │ DocumentDB Shell\r\n╰────╯');
            expect(written.match(/Connected to: TestCluster/g)).toHaveLength(1);
            expect(written).not.toContain('│ TestCluster');
        });

        it('should show spinner during connection and clear it after', async () => {
            // Slow down init so we can observe the spinner label
            let resolveInit!: (value: unknown) => void;
            mockInitialize.mockReturnValue(
                new Promise((resolve) => {
                    resolveInit = resolve;
                }),
            );
            pty.open(undefined);

            // Wait for the spinner's setTimeout(…, 0) to fire
            await new Promise((resolve) => setTimeout(resolve, 10));
            expect(written).toContain('Connecting and authenticating');

            // Resolve initialization
            resolveInit({
                host: 'test-host.documents.azure.com:10255',
                authMechanism: 'NativeAuth',
                isEmulator: false,
            });
            await new Promise((resolve) => setTimeout(resolve, 10));

            // Spinner output should be cleared; connection info should appear
            expect(written).toContain('Connected to');
        });

        it('should initialize session on open', () => {
            pty.open(undefined);
            expect(mockInitialize).toHaveBeenCalled();
        });

        it('should show prompt after successful connection', async () => {
            pty.open(undefined);
            // Wait for async init to complete
            await new Promise((resolve) => setTimeout(resolve, 10));
            expect(written).toContain('testdb> ');
            expect(written).toContain('Connected to: TestCluster (test-host.documents.azure.com:10255)');
            expect(written).toContain('SCRAM');
            expect(written).toContain('Database: testdb');
            expect(written).not.toContain('{1}');
        });

        it('should not repeat the host when it matches the connection name', async () => {
            mockInitialize.mockResolvedValueOnce({
                host: 'TestCluster',
                additionalHostCount: 0,
                authMechanism: 'NativeAuth',
                isEmulator: false,
            });

            pty.open(undefined);
            await new Promise((resolve) => setTimeout(resolve, 10));

            expect(written).toContain('Connected to: TestCluster');
            expect(written).not.toContain('Connected to: TestCluster (TestCluster)');
        });

        it('should summarize additional hosts in the connection label', async () => {
            mockInitialize.mockResolvedValueOnce({
                host: 'db-a.example.com:27017',
                additionalHostCount: 3,
                authMechanism: 'NativeAuth',
                isEmulator: false,
            });

            pty.open(undefined);
            await new Promise((resolve) => setTimeout(resolve, 10));

            expect(written).toContain('Connected to: TestCluster (db-a.example.com:27017 +3 more)');
        });

        it.each([
            ['NativeAuth', 'Username and Password (SCRAM)'],
            ['MicrosoftEntraID', 'Microsoft Entra ID (Account)'],
            ['ManagedIdentity', 'Microsoft Entra ID (Managed Identity)'],
            ['NoAuth', 'No Authentication'],
        ] as const)('should display the %s authentication label', async (authMechanism, expectedLabel) => {
            mockInitialize.mockResolvedValueOnce({
                host: 'test-host.documents.azure.com:10255',
                authMechanism,
                isEmulator: false,
            });

            pty.open(undefined);
            await new Promise((resolve) => setTimeout(resolve, 10));

            expect(written).toContain(`Authentication: ${expectedLabel}`);
        });

        it('should display an optional account name as the identity', async () => {
            mockInitialize.mockResolvedValueOnce({
                host: 'test-host.documents.azure.com:10255',
                authMechanism: 'MicrosoftEntraID',
                isEmulator: false,
                displayName: 'alex@contoso.com',
            });

            pty.open({ columns: 120, rows: 30 });
            await new Promise((resolve) => setTimeout(resolve, 10));

            expect(written).toContain(
                'Identity: alex@contoso.com | Authentication: Microsoft Entra ID (Account) | Database: testdb',
            );
        });

        it('should display a SCRAM username as the identity', async () => {
            mockInitialize.mockResolvedValueOnce({
                host: 'test-host.documents.azure.com:10255',
                authMechanism: 'NativeAuth',
                isEmulator: false,
                username: 'app-user',
            });

            pty.open({ columns: 120, rows: 30 });
            await new Promise((resolve) => setTimeout(resolve, 10));

            expect(written).toContain(
                'Identity: app-user | Authentication: Username and Password (SCRAM) | Database: testdb',
            );
        });

        it('should stack connection details in a narrow terminal', async () => {
            mockInitialize.mockResolvedValueOnce({
                host: 'test-host.documents.azure.com:10255',
                authMechanism: 'ManagedIdentity',
                isEmulator: false,
                displayName: 'alex@contoso.com',
            });

            pty.open({ columns: 80, rows: 30 });
            await new Promise((resolve) => setTimeout(resolve, 10));

            expect(written).toContain(
                'Identity: alex@contoso.com\r\nAuthentication: Microsoft Entra ID (Managed Identity)\r\nDatabase: testdb',
            );
            expect(written).not.toContain('Identity: alex@contoso.com | Authentication:');
        });

        it('should show error and stay open on connection failure', async () => {
            const notification = vi.spyOn(vscode.window, 'showErrorMessage');
            mockInitialize.mockRejectedValue(new Error('Connection refused'));
            pty.open(undefined);
            await new Promise((resolve) => setTimeout(resolve, 10));
            expect(written).toContain('Failed to connect: Connection refused');
            expect(notification).toHaveBeenCalledOnce();
            // Closing would dispose the terminal and take the message with it; the prompt lets the
            // user retry, since evaluate() re-initializes an uninitialized session.
            expect(closeCode).toBeUndefined();
            expect(written).toContain('testdb> ');
        });

        it('redacts cached credentials before logging the failure to the output channel', async () => {
            CredentialCache.setAuthCredentials(
                'test-cluster-id',
                AuthMethodId.NativeAuth,
                'mongodb://localhost:10260/',
                { connectionUser: 'qs_user', connectionPassword: 'sup3r-s3cret' },
            );
            mockInitialize.mockRejectedValue(
                new Error('Invalid connection string: mongodb://qs_user:sup3r-s3cret@localhost:10260/'),
            );

            pty.open(undefined);
            await new Promise((resolve) => setTimeout(resolve, 10));

            const logged = vi.mocked(ext.outputChannel.error).mock.calls.map(String).join('\n');
            expect(logged).toContain('[Shell] Failed to connect');
            expect(logged).not.toContain('sup3r-s3cret');

            CredentialCache.deleteCredentials('test-cluster-id');
        });
    });

    describe('handleInput — line submission', () => {
        beforeEach(async () => {
            pty.open(undefined);
            await new Promise((resolve) => setTimeout(resolve, 10));
            written = ''; // Reset to capture only subsequent output
        });

        it('should put a disconnect while idle on its own line with one new prompt', () => {
            pty.disconnect();

            expect(written).toBe('\r\nDisconnected\r\ntestdb> ');
            expect(written.match(/Disconnected/g)).toHaveLength(1);
            expect(written.match(/testdb> /g)).toHaveLength(1);
        });

        it('should preserve and visibly redraw partially typed single-line input after disconnect', async () => {
            mockEvaluate.mockResolvedValue({
                type: 'string',
                printable: '"continued"',
                durationMs: 1,
            });
            pty.handleInput('db.stats');
            written = '';

            pty.disconnect();

            expect(written).toBe('\r\nDisconnected\r\ntestdb> \r\x1b[8Cdb.stats\x1b[J');
            expect(written.match(/Disconnected/g)).toHaveLength(1);
            expect(written.match(/testdb> /g)).toHaveLength(1);

            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 10));
            expect(mockEvaluate).toHaveBeenCalledExactlyOnceWith('db.stats', 80);
        });

        it('should preserve the logical cursor in partially typed single-line input after disconnect', async () => {
            mockEvaluate.mockResolvedValue({
                type: 'string',
                printable: '"continued"',
                durationMs: 1,
            });
            pty.handleInput('abcdef');
            pty.handleInput('\x1b[H');
            pty.handleInput('\x1b[C');
            pty.handleInput('\x1b[C');

            pty.disconnect();

            expect(mockEvaluate).not.toHaveBeenCalled();
            pty.handleInput('X');
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 10));
            expect(mockEvaluate).toHaveBeenCalledExactlyOnceWith('abXcdef', 80);
        });

        it('should move to the end of a wrapped partial line before disconnect output', () => {
            const input = 'db.collection.find()';
            expect(input).toHaveLength(20);
            pty.setDimensions({ columns: 20, rows: 24 });
            pty.handleInput(input);
            pty.handleInput('\x1b[H');
            written = '';

            pty.disconnect();

            expect(written).toBe(
                `\r\x1b[8C${input}\x1b[J\r\nDisconnected\r\ntestdb> \r\x1b[8C${input}\x1b[J\r\x1b[1A\x1b[8C`,
            );
            expect(mockEvaluate).not.toHaveBeenCalled();
        });

        it('should stop an evaluation without an extra newline or late output after disconnect', async () => {
            let rejectEvaluation: (error: Error) => void = () => {
                throw new Error('Expected evaluation to be pending');
            };
            mockEvaluate.mockImplementation(
                () =>
                    new Promise((_resolve, reject) => {
                        rejectEvaluation = reject;
                    }),
            );

            pty.handleInput('db.test.find()');
            pty.handleInput('\r');
            written = '';
            pty.disconnect();

            expect(written).toBe('Disconnected\r\ntestdb> ');
            rejectEvaluation(new Error('Worker terminated'));
            await new Promise((resolve) => setTimeout(resolve, 10));
            expect(written).toBe('Disconnected\r\ntestdb> ');
            expect(mockEvaluate).toHaveBeenCalledExactlyOnceWith('db.test.find()', 80);
        });

        it('should keep prior multi-line output but discard the pending line on disconnect', async () => {
            pty.handleInput('db.test.find({');
            pty.handleInput('\r');
            pty.handleInput('name: "partial"');
            const priorOutput = written;

            pty.disconnect();

            const disconnectOutput = written.slice(priorOutput.length);
            expect(written.startsWith(priorOutput)).toBe(true);
            expect(disconnectOutput).toBe('\r\nDisconnected\r\ntestdb> ');

            mockEvaluate.mockResolvedValue({
                type: null,
                printable: '"fresh"',
                durationMs: 1,
            });
            pty.handleInput('fresh()');
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 10));
            expect(mockEvaluate).toHaveBeenCalledExactlyOnceWith('fresh()', 80);
        });

        it('should show new prompt on empty Enter', async () => {
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 10));
            expect(written).toContain('testdb> ');
        });

        it('should evaluate non-empty input', async () => {
            mockEvaluate.mockResolvedValue({
                type: 'string',
                printable: '"hello"',
                durationMs: 5,
            });

            pty.handleInput('db.test.find()');
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 10));

            expect(mockEvaluate).toHaveBeenCalledWith('db.test.find()', 80);
        });

        it('should display evaluation result', async () => {
            mockEvaluate.mockResolvedValue({
                type: 'string',
                printable: '"test result"',
                durationMs: 5,
            });

            pty.handleInput('db.test.find()');
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 10));

            expect(written).toContain('test result');
        });

        it('should reset rejected input before the connection can reconnect', async () => {
            const getLatchReason = vi
                .spyOn(ClustersClient, 'getLatchReason')
                .mockReturnValueOnce('userDisconnected')
                .mockReturnValue(undefined);
            mockEvaluate.mockResolvedValue({
                type: null,
                printable: '"done"',
                durationMs: 1,
            });

            pty.handleInput('rejected');
            pty.handleInput('\r');
            expect(written).toContain('Disconnected');
            expect(written).toContain('testdb> ');

            written = '';
            pty.handleInput('accepted');
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 10));

            expect(mockEvaluate).toHaveBeenCalledExactlyOnceWith('accepted', 80);
            expect(getLatchReason).toHaveBeenCalled();
        });

        it.each([
            ['userDisconnected', 'Disconnected. Reconnect from the tree, then run your command again.'],
            ['unreachable', 'The connection is unavailable. Check the server or network, then run your command again.'],
            [
                'credentialsRejected',
                'The saved credentials were rejected. Update them from the tree, then run your command again.',
            ],
            [
                'credentialsUpdating',
                'This connection is being updated. Run your command again when the update finishes.',
            ],
            ['connectionRemoved', 'This connection was removed. Open a shell from another connection.'],
            ['credentialsChanged', 'This shell is bound to the previous connection. Open a new shell from the tree.'],
            ['identityChanged', 'This shell is bound to the previous connection. Open a new shell from the tree.'],
            [
                'credentialsMissing',
                'This connection is unavailable. Reconnect from the tree, then run your command again.',
            ],
            ['signInRequired', 'This connection is unavailable. Reconnect from the tree, then run your command again.'],
        ] as const)('uses %s guidance for latch and worker failures', async (reason, message) => {
            vi.spyOn(ClustersClient, 'getLatchReason').mockReturnValueOnce(reason).mockReturnValue(undefined);

            pty.handleInput('blocked');
            pty.handleInput('\r');
            expect(written).toContain(message);
            expect(mockEvaluate).not.toHaveBeenCalled();

            written = '';
            const failure = new ConnectionUnavailableError(reason);
            mockEvaluate.mockRejectedValueOnce(failure);

            pty.handleInput('retry');
            pty.handleInput('\r');
            await vi.waitFor(() => expect(written).toContain(message));

            expect(written).toContain(message);
            expect(mockEvaluate).toHaveBeenCalledExactlyOnceWith('retry', 80);
        });

        it('should display error message on evaluation failure', async () => {
            mockEvaluate.mockRejectedValue(new Error('Syntax error'));

            pty.handleInput('invalid{}');
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 10));

            expect(written).toContain('Syntax error');
        });

        it('should suppress the worker termination error when Disconnect cancels evaluation', async () => {
            let rejectEvaluation: (error: Error) => void = () => {
                throw new Error('Expected evaluation to be pending');
            };
            mockEvaluate.mockImplementation(
                () =>
                    new Promise((_resolve, reject) => {
                        rejectEvaluation = reject;
                    }),
            );

            pty.handleInput('db.test.find()');
            pty.handleInput('\r');
            pty.disconnect();
            rejectEvaluation(new Error('Worker terminated'));
            await new Promise((resolve) => setTimeout(resolve, 10));

            expect(written).toContain('Disconnected');
            expect(written).not.toContain('Worker terminated');
        });

        it('should normalize bare \\n in multi-line error messages to \\r\\n', async () => {
            // Many driver / server error messages embed bare LFs to delimit
            // a multi-line explanation. Without normalization the terminal
            // moves the cursor down but not to column 0, producing a staircase.
            // The terminating \r\n that writeLine appends should be the ONLY
            // CR-LF pair followed by no further characters in the captured
            // output for this error.
            mockEvaluate.mockRejectedValue(new Error('first line\nsecond line\nthird line'));

            pty.handleInput('db.cmd()');
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 10));

            expect(written).toContain('first line\r\nsecond line\r\nthird line');
            // Scope the "no bare LF" assertion to the error block itself so the
            // test doesn't accidentally start failing if some future, unrelated
            // output later in the captured buffer happens to contain a bare LF.
            const errorBlock = written.slice(written.indexOf('first line'));
            const bareLfCount = (errorBlock.match(/(?<!\r)\n/g) ?? []).length;
            expect(bareLfCount).toBe(0);
        });

        it('should show prompt after evaluation completes', async () => {
            mockEvaluate.mockResolvedValue({
                type: null,
                printable: '"done"',
                durationMs: 1,
            });

            pty.handleInput('x');
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 10));

            // Count prompts — should have a new one after result
            const prompts = written.split('testdb> ');
            expect(prompts.length).toBeGreaterThanOrEqual(2);
        });
    });

    describe('special results', () => {
        beforeEach(async () => {
            pty.open(undefined);
            await new Promise((resolve) => setTimeout(resolve, 10));
            written = '';
        });

        it('should close terminal on exit result', async () => {
            mockEvaluate.mockResolvedValue({
                type: 'exit',
                printable: '""',
                durationMs: 0,
            });

            pty.handleInput('exit');
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 10));

            expect(closeCode).toBe(0);
            expect(mockDispose).toHaveBeenCalled();
        });

        it('should clear screen on clear result', async () => {
            mockEvaluate.mockResolvedValue({
                type: 'clear',
                printable: '""',
                durationMs: 0,
            });

            pty.handleInput('cls');
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 10));

            // ANSI clear screen + scrollback clear sequence
            expect(written).toContain('\x1b[2J\x1b[3J\x1b[H');
        });
    });

    describe('database switching', () => {
        let prewarmCollections: MockInstance;

        beforeEach(async () => {
            mockInitialize.mockResolvedValue({
                host: 'test-host.documents.azure.com:10255',
                authMechanism: 'NativeAuth',
                isEmulator: false,
            });
            prewarmCollections = vi
                .spyOn(ShellCompletionProvider.prototype, 'prewarmCollections')
                .mockResolvedValue(undefined);
            pty.open(undefined);
            await new Promise((resolve) => setTimeout(resolve, 10));
            written = '';
        });

        it('should prewarm collections for the initial database after connecting', () => {
            expect(prewarmCollections).toHaveBeenCalledWith({
                clusterId: 'test-cluster-id',
                databaseName: 'testdb',
            });
        });

        it('should update prompt after use <db> result', async () => {
            mockEvaluate.mockResolvedValue({
                type: null,
                printable: JSON.stringify('switched to db newdb'),
                durationMs: 1,
            });

            pty.handleInput('use newdb');
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 10));

            expect(written).toContain('newdb> ');
            expect(prewarmCollections).toHaveBeenCalledWith({
                clusterId: 'test-cluster-id',
                databaseName: 'newdb',
            });
        });

        it('should update terminal title after use <db> for Entra ID sessions', async () => {
            mockInitialize.mockResolvedValue({
                host: 'test-host.documents.azure.com:10255',
                authMechanism: 'MicrosoftEntraID',
                isEmulator: false,
                username: undefined,
            });

            pty = new DocumentDBShellPty(defaultOptions);
            pty.onDidWrite((data) => {
                written += data;
            });
            pty.onDidClose((code) => {
                closeCode = code;
            });
            pty.onDidChangeName((name) => {
                terminalName = name;
            });

            pty.open(undefined);
            await new Promise((resolve) => setTimeout(resolve, 10));

            mockEvaluate.mockResolvedValue({
                type: null,
                printable: JSON.stringify('switched to db newdb'),
                durationMs: 1,
            });

            pty.handleInput('use newdb');
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 10));

            expect(terminalName).toBe('DocumentDB: TestCluster/newdb');
        });
    });

    describe('print suppression', () => {
        beforeEach(async () => {
            pty.open(undefined);
            await new Promise((resolve) => setTimeout(resolve, 10));
            written = '';
        });

        it('should suppress null display when printableIsUndefined is true', async () => {
            mockEvaluate.mockResolvedValue({
                type: null,
                printable: 'null',
                durationMs: 1,
                printableIsUndefined: true,
            });

            pty.handleInput("print('hello')");
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 10));

            // Should NOT contain "null" in output (only the prompt)
            expect(written).not.toContain('null');
        });
    });

    describe('close', () => {
        it('should dispose session manager on close', () => {
            pty.open(undefined);
            pty.close();
            expect(mockDispose).toHaveBeenCalled();
        });

        it('should stop the spinner when closing during initialization', async () => {
            let resolveInit!: (value: unknown) => void;
            mockInitialize.mockReturnValue(
                new Promise((resolve) => {
                    resolveInit = resolve;
                }),
            );

            const stopSpy = vi.spyOn(ShellSpinner.prototype, 'stop');

            pty.open(undefined);
            await new Promise((resolve) => setTimeout(resolve, 10));

            const callsBeforeClose = stopSpy.mock.calls.length;
            pty.close();

            expect(stopSpy).toHaveBeenCalledTimes(callsBeforeClose + 1);

            resolveInit({
                host: 'test-host.documents.azure.com:10255',
                authMechanism: 'NativeAuth',
                isEmulator: false,
            });
        });
    });

    describe('Ctrl+C interrupt', () => {
        beforeEach(async () => {
            pty.open(undefined);
            await new Promise((resolve) => setTimeout(resolve, 10));
            written = '';
        });

        it('should show new prompt on Ctrl+C when not evaluating', () => {
            pty.handleInput('partial input');
            pty.handleInput('\x03'); // Ctrl+C
            expect(written).toContain('testdb> ');
        });
    });

    describe('ghost text — append-only invariant', () => {
        /** Dim + gray prefix emitted by ShellGhostText. */
        const GHOST_STYLE = '\x1b[2m';
        /** Ghost text is debounced by 50 ms in the PTY. */
        const afterGhostDebounce = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 80));

        beforeEach(async () => {
            settingOverrides['documentDB.shell.display.colorSupport'] = true;
            pty.open(undefined);
            await new Promise((resolve) => setTimeout(resolve, 10));
            written = '';
        });

        it('renders ghost text when the cursor sits at the end of the buffer', async () => {
            pty.handleInput('hel'); // 'help' is the only top-level command with this prefix

            await afterGhostDebounce();

            expect(written).toContain(`${GHOST_STYLE}p`);
        });

        it('renders no ghost text when the cursor is mid-buffer', async () => {
            pty.handleInput('hel))');
            await afterGhostDebounce();

            pty.handleInput('\x1b[D\x1b[D'); // cursor back between 'hel' and '))'
            written = '';

            pty.handleInput('\x1b[3~'); // Delete — buffer becomes 'hel)', cursor stays at 3
            await afterGhostDebounce();

            expect(written).not.toContain(GHOST_STYLE);
        });
    });

    describe('ghost text — candidate description hint', () => {
        /** Dim + gray prefix emitted by ShellGhostText. */
        const GHOST_STYLE = '\x1b[2m';
        const afterGhostDebounce = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 80));

        beforeEach(async () => {
            settingOverrides['documentDB.shell.display.colorSupport'] = true;
            pty.open(undefined);
            await new Promise((resolve) => setTimeout(resolve, 10));
            written = '';
        });

        it("shows the candidate's description once it is fully typed", async () => {
            pty.handleInput('help'); // exact, single candidate — nothing left to insert

            await afterGhostDebounce();

            expect(written).toContain(`${GHOST_STYLE}  🛈 Show help`);
        });

        it('yields the row to an insertable completion', async () => {
            pty.handleInput('hel'); // 'help' is still incomplete

            await afterGhostDebounce();

            expect(written).toContain(`${GHOST_STYLE}p`);
            expect(written).not.toContain('🛈');
        });

        it('appears after Tab completes the candidate, as if it had been typed in full', async () => {
            pty.handleInput('hel');
            await afterGhostDebounce();
            written = '';

            pty.handleInput('\x09'); // Tab — buffer becomes 'help'
            await afterGhostDebounce();

            expect(written).toContain(`${GHOST_STYLE}  🛈 Show help`);
        });

        it('appears after Right Arrow accepts the ghost, as if it had been typed in full', async () => {
            pty.handleInput('hel');
            await afterGhostDebounce();
            written = '';

            pty.handleInput('\x1b[C'); // Right Arrow — accepts the ghost
            await afterGhostDebounce();

            expect(written).toContain(`${GHOST_STYLE}  🛈 Show help`);
        });

        it('is not insertable', async () => {
            mockEvaluate.mockResolvedValue({ type: 'string', printable: '"x"', durationMs: 1 });

            pty.handleInput('help');
            await afterGhostDebounce();

            pty.handleInput('\x09'); // Tab
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 10));

            expect(mockEvaluate).toHaveBeenCalledWith('help', 80);
        });
    });

    describe('ghost text — bracket-notation preview', () => {
        /** Dim + gray prefix emitted by ShellGhostText. */
        const GHOST_STYLE = '\x1b[2m';
        const afterGhostDebounce = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 80));

        /**
         * A collection whose name is not a valid JS identifier: Tab has to
         * rewrite the `db.` dot, which inline ghost text cannot represent.
         */
        function mockBracketNotationCandidate(): void {
            vi.spyOn(ShellCompletionProvider.prototype, 'getCompletions').mockReturnValue({
                candidates: [
                    {
                        label: 'restaurants-something',
                        insertText: "['restaurants-something']",
                        kind: 'collection',
                        replaceCharsBefore: 1,
                    },
                ],
                prefix: 'rest',
                replacementStart: 3,
            });
        }

        beforeEach(async () => {
            settingOverrides['documentDB.shell.display.colorSupport'] = true;
            pty.open(undefined);
            await new Promise((resolve) => setTimeout(resolve, 10));
            written = '';
        });

        it('advertises what Tab would produce instead of showing nothing', async () => {
            mockBracketNotationCandidate();

            pty.handleInput('db.rest');
            await afterGhostDebounce();

            expect(written).toContain(`${GHOST_STYLE}  🛈 ['restaurants-something']`);
        });

        it('previews exactly what Tab then produces', async () => {
            mockBracketNotationCandidate();
            mockEvaluate.mockResolvedValue({ type: 'string', printable: '"x"', durationMs: 1 });

            pty.handleInput('db.rest');
            await afterGhostDebounce();

            pty.handleInput('\x09'); // Tab
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 10));

            expect(mockEvaluate).toHaveBeenCalledWith("db['restaurants-something']", 80);
        });
    });

    describe('ghost text — collection count at `db.`', () => {
        /** Dim + gray prefix emitted by ShellGhostText. */
        const GHOST_STYLE = '\x1b[2m';
        const afterGhostDebounce = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 80));

        /**
         * `db.` always returns every database method alongside the collections,
         * so it is never a single candidate.
         */
        function mockDbDotCandidates(collectionNames: string[]): void {
            vi.spyOn(ShellCompletionProvider.prototype, 'getCompletions').mockReturnValue({
                candidates: [
                    ...collectionNames.map((name) => ({
                        label: name,
                        insertText: name,
                        kind: 'collection' as const,
                    })),
                    { label: 'getName', insertText: 'getName', kind: 'method' as const },
                    { label: 'runCommand', insertText: 'runCommand', kind: 'method' as const },
                ],
                prefix: '',
                replacementStart: 3,
            });
        }

        beforeEach(async () => {
            settingOverrides['documentDB.shell.display.colorSupport'] = true;
            pty.open(undefined);
            await new Promise((resolve) => setTimeout(resolve, 10));
            written = '';
        });

        it('says how many collections the database holds', async () => {
            mockDbDotCandidates(['a', 'b', 'c', 'd', 'e', 'f', 'g']);

            pty.handleInput('db.');
            await afterGhostDebounce();

            expect(written).toContain(`${GHOST_STYLE}  🛈 7 collections`);
        });

        it('says it in the singular for one collection', async () => {
            mockDbDotCandidates(['restaurants']);

            pty.handleInput('db.');
            await afterGhostDebounce();

            expect(written).toContain(`${GHOST_STYLE}  🛈 1 collection`);
            expect(written).not.toContain('1 collections');
        });

        it('stays silent on a cold cache, which yields no collection candidates', async () => {
            mockDbDotCandidates([]);

            pty.handleInput('db.');
            await afterGhostDebounce();

            expect(written).not.toContain(GHOST_STYLE);
        });

        it('is informational — Tab still shows the candidate list', async () => {
            mockDbDotCandidates(['restaurants']);

            pty.handleInput('db.');
            await afterGhostDebounce();
            written = '';

            pty.handleInput('\x09'); // Tab

            expect(written).toContain('restaurants');
            expect(written).toContain('getName');
            expect(written).toContain('runCommand');
        });

        it('outranks a history suggestion, which `db.` almost always has', async () => {
            mockEvaluate.mockResolvedValue({ type: 'string', printable: '"x"', durationMs: 1 });
            mockDbDotCandidates(['restaurants']);

            pty.handleInput('db.restaurants.find()');
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 20));
            written = '';

            pty.handleInput('db.');
            await afterGhostDebounce();

            expect(written).toContain(`${GHOST_STYLE}  🛈 1 collection`);
            expect(written).not.toContain(`${GHOST_STYLE}restaurants.find()`);
        });

        it('previews a bracket-notation collection rather than counting it, once a prefix is typed', async () => {
            vi.spyOn(ShellCompletionProvider.prototype, 'getCompletions').mockReturnValue({
                candidates: [
                    {
                        label: 'restaurants-original',
                        insertText: "['restaurants-original']",
                        kind: 'collection',
                        replaceCharsBefore: 1,
                    },
                ],
                prefix: 'rest',
                replacementStart: 3,
            });

            pty.handleInput('db.rest');
            await afterGhostDebounce();

            expect(written).toContain(`${GHOST_STYLE}  🛈 ['restaurants-original']`);
        });
    });

    describe('ghost text — history autosuggestion', () => {
        /** Dim + gray prefix emitted by ShellGhostText. */
        const GHOST_STYLE = '\x1b[2m';
        const afterGhostDebounce = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 80));

        beforeEach(async () => {
            settingOverrides['documentDB.shell.display.colorSupport'] = true;
            pty.open(undefined);
            await new Promise((resolve) => setTimeout(resolve, 10));
            mockEvaluate.mockResolvedValue({ type: 'string', printable: '"x"', durationMs: 1 });
            written = '';
        });

        it('suggests the rest of a previously run command', async () => {
            // Bracket notation and all — no syntax awareness required.
            pty.handleInput("db['restaurants-something'].find()");
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 20));
            written = '';

            pty.handleInput('db[');
            await afterGhostDebounce();

            expect(written).toContain(`${GHOST_STYLE}'restaurants-something'].find()`);
        });

        it('counts one shown event while typing through the same history entry', async () => {
            pty.handleInput('zebra command');
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 20));

            pty.handleInput('z');
            await afterGhostDebounce();
            pty.handleInput('e');
            await afterGhostDebounce();

            const shownCalls = (accumulateTelemetry as Mock).mock.calls.filter(
                ([eventName]) => eventName === 'shell.historySuggestion',
            );
            expect(shownCalls).toHaveLength(1);
        });

        it('yields to a completion candidate, which can also be accepted', async () => {
            pty.handleInput('help me');
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 20));
            written = '';

            pty.handleInput('hel');
            await afterGhostDebounce();

            // 'help' is a real completion candidate, so it owns the row.
            expect(written).toContain(`${GHOST_STYLE}p`);
            expect(written).not.toContain(`${GHOST_STYLE}p me`);
        });

        it('counts a shown completion as offered by the shell', async () => {
            (accumulateTelemetry as Mock).mockClear();

            pty.handleInput('hel');
            await afterGhostDebounce();

            const offered = (accumulateTelemetry as Mock).mock.calls.find(
                ([eventName]) => eventName === 'completion.offered',
            );
            expect(offered).toBeDefined();
            const sample = { measurements: {} as Record<string, number> };
            (offered?.[1] as (s: typeof sample) => void)(sample);
            expect(sample.measurements).toEqual({ src_shell: 1 });
        });

        it('yields to the description of a fully typed candidate', async () => {
            pty.handleInput('db.restaurants.find()');
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 20));
            written = '';

            pty.handleInput('db');
            await afterGhostDebounce();

            expect(written).toContain(`${GHOST_STYLE}  🛈 Current database`);
            expect(written).not.toContain(`${GHOST_STYLE}.restaurants.find()`);
        });

        it('is insertable', async () => {
            pty.handleInput('db.restaurants.countDocuments({})');
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 20));

            pty.handleInput('db.restaurants.c');
            await afterGhostDebounce();

            pty.handleInput('\x1b[C'); // Right Arrow accepts ghost text
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 20));

            expect(mockEvaluate).toHaveBeenLastCalledWith('db.restaurants.countDocuments({})', 80);
        });
    });

    describe('Tab versus ghost text — which key owns which job', () => {
        const afterGhostDebounce = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 80));

        const DATABASES = ['Copies', 'MyDatabase', 'SecondDatabase', 'Yelp'];

        /** `use ` offers every database, at an empty prefix. */
        function mockDatabaseCandidates(): void {
            vi.spyOn(ShellCompletionProvider.prototype, 'getCompletions').mockReturnValue({
                candidates: DATABASES.map((name) => ({
                    label: name,
                    insertText: name,
                    kind: 'database' as const,
                })),
                prefix: '',
                replacementStart: 4,
            });
        }

        beforeEach(async () => {
            pty.open(undefined);
            await new Promise((resolve) => setTimeout(resolve, 10));
            mockEvaluate.mockResolvedValue({ type: 'string', printable: '"x"', durationMs: 1 });
            written = '';
        });

        it('lists the databases at `use ` even while a history suggestion is showing', async () => {
            mockDatabaseCandidates();

            pty.handleInput('use MyDatabase');
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 20));

            pty.handleInput('use ');
            await afterGhostDebounce();
            written = '';

            pty.handleInput('\x09'); // Tab

            for (const name of DATABASES) {
                expect(written).toContain(name);
            }
        });

        it('accepts the history suggestion on Right Arrow', async () => {
            mockDatabaseCandidates();

            pty.handleInput('use MyDatabase');
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 20));

            pty.handleInput('use ');
            await afterGhostDebounce();

            pty.handleInput('\x1b[C'); // Right Arrow
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 20));

            expect(mockEvaluate).toHaveBeenLastCalledWith('use MyDatabase', 80);
        });

        it('still accepts a closing-bracket ghost, which has no completion behind it', async () => {
            vi.spyOn(ShellCompletionProvider.prototype, 'getCompletions').mockReturnValue({
                candidates: [],
                prefix: '',
                replacementStart: 0,
            });
            // Keeps the schema hint out of the way, so the closing-bracket
            // fallback is the ghost under test.
            vi.spyOn(ShellCompletionProvider.prototype, 'detectContext').mockReturnValue({ kind: 'unknown' });

            pty.handleInput('db.c.find({ _id: 1 ');
            await afterGhostDebounce();

            pty.handleInput('\x09'); // Tab
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 20));

            expect(mockEvaluate).toHaveBeenLastCalledWith('db.c.find({ _id: 1 })', 80);
        });

        it('still completes a single candidate whose ghost is showing', async () => {
            pty.handleInput('hel');
            await afterGhostDebounce();

            pty.handleInput('\x09'); // Tab
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 20));

            expect(mockEvaluate).toHaveBeenLastCalledWith('help', 80);
        });

        it('still completes through a non-insertable preview hint', async () => {
            vi.spyOn(ShellCompletionProvider.prototype, 'getCompletions').mockReturnValue({
                candidates: [
                    {
                        label: 'restaurants-original',
                        insertText: "['restaurants-original']",
                        kind: 'collection',
                        replaceCharsBefore: 1,
                    },
                ],
                prefix: 'rest',
                replacementStart: 3,
            });

            pty.handleInput('db.rest');
            await afterGhostDebounce();

            pty.handleInput('\x09'); // Tab
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 20));

            expect(mockEvaluate).toHaveBeenLastCalledWith("db['restaurants-original']", 80);
        });
    });

    describe('display settings — two switches, one per marker', () => {
        /** Dim prefix emitted by ShellGhostText. */
        const GHOST_STYLE = '\x1b[2m';
        const afterGhostDebounce = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 80));

        const AUTOCOMPLETION = 'documentDB.shell.display.autocompletion';
        const INLINE_HINTS = 'documentDB.shell.display.inlineHints';

        beforeEach(async () => {
            settingOverrides['documentDB.shell.display.colorSupport'] = true;
            pty.open(undefined);
            await new Promise((resolve) => setTimeout(resolve, 10));
            mockEvaluate.mockResolvedValue({ type: 'string', printable: '"x"', durationMs: 1 });
            written = '';
        });

        it('autocompletion off: no ghost at `hel`, and Tab does not complete', async () => {
            settingOverrides[AUTOCOMPLETION] = false;

            pty.handleInput('hel');
            await afterGhostDebounce();

            expect(written).not.toContain(GHOST_STYLE);

            pty.handleInput('\x09'); // Tab
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 20));

            expect(mockEvaluate).toHaveBeenLastCalledWith('hel', 80);
        });

        it('autocompletion off: the 🛈 description still appears', async () => {
            settingOverrides[AUTOCOMPLETION] = false;

            pty.handleInput('help');
            await afterGhostDebounce();

            expect(written).toContain(`${GHOST_STYLE}  🛈 Show help`);
        });

        it('inline hints off: no 🛈 description', async () => {
            settingOverrides[INLINE_HINTS] = false;

            pty.handleInput('help');
            await afterGhostDebounce();

            expect(written).not.toContain('🛈');
        });

        it('inline hints off: no collection count at `db.`', async () => {
            settingOverrides[INLINE_HINTS] = false;
            vi.spyOn(ShellCompletionProvider.prototype, 'getCompletions').mockReturnValue({
                candidates: [{ label: 'restaurants', insertText: 'restaurants', kind: 'collection' }],
                prefix: '',
                replacementStart: 3,
            });

            pty.handleInput('db.');
            await afterGhostDebounce();

            expect(written).not.toContain('🛈');
        });

        it('inline hints off: `db.` gives the row back to the history suggestion it displaced', async () => {
            settingOverrides[INLINE_HINTS] = false;
            vi.spyOn(ShellCompletionProvider.prototype, 'getCompletions').mockReturnValue({
                candidates: [{ label: 'restaurants', insertText: 'restaurants', kind: 'collection' }],
                prefix: '',
                replacementStart: 3,
            });

            pty.handleInput('db.restaurants.find()');
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 20));
            written = '';

            pty.handleInput('db.');
            await afterGhostDebounce();

            expect(written).toContain(`${GHOST_STYLE}restaurants.find()`);
        });

        it('inline hints off: `hel` still ghosts and Tab still completes', async () => {
            settingOverrides[INLINE_HINTS] = false;

            pty.handleInput('hel');
            await afterGhostDebounce();

            expect(written).toContain(`${GHOST_STYLE}p`);

            pty.handleInput('\x09'); // Tab
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 20));

            expect(mockEvaluate).toHaveBeenLastCalledWith('help', 80);
        });
    });

    describe('prompt width — display columns, not UTF-16 units', () => {
        it('positions the cursor past a wide-character database name', async () => {
            // '日本語> ' is 5 UTF-16 code units but 8 terminal columns: each CJK
            // ideograph occupies two. Measuring it with String.length makes
            // _promptWidth too small, and every re-render lands two columns short.
            const widePty = new DocumentDBShellPty({
                connectionInfo: {
                    clusterId: 'test-cluster-id',
                    clusterDisplayName: 'TestCluster',
                    databaseName: '日本語',
                },
            });

            let wideWritten = '';
            widePty.onDidWrite((data) => {
                wideWritten += data;
            });

            widePty.open(undefined);
            await new Promise((resolve) => setTimeout(resolve, 10));
            wideWritten = '';

            widePty.handleInput('x'); // any keystroke triggers a full re-render

            expect(wideWritten).toContain('\r\x1b[8C');
            expect(wideWritten).not.toContain('\r\x1b[5C');

            widePty.close();
        });
    });

    describe('setDimensions', () => {
        beforeEach(async () => {
            pty.open(undefined);
            await new Promise((resolve) => setTimeout(resolve, 10));
            written = '';
        });

        it('repaints the input line at the new width', () => {
            pty.handleInput('db.test');
            written = '';

            pty.setDimensions({ columns: 40, rows: 24 });

            // A full re-render: back to the prompt column, then the buffer.
            expect(written).toContain('\r\x1b[8C');
            expect(written).toContain('db.test');
        });

        it('does not touch the terminal while a command is evaluating', async () => {
            let resolveEval!: (value: unknown) => void;
            mockEvaluate.mockReturnValue(
                new Promise((resolve) => {
                    resolveEval = resolve;
                }),
            );

            pty.handleInput('db.test.find()');
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 10));
            written = '';

            pty.setDimensions({ columns: 40, rows: 24 });

            expect(written).not.toContain('db.test.find()');

            resolveEval({ type: 'string', printable: '"x"', durationMs: 1 });
            await new Promise((resolve) => setTimeout(resolve, 10));
        });

        it('forwards the current width to evaluation, so width-aware output fits', async () => {
            mockEvaluate.mockResolvedValue({ type: 'Help', printable: 'help text', durationMs: 0 });

            pty.setDimensions({ columns: 42, rows: 24 });
            pty.handleInput('help');
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 10));

            expect(mockEvaluate).toHaveBeenCalledWith('help', 42);
        });
    });

    describe('action line — Open in Collection View', () => {
        beforeEach(async () => {
            pty.open(undefined);
            await new Promise((resolve) => setTimeout(resolve, 10));
            written = '';
        });

        it('should show action line after Cursor result with namespace', async () => {
            mockEvaluate.mockResolvedValue({
                type: 'Cursor',
                printable: '[{"name":"Alice"}]',
                durationMs: 5,
                source: { namespace: { db: 'mydb', collection: 'users' } },
            });

            pty.handleInput('db.users.find()');
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 10));

            expect(written).toContain('[mydb.users]');
        });

        it('should show action line after Document result with namespace', async () => {
            mockEvaluate.mockResolvedValue({
                type: 'Document',
                printable: '{"name":"Alice"}',
                durationMs: 5,
                source: { namespace: { db: 'mydb', collection: 'users' } },
            });

            pty.handleInput('db.users.findOne()');
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 10));

            expect(written).toContain('[mydb.users]');
        });

        it('should NOT show action line when namespace is missing', async () => {
            mockEvaluate.mockResolvedValue({
                type: 'Cursor',
                printable: '[{"x":1}]',
                durationMs: 5,
            });

            pty.handleInput('db.users.find()');
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 10));

            expect(written).not.toContain('[mydb');
        });

        it('should NOT show action line for non-query result types', async () => {
            mockEvaluate.mockResolvedValue({
                type: 'string',
                printable: '"hello"',
                durationMs: 5,
                source: { namespace: { db: 'mydb', collection: 'users' } },
            });

            pty.handleInput('db.users.count()');
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 10));

            expect(written).not.toContain('[mydb');
        });

        it('should NOT show action line for suppressed output', async () => {
            mockEvaluate.mockResolvedValue({
                type: 'Document',
                printable: 'null',
                durationMs: 5,
                printableIsUndefined: true,
                source: { namespace: { db: 'mydb', collection: 'users' } },
            });

            pty.handleInput('db.users.insertOne({})');
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 10));

            expect(written).not.toContain('[mydb');
        });

        it('should handle collection names with special characters', async () => {
            mockEvaluate.mockResolvedValue({
                type: 'Cursor',
                printable: '[{"x":1}]',
                durationMs: 5,
                source: { namespace: { db: 'mydb', collection: 'stores (10)' } },
            });

            pty.handleInput('db["stores (10)"].find()');
            pty.handleInput('\r');
            await new Promise((resolve) => setTimeout(resolve, 10));

            expect(written).toContain('[mydb.stores (10)]');
        });
    });

    describe('multi-line input', () => {
        beforeEach(async () => {
            pty.open(undefined);
            await new Promise((resolve) => setTimeout(resolve, 10));
            written = '';
        });

        it('should show continuation prompt for incomplete expression', () => {
            pty.handleInput('db.test.find({');
            pty.handleInput('\r');

            // All continuation prompt candidates end with ` > ` (baseline alignment testing)
            expect(written).toContain(' > ');
            expect(mockEvaluate).not.toHaveBeenCalled();
        });

        it('should evaluate complete multi-line expression', async () => {
            mockEvaluate.mockResolvedValue({
                type: 'Cursor',
                printable: '[{"age":25}]',
                durationMs: 5,
            });

            pty.handleInput('db.test.find({');
            pty.handleInput('\r');
            pty.handleInput('  age: 25');
            pty.handleInput('\r');
            pty.handleInput('})');
            pty.handleInput('\r');

            await new Promise((resolve) => setTimeout(resolve, 10));

            expect(mockEvaluate).toHaveBeenCalledWith('db.test.find({\n  age: 25\n})', 80);
        });

        it('should show database prompt after multi-line evaluation completes', async () => {
            mockEvaluate.mockResolvedValue({
                type: null,
                printable: '"done"',
                durationMs: 1,
            });

            pty.handleInput('db.test.find({');
            pty.handleInput('\r');
            pty.handleInput('})');
            pty.handleInput('\r');

            await new Promise((resolve) => setTimeout(resolve, 10));

            // Should show the database prompt after execution
            expect(written).toContain('testdb> ');
        });

        it('should return to normal prompt on Ctrl+C during multi-line mode', () => {
            pty.handleInput('db.test.find({');
            pty.handleInput('\r');

            // All continuation prompt candidates end with ` > ` (baseline alignment testing)
            expect(written).toContain(' > ');

            written = '';
            pty.handleInput('\x03'); // Ctrl+C

            expect(written).toContain('testdb> ');
            expect(mockKillWorker).not.toHaveBeenCalled();
        });

        it('should handle pasted multi-line text with LF newlines', async () => {
            mockEvaluate.mockResolvedValue({
                type: 'Cursor',
                printable: '[{"age":25}]',
                durationMs: 5,
            });

            // Paste a complete multi-line expression with \n
            pty.handleInput('db.test.find({\n  age: 25\n})');
            pty.handleInput('\r');

            await new Promise((resolve) => setTimeout(resolve, 10));

            expect(mockEvaluate).toHaveBeenCalledWith('db.test.find({\n  age: 25\n})', 80);
        });

        it('should process sequential pasted commands via paste queue', async () => {
            mockEvaluate
                .mockResolvedValueOnce({
                    type: null,
                    printable: '"dbs listed"',
                    durationMs: 1,
                })
                .mockResolvedValueOnce({
                    type: null,
                    printable: JSON.stringify('switched to db newdb'),
                    durationMs: 1,
                });

            // Paste two commands separated by \n
            pty.handleInput('show dbs\nuse newdb\n');

            // Wait for both commands to complete
            await new Promise((resolve) => setTimeout(resolve, 50));

            expect(mockEvaluate).toHaveBeenCalledTimes(2);
            expect(mockEvaluate).toHaveBeenNthCalledWith(1, 'show dbs', 80);
            expect(mockEvaluate).toHaveBeenNthCalledWith(2, 'use newdb', 80);
        });

        it('should discard queued pasted commands when Disconnect cancels evaluation', async () => {
            let rejectEvaluation: (error: Error) => void = () => {
                throw new Error('Expected evaluation to be pending');
            };
            mockEvaluate
                .mockImplementationOnce(
                    () =>
                        new Promise((_resolve, reject) => {
                            rejectEvaluation = reject;
                        }),
                )
                .mockResolvedValue({
                    type: null,
                    printable: '"done"',
                    durationMs: 1,
                });

            pty.handleInput('show dbs\nuse newdb\n');
            pty.disconnect();
            rejectEvaluation(new Error('Worker terminated'));
            await new Promise((resolve) => setTimeout(resolve, 10));

            expect(mockEvaluate).toHaveBeenCalledExactlyOnceWith('show dbs', 80);
            expect(written.split('testdb> ')).toHaveLength(2);
        });
    });

    describe('multi-line paste dialog', () => {
        /**
         * Override paste-related settings while preserving other mocked settings.
         * @param behavior - value for documentDB.shell.multiLinePasteBehavior
         * @param vscodePasteWarning - value for terminal.integrated.enableMultiLinePasteWarning (default: 'never')
         */
        function mockPasteBehavior(behavior: string, vscodePasteWarning: string = 'never'): void {
            vi.spyOn(vscode.workspace, 'getConfiguration').mockImplementation((section?: string) => {
                return {
                    get: vi.fn((_key: string, defaultValue?: unknown) => {
                        if (section === 'terminal.integrated' && _key === 'enableMultiLinePasteWarning') {
                            return vscodePasteWarning;
                        }
                        if (section === undefined || section === '') {
                            if (_key === 'documentDB.shell.multiLinePasteBehavior') {
                                return behavior;
                            }
                            if (_key === 'documentDB.shell.display.colorSupport') {
                                return false;
                            }
                        }
                        return defaultValue;
                    }),
                } as unknown as vscode.WorkspaceConfiguration;
            });
        }

        beforeEach(async () => {
            pty.open({ columns: 80, rows: 24 });
            await new Promise((resolve) => setTimeout(resolve, 10));
            written = '';
        });

        it('should show QuickPick when behavior is "ask" and multi-line paste detected', async () => {
            mockPasteBehavior('ask');

            const showQuickPickSpy = vi
                .spyOn(vscode.window, 'showQuickPick')
                .mockResolvedValue({ label: 'Cancel', detail: '', id: 'cancel' } as never);

            pty.handleInput('line1\nline2\n');

            await new Promise((resolve) => setTimeout(resolve, 10));
            expect(showQuickPickSpy).toHaveBeenCalledTimes(1);

            showQuickPickSpy.mockRestore();
        });

        it('should join and execute when "Execute as One" is chosen', async () => {
            mockPasteBehavior('ask');

            mockEvaluate.mockResolvedValue({
                type: null,
                printable: '"result"',
                durationMs: 1,
            });

            const showQuickPickSpy = vi
                .spyOn(vscode.window, 'showQuickPick')
                .mockResolvedValue({ label: 'Execute as One', detail: '', id: 'join' } as never);

            pty.handleInput('db.restaurants\n    .find({})\n    .limit(5);\n');

            await new Promise((resolve) => setTimeout(resolve, 100));

            // Lines starting with . should be joined directly (no space)
            expect(mockEvaluate).toHaveBeenCalledWith('db.restaurants.find({}).limit(5);', 80);

            showQuickPickSpy.mockRestore();
        });

        it('should join continuation lines with space when they do not start with .', async () => {
            mockPasteBehavior('executeAsOne');

            mockEvaluate.mockResolvedValue({
                type: null,
                printable: '"result"',
                durationMs: 1,
            });

            pty.handleInput('var x =\n  42;\n');

            await new Promise((resolve) => setTimeout(resolve, 50));

            expect(mockEvaluate).toHaveBeenCalledWith('var x = 42;', 80);
        });

        it('should run line by line when behavior is "runLineByLine"', async () => {
            // Already the default in tests — just verify
            mockEvaluate
                .mockResolvedValueOnce({ type: null, printable: '"r1"', durationMs: 1 })
                .mockResolvedValueOnce({ type: null, printable: '"r2"', durationMs: 1 });

            pty.handleInput('show dbs\nuse mydb\n');

            await new Promise((resolve) => setTimeout(resolve, 50));

            expect(mockEvaluate).toHaveBeenCalledTimes(2);
        });

        it('should discard input when dialog is cancelled', async () => {
            mockPasteBehavior('ask');

            const showQuickPickSpy = vi.spyOn(vscode.window, 'showQuickPick').mockResolvedValue(undefined);

            pty.handleInput('line1\nline2\n');

            await new Promise((resolve) => setTimeout(resolve, 50));

            expect(mockEvaluate).not.toHaveBeenCalled();

            showQuickPickSpy.mockRestore();
        });

        it('should not show dialog for single-line paste', async () => {
            mockPasteBehavior('ask');

            mockEvaluate.mockResolvedValue({ type: null, printable: '"ok"', durationMs: 1 });

            const showQuickPickSpy = vi.spyOn(vscode.window, 'showQuickPick');

            // Single line with trailing \r — should NOT trigger the dialog
            pty.handleInput('show dbs\r');

            await new Promise((resolve) => setTimeout(resolve, 50));

            expect(showQuickPickSpy).not.toHaveBeenCalled();
            expect(mockEvaluate).toHaveBeenCalledWith('show dbs', 80);

            showQuickPickSpy.mockRestore();
        });

        it('should skip our dialog and run line-by-line when VS Code paste warning is active', async () => {
            // behavior=ask but VS Code's warning is 'auto' (default) → skip our dialog
            mockPasteBehavior('ask', 'auto');

            mockEvaluate
                .mockResolvedValueOnce({ type: null, printable: '"r1"', durationMs: 1 })
                .mockResolvedValueOnce({ type: null, printable: '"r2"', durationMs: 1 });

            const showQuickPickSpy = vi.spyOn(vscode.window, 'showQuickPick');

            pty.handleInput('show dbs\nuse mydb\n');

            await new Promise((resolve) => setTimeout(resolve, 50));

            // Our QuickPick should NOT have been shown
            expect(showQuickPickSpy).not.toHaveBeenCalled();
            // Lines should have been run independently
            expect(mockEvaluate).toHaveBeenCalledTimes(2);

            showQuickPickSpy.mockRestore();
        });

        it('should show our dialog when VS Code paste warning is disabled', async () => {
            // behavior=ask and VS Code's warning is 'never' → show our dialog
            mockPasteBehavior('ask', 'never');

            const showQuickPickSpy = vi
                .spyOn(vscode.window, 'showQuickPick')
                .mockResolvedValue({ label: 'Cancel', detail: '', id: 'cancel' } as never);

            pty.handleInput('line1\nline2\n');

            await new Promise((resolve) => setTimeout(resolve, 10));
            expect(showQuickPickSpy).toHaveBeenCalledTimes(1);

            showQuickPickSpy.mockRestore();
        });

        it('should show our dialog even when VS Code paste warning is active if alwaysAsk', async () => {
            // behavior=alwaysAsk and VS Code's warning is 'auto' → still show our dialog
            mockPasteBehavior('alwaysAsk', 'auto');

            const showQuickPickSpy = vi
                .spyOn(vscode.window, 'showQuickPick')
                .mockResolvedValue({ label: 'Cancel', detail: '', id: 'cancel' } as never);

            pty.handleInput('line1\nline2\n');

            await new Promise((resolve) => setTimeout(resolve, 10));
            expect(showQuickPickSpy).toHaveBeenCalledTimes(1);

            showQuickPickSpy.mockRestore();
        });
    });
});

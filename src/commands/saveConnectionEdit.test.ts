/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { UserCancelledError, type AzureWizard, type IActionContext } from '@microsoft/vscode-azext-utils';
import type * as mongoModule from 'mongodb';
import { MongoClient, MongoServerError, type MongoClientOptions } from 'mongodb';
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import { AuthMethodId } from '../documentdb/auth/AuthMethod';
import { ClustersClient } from '../documentdb/ClustersClient';
import {
    getBindingLifetimeSignal,
    getRetiredBindingReason,
    isRetiredConnectionBinding,
} from '../documentdb/connectionBindingRetirement';
import { registerConnectionSurface } from '../documentdb/connectionSurfaces';
import { canSaveEdit, teardownConnection } from '../documentdb/connectionTeardown';
import { CredentialCache } from '../documentdb/CredentialCache';
import { API } from '../DocumentDBExperiences';
import { ext } from '../extensionVariables';
import type * as storageModule from '../services/connectionStorageService';
import {
    ConnectionStorageService,
    ConnectionType,
    ItemType,
    type ConnectionItem,
} from '../services/connectionStorageService';
import { type DocumentDBClusterItem } from '../tree/connections-view/DocumentDBClusterItem';
import { showConfirmationAsInSettings } from '../utils/dialogs/showConfirmation';
import { refreshView } from './refreshView/refreshView';
import { saveConnectionEdit } from './saveConnectionEdit';
import { ExecuteStep as UpdateStringExecuteStep } from './updateConnectionString/ExecuteStep';
import { updateConnectionString } from './updateConnectionString/updateConnectionString';
import { type UpdateCSWizardContext } from './updateConnectionString/UpdateCSWizardContext';
import { ExecuteStep as UpdateCredentialsExecuteStep } from './updateCredentials/ExecuteStep';
import { updateCredentials } from './updateCredentials/updateCredentials';
import { type UpdateCredentialsWizardContext } from './updateCredentials/UpdateCredentialsWizardContext';

type EditContext = UpdateCredentialsWizardContext | UpdateCSWizardContext;
const capturedContexts: EditContext[] = [];
const driverConnect = vi.fn();
const driverClose = vi.fn();
const showWarningMessage: (
    message: string,
    options: vscode.MessageOptions,
    ...items: string[]
) => Thenable<string | undefined> = vscode.window.showWarningMessage;
const showWarning = vi.mocked(showWarningMessage);
const { wizardPrompt, getPlaygroundEvaluators, getRegisteredShellTerminals } = vi.hoisted(() => ({
    wizardPrompt: vi.fn<(context: EditContext) => Promise<void>>(),
    getPlaygroundEvaluators: vi.fn(),
    getRegisteredShellTerminals: vi.fn(),
}));
const registrations: vscode.Disposable[] = [];

vi.mock('@microsoft/vscode-azext-utils', async (importOriginal) => ({
    ...(await importOriginal<{ AzureWizard: typeof AzureWizard; UserCancelledError: typeof UserCancelledError }>()),
    // Match the client-suite fixture: the shared VS Code stub has no CancellationError.
    parseError: (error: unknown): { message: string; errorType: string } => ({
        message: error instanceof Error ? error.message : String(error),
        errorType:
            typeof error === 'object' &&
            error !== null &&
            'code' in error &&
            (typeof error.code === 'string' || typeof error.code === 'number')
                ? String(error.code)
                : error instanceof Error
                  ? error.constructor.name
                  : typeof error,
    }),
    AzureWizard: class {
        constructor(private readonly context: EditContext) {
            capturedContexts.push(context);
        }
        public async prompt(): Promise<void> {
            if ('originalConnectionString' in this.context) {
                this.context.newConnectionString = 'mongodb://new.example.com/';
            } else {
                this.context.selectedAuthenticationMethod = AuthMethodId.NativeAuth;
                this.context.nativeAuthConfig = { connectionUser: 'new-user', connectionPassword: 'new-password' };
            }
            await wizardPrompt(this.context);
        }
        public async execute(): Promise<void> {
            if ('originalConnectionString' in this.context) {
                await new UpdateStringExecuteStep().execute(this.context);
            } else {
                await new UpdateCredentialsExecuteStep().execute(this.context);
            }
        }
    },
    callWithTelemetryAndErrorHandling: async (
        _name: string,
        callback: (context: IActionContext) => Promise<unknown>,
    ): Promise<unknown> => {
        const context = makeContext();
        try {
            return await callback(context);
        } catch (error) {
            if (context.errorHandling.rethrow && !(error instanceof UserCancelledError)) {
                throw error;
            }
            return undefined;
        }
    },
}));
vi.mock('mongodb', async (importOriginal) => ({
    ...(await importOriginal<typeof mongoModule>()),
    MongoClient: vi.fn(),
}));
vi.mock('../documentdb/LlmEnhancedFeatureApis', () => ({ llmEnhancedFeatureApis: vi.fn() }));
vi.mock('../documentdb/client/QueryInsightsApis', () => ({ QueryInsightsApis: vi.fn() }));
vi.mock('../documentdb/utils/getClusterMetadata', () => ({
    getClusterMetadata: vi.fn().mockResolvedValue({}),
    getDomainMetadata: vi.fn().mockReturnValue({}),
}));
vi.mock('../documentdb/srv/prepareDriverConnectionString', () => ({
    prepareDriverConnectionString: async (input: {
        connectionString: string;
        options: MongoClientOptions;
    }): Promise<{ connectionString: string; options: MongoClientOptions }> => ({
        connectionString: input.connectionString,
        options: input.options,
    }),
}));
vi.mock('../services/connectionStorageService', async (importOriginal) => ({
    ...(await importOriginal<typeof storageModule>()),
    ConnectionStorageService: { get: vi.fn(), save: vi.fn() },
}));
vi.mock('../services/SettingsService', () => ({
    SettingsService: { getSetting: (): undefined => undefined },
}));
vi.mock('../services/taskService/taskService', () => ({
    TaskService: { getConflictingTasks: (): readonly unknown[] => [] },
}));
vi.mock('./playground/executePlaygroundCode', () => ({
    getPlaygroundEvaluators,
    stopPlaygroundEvaluator: vi.fn(),
}));
vi.mock('../documentdb/shell/ShellTerminalLinkProvider', () => ({
    getRegisteredShellTerminals,
}));
vi.mock('./refreshView/refreshView', () => ({ refreshView: vi.fn() }));
vi.mock('../utils/dialogs/showConfirmation', () => ({ showConfirmationAsInSettings: vi.fn() }));
vi.mock('../extensionVariables', () => ({
    ext: {
        connectionsBranchDataProvider: {
            hasNodeErrorState: vi.fn(),
            resetNodeErrorState: vi.fn(),
            refresh: vi.fn(),
        },
        outputChannel: { debug: vi.fn(), info: vi.fn(), trace: vi.fn(), warn: vi.fn(), error: vi.fn() },
    },
}));

function makeContext(): IActionContext {
    return {
        telemetry: { properties: {}, measurements: {} },
        errorHandling: {},
        valuesToMask: [],
    } as unknown as IActionContext;
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
    let resolve!: () => void;
    const promise = new Promise<void>((finish) => {
        resolve = finish;
    });
    return { promise, resolve };
}

describe('disconnected connection edits', () => {
    let clusterId: string;
    let number = 0;
    let node: DocumentDBClusterItem;
    let stored: ConnectionItem;

    function cacheStoredCredentials(): void {
        const method =
            stored.properties.selectedAuthMethod === AuthMethodId.NativeAuth
                ? AuthMethodId.NativeAuth
                : AuthMethodId.NoAuth;
        CredentialCache.setAuthCredentials(
            clusterId,
            method,
            stored.secrets.connectionString,
            stored.secrets.nativeAuthConfig,
        );
    }

    beforeEach((): void => {
        vi.clearAllMocks();
        clusterId = `disconnected-edit-${number++}`;
        node = {
            id: `folder/${clusterId}`,
            storageId: clusterId,
            cluster: { clusterId, storageZone: ConnectionType.Clusters, treeId: `folder/${clusterId}` },
        } as unknown as DocumentDBClusterItem;
        stored = {
            id: clusterId,
            name: 'Saved connection',
            properties: {
                type: ItemType.Connection,
                api: API.DocumentDB,
                selectedAuthMethod: AuthMethodId.NoAuth,
                availableAuthMethods: [AuthMethodId.NativeAuth, AuthMethodId.NoAuth],
            },
            secrets: { connectionString: 'mongodb://old.example.com/' },
        };
        capturedContexts.length = 0;
        vi.mocked(ext.connectionsBranchDataProvider.hasNodeErrorState).mockReturnValue(false);
        vi.mocked(refreshView).mockReset().mockResolvedValue(undefined);
        wizardPrompt.mockReset().mockResolvedValue(undefined);
        getPlaygroundEvaluators.mockReturnValue(new Map());
        getRegisteredShellTerminals.mockReturnValue([]);
        cacheStoredCredentials();
        vi.mocked(ConnectionStorageService.get).mockImplementation(async () => structuredClone(stored));
        vi.mocked(ConnectionStorageService.save)
            .mockReset()
            .mockImplementation(async (_zone, item): Promise<void> => {
                stored = structuredClone(item);
            });
        driverConnect.mockReset().mockResolvedValue(undefined);
        driverClose.mockResolvedValue(undefined);
        vi.mocked(MongoClient).mockImplementation(function () {
            return Object.assign(new EventEmitter(), {
                connect: driverConnect,
                close: driverClose,
            }) as unknown as MongoClient;
        });
        showWarning.mockImplementation(
            async (_message, _options, ...items) => items.find((item) => item === 'Keep open') ?? items[0],
        );
        vi.spyOn(vscode.l10n, 't').mockImplementation((message) =>
            typeof message === 'string' ? message : message.message,
        );
    });

    afterEach(async (): Promise<void> => {
        for (const registration of registrations.splice(0)) {
            registration.dispose();
        }
        await ClustersClient.deleteClient(clusterId);
        CredentialCache.deleteCredentials(clusterId);
        ClustersClient.clearLastVerifiedIdentity(clusterId);
        ClustersClient.unlatch(clusterId);
    });

    it('retires an evicted binding before a password-only edit reaches storage', async (): Promise<void> => {
        stored.properties.selectedAuthMethod = AuthMethodId.NativeAuth;
        stored.secrets.nativeAuthConfig = {
            connectionUser: 'old-user',
            connectionPassword: 'old-password',
        };
        cacheStoredCredentials();
        const original = await ClustersClient.getClient(clusterId);

        expect(ClustersClient.reportFailure(original.binding, new MongoServerError({ code: 18 }))).toBe(
            'credentialsRejected',
        );
        expect(ClustersClient.exists(clusterId)).toBe(false);
        expect(isRetiredConnectionBinding(original.binding)).toBe(false);

        const changed = await saveConnectionEdit(node, async (): Promise<boolean> => {
            expect(isRetiredConnectionBinding(original.binding)).toBe(true);
            stored.secrets.nativeAuthConfig = {
                connectionUser: 'old-user',
                connectionPassword: 'new-password',
            };
            await ConnectionStorageService.save(ConnectionType.Clusters, structuredClone(stored), true);
            return true;
        });

        expect(changed).toBe(true);
        expect(getRetiredBindingReason(original.binding)).toBe('credentialsChanged');
    });

    it('preserves an explicit Disconnect retirement when the edit boundary is reached', async (): Promise<void> => {
        const original = await ClustersClient.getClient(clusterId);
        await teardownConnection(clusterId, 'userDisconnected', vi.fn());

        await saveConnectionEdit(node, async (): Promise<boolean> => false);

        expect(getRetiredBindingReason(original.binding)).toBe('userDisconnected');
    });

    it.each([
        ['credentials', updateCredentials],
        ['connection string', updateConnectionString],
    ] as const)(
        'excludes real client startup between both %s writes, including a metadata failure',
        async (_commandName, update): Promise<void> => {
            const original = await ClustersClient.getClient(clusterId);
            expect(original.binding.clusterId).toBe(clusterId);
            expect(driverConnect).toHaveBeenCalledOnce();
            const secretWritten = deferred();
            const finishMetadata = deferred();
            vi.mocked(ConnectionStorageService.save).mockImplementationOnce(async (_zone, item): Promise<void> => {
                stored.secrets = structuredClone(item.secrets);
                secretWritten.resolve();
                await finishMetadata.promise;
                throw new Error('Metadata write failed');
            });

            const updating = update(makeContext(), node);
            await secretWritten.promise;
            expect(driverClose).toHaveBeenCalledOnce();
            expect(ClustersClient.getLatchReason(clusterId)).toBe('credentialsUpdating');
            expect(ClustersClient.exists(clusterId)).toBe(false);
            await expect(ClustersClient.getClient(clusterId)).rejects.toMatchObject({ reason: 'credentialsUpdating' });
            await expect(ClustersClient.connectInteractive(clusterId)).rejects.toMatchObject({
                reason: 'credentialsUpdating',
            });
            expect(driverConnect).toHaveBeenCalledOnce();
            finishMetadata.resolve();
            await updating;

            expect(ConnectionStorageService.save).toHaveBeenCalledOnce();
            const edited = capturedContexts[0];
            if ('originalConnectionString' in edited) {
                expect(edited.connectionStringSaved).toBe(false);
            } else {
                expect(edited.credentialsSaved).not.toBe(true);
            }
            expect(showConfirmationAsInSettings).not.toHaveBeenCalled();
            expect(vscode.window.showWarningMessage).toHaveBeenCalledWith(
                'The connection update may be incomplete. Check the saved settings before reconnecting.',
            );
            expect(ClustersClient.getLatchReason(clusterId)).toBe('userDisconnected');
            await expect(ClustersClient.getClient(clusterId)).rejects.toMatchObject({ reason: 'userDisconnected' });
            expect(driverConnect).toHaveBeenCalledOnce();
        },
    );

    it.each([
        ['credentials', updateCredentials],
        ['connection string', updateConnectionString],
    ] as const)(
        'allows a fresh client using the fully saved %s after explicit reconnect',
        async (_name, update): Promise<void> => {
            const original = await ClustersClient.getClient(clusterId);
            vi.mocked(ConnectionStorageService.save).mockImplementationOnce(async (_zone, item): Promise<void> => {
                stored = structuredClone(item);
            });

            await update(makeContext(), node);

            expect(ConnectionStorageService.save).toHaveBeenCalledOnce();
            expect(showConfirmationAsInSettings).toHaveBeenCalledOnce();
            expect(ClustersClient.getLatchReason(clusterId)).toBe('userDisconnected');
            expect(driverConnect).toHaveBeenCalledOnce();
            cacheStoredCredentials();
            ClustersClient.unlatch(clusterId);
            const current = await ClustersClient.getClient(clusterId);
            expect(current).not.toBe(original);
            expect(current.generation).toBeGreaterThan(original.generation);
            expect(driverConnect).toHaveBeenCalledTimes(2);
            expect(driverClose).toHaveBeenCalledOnce();
        },
    );

    it('does not start saving after its wizard epoch was superseded', async (): Promise<void> => {
        const save = vi.fn<() => Promise<boolean>>();
        const epoch = ClustersClient.getEpoch(clusterId);
        ClustersClient.invalidate(clusterId);

        await expect(
            saveConnectionEdit(node, save, { canStart: (): boolean => canSaveEdit(clusterId, epoch) }),
        ).rejects.toBeInstanceOf(UserCancelledError);

        expect(ConnectionStorageService.get).not.toHaveBeenCalled();
        expect(save).not.toHaveBeenCalled();
        expect(ClustersClient.getLatchReason(clusterId)).toBeUndefined();
    });

    it('does not save or restore a hold superseded during the storage read', async (): Promise<void> => {
        const readStarted = deferred();
        const finishRead = deferred();
        ClustersClient.latch(clusterId, 'userDisconnected');
        vi.mocked(ConnectionStorageService.get).mockImplementationOnce(async () => {
            readStarted.resolve();
            await finishRead.promise;
            return structuredClone(stored);
        });
        const save = vi.fn<() => Promise<boolean>>();
        const saving = saveConnectionEdit(node, save);
        await readStarted.promise;
        ClustersClient.latch(clusterId, 'connectionRemoved');
        finishRead.resolve();

        await expect(saving).rejects.toBeInstanceOf(UserCancelledError);

        expect(save).not.toHaveBeenCalled();
        expect(ClustersClient.getLatchReason(clusterId)).toBe('connectionRemoved');
    });

    it('reconnects after Yes with a fresh session while the kept old tab remains read-only', async (): Promise<void> => {
        const original = await ClustersClient.getClient(clusterId);
        const lifetime = getBindingLifetimeSignal(original.binding);
        const draft = {
            clusterId,
            kind: 'documentView' as const,
            isDirty: (): boolean => true,
            disable: vi.fn(),
            dispose: vi.fn(),
        };
        registrations.push(registerConnectionSurface(draft));
        vi.mocked(ext.connectionsBranchDataProvider.hasNodeErrorState).mockReturnValue(true);
        wizardPrompt.mockImplementationOnce(async (context): Promise<void> => {
            if ('isErrorState' in context) {
                context.reconnectAfterError = true;
            }
        });
        let connected: ClustersClient | undefined;
        vi.mocked(refreshView).mockImplementationOnce(async (): Promise<void> => {
            connected = await ClustersClient.getClient(clusterId);
        });
        const unlatch = vi.spyOn(ClustersClient, 'unlatch');
        try {
            await updateCredentials(makeContext(), node);

            expect(ConnectionStorageService.save).toHaveBeenCalledOnce();
            expect(unlatch).toHaveBeenCalledExactlyOnceWith(clusterId);
            expect(unlatch).toHaveBeenCalledBefore(vi.mocked(ext.connectionsBranchDataProvider.resetNodeErrorState));
            expect(ext.connectionsBranchDataProvider.resetNodeErrorState).toHaveBeenCalledBefore(
                vi.mocked(refreshView),
            );
            expect(connected).toBeDefined();
            expect(connected).not.toBe(original);
            expect(connected?.generation).toBeGreaterThan(original.generation);
            expect(driverConnect).toHaveBeenCalledTimes(2);
            expect(draft.disable).toHaveBeenCalledExactlyOnceWith('userDisconnected');
            expect(draft.dispose).not.toHaveBeenCalled();
            expect(draft.isDirty()).toBe(true);
            expect(lifetime.aborted).toBe(true);
            await expect(ClustersClient.resolveBoundClient(original.binding)).rejects.toMatchObject({
                reason: 'userDisconnected',
            });
            if (!connected) {
                throw new Error('Expected refresh to open a fresh connection.');
            }
            await expect(ClustersClient.resolveBoundClient(connected.binding)).resolves.toBe(connected);
            expect(driverConnect).toHaveBeenCalledTimes(2);
        } finally {
            unlatch.mockRestore();
        }
    });

    it.each(['No', 'failed save', 'connectionRemoved'] as const)(
        'does not unlatch or start another session after %s',
        async (outcome): Promise<void> => {
            await ClustersClient.getClient(clusterId);
            vi.mocked(ext.connectionsBranchDataProvider.hasNodeErrorState).mockReturnValue(true);
            wizardPrompt.mockImplementationOnce(async (context): Promise<void> => {
                if ('isErrorState' in context) {
                    context.reconnectAfterError = outcome !== 'No';
                }
            });
            if (outcome === 'failed save') {
                vi.mocked(ConnectionStorageService.save).mockRejectedValueOnce(new Error('Save failed'));
            } else if (outcome === 'connectionRemoved') {
                vi.mocked(ConnectionStorageService.save).mockImplementationOnce(async (_zone, item): Promise<void> => {
                    stored = structuredClone(item);
                    ClustersClient.latch(clusterId, 'connectionRemoved');
                });
            }
            const unlatch = vi.spyOn(ClustersClient, 'unlatch');
            try {
                await updateCredentials(makeContext(), node);

                expect(ConnectionStorageService.save).toHaveBeenCalledOnce();
                expect(unlatch).not.toHaveBeenCalled();
                const reason = outcome === 'connectionRemoved' ? 'connectionRemoved' : 'userDisconnected';
                expect(ClustersClient.getLatchReason(clusterId)).toBe(reason);
                await expect(ClustersClient.getClient(clusterId)).rejects.toMatchObject({ reason });
                expect(driverConnect).toHaveBeenCalledOnce();
                if (outcome !== 'connectionRemoved') {
                    expect(ext.connectionsBranchDataProvider.resetNodeErrorState).not.toHaveBeenCalled();
                }
            } finally {
                unlatch.mockRestore();
            }
        },
    );

    describe.each([
        ['credentials', updateCredentials],
        ['connection string', updateConnectionString],
    ] as const)('%s idle-wizard exclusion', (_name, update): void => {
        it.each(['client', 'pending startup', 'surface', 'shell', 'evaluator'] as const)(
            'does not save when a %s appears during the wizard without changing the epoch',
            async (work): Promise<void> => {
                const epoch = ClustersClient.getEpoch(clusterId);
                const original = structuredClone(stored);
                const started = deferred();
                const finishStartup = deferred();
                let startup: Promise<ClustersClient> | undefined;
                const disconnect = vi.fn();
                const surface = {
                    clusterId,
                    kind: 'documentView' as const,
                    disable: vi.fn(),
                    dispose: vi.fn(),
                };
                wizardPrompt.mockImplementationOnce(async (): Promise<void> => {
                    if (work === 'client') {
                        await ClustersClient.getClient(clusterId);
                    } else if (work === 'pending startup') {
                        driverConnect.mockImplementationOnce(async (): Promise<void> => {
                            started.resolve();
                            await finishStartup.promise;
                        });
                        startup = ClustersClient.getClient(clusterId);
                        await started.promise;
                    } else if (work === 'surface') {
                        registrations.push(registerConnectionSurface(surface));
                    } else if (work === 'shell') {
                        getRegisteredShellTerminals.mockReturnValue([{ info: { clusterId }, disconnect }]);
                    } else {
                        getPlaygroundEvaluators.mockReturnValue(new Map([[clusterId, {}]]));
                    }
                });

                await update(makeContext(), node);

                expect(ConnectionStorageService.save).not.toHaveBeenCalled();
                expect(stored).toEqual(original);
                expect(ClustersClient.getEpoch(clusterId)).toBe(epoch);
                expect(ClustersClient.getLatchReason(clusterId)).toBeUndefined();
                expect(showConfirmationAsInSettings).not.toHaveBeenCalled();
                expect(vscode.window.showErrorMessage).toHaveBeenCalledExactlyOnceWith(
                    'This connection changed. Refresh the tree and try again.',
                );
                expect(driverConnect).toHaveBeenCalledTimes(work === 'client' || work === 'pending startup' ? 1 : 0);
                expect(driverClose).not.toHaveBeenCalled();
                expect(disconnect).not.toHaveBeenCalled();
                expect(surface.disable).not.toHaveBeenCalled();
                expect(surface.dispose).not.toHaveBeenCalled();
                finishStartup.resolve();
                if (startup) {
                    await startup;
                    expect(ClustersClient.exists(clusterId)).toBe(true);
                }
            },
        );

        it('saves a user-disconnected connection with a still-registered old shell', async (): Promise<void> => {
            ClustersClient.latch(clusterId, 'userDisconnected');
            const disconnect = vi.fn();
            getRegisteredShellTerminals.mockReturnValue([{ info: { clusterId }, disconnect }]);

            await update(makeContext(), node);

            expect(ConnectionStorageService.save).toHaveBeenCalledOnce();
            expect(showConfirmationAsInSettings).toHaveBeenCalledOnce();
            expect(ClustersClient.getLatchReason(clusterId)).toBe('userDisconnected');
            expect(disconnect).not.toHaveBeenCalled();
            expect(driverConnect).not.toHaveBeenCalled();
            expect(driverClose).not.toHaveBeenCalled();
            expect(vscode.window.showErrorMessage).not.toHaveBeenCalled();
        });

        it('allows saving when a startup attempted during the wizard has failed and disappeared', async (): Promise<void> => {
            const epoch = ClustersClient.getEpoch(clusterId);
            wizardPrompt.mockImplementationOnce(async (): Promise<void> => {
                driverConnect.mockRejectedValueOnce(new Error('Startup failed'));
                await expect(ClustersClient.getClient(clusterId)).rejects.toThrow('Startup failed');
                expect(ClustersClient.hasPendingStartup(clusterId)).toBe(false);
                expect(ClustersClient.exists(clusterId)).toBe(false);
                expect(ClustersClient.getEpoch(clusterId)).toBe(epoch);
            });

            await update(makeContext(), node);

            expect(ConnectionStorageService.save).toHaveBeenCalledOnce();
            expect(showConfirmationAsInSettings).toHaveBeenCalledOnce();
            expect(ClustersClient.getLatchReason(clusterId)).toBeUndefined();
            expect(vscode.window.showErrorMessage).not.toHaveBeenCalled();
        });
    });
});

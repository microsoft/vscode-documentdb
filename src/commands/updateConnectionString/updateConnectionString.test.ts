/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    UserCancelledError,
    type AzureWizard,
    type IActionContext,
    type callWithTelemetryAndErrorHandling,
} from '@microsoft/vscode-azext-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import { API, DocumentDBExperience } from '../../DocumentDBExperiences';
import { ClustersClient } from '../../documentdb/ClustersClient';
import { CredentialCache } from '../../documentdb/CredentialCache';
import { AuthMethodId } from '../../documentdb/auth/AuthMethod';
import { EntraDestinationRejectedError } from '../../documentdb/auth/oidcAllowedHosts';
import { registerConnectionSurface } from '../../documentdb/connectionSurfaces';
import { type AuthenticateWizardContext } from '../../documentdb/wizards/authenticate/AuthenticateWizardContext';
import { ChooseAuthMethodStep } from '../../documentdb/wizards/authenticate/ChooseAuthMethodStep';
import { ext } from '../../extensionVariables';
import type * as storageModule from '../../services/connectionStorageService';
import {
    ConnectionStorageService,
    ConnectionType,
    ItemType,
    type ConnectionItem,
} from '../../services/connectionStorageService';
import { type TreeElement } from '../../tree/TreeElement';
import { ConnectionsBranchDataProvider } from '../../tree/connections-view/ConnectionsBranchDataProvider';
import { DocumentDBClusterItem } from '../../tree/connections-view/DocumentDBClusterItem';
import { type ConnectionClusterModel } from '../../tree/connections-view/models/ConnectionClusterModel';
import { type TreeCluster } from '../../tree/models/BaseClusterModel';
import { ConnectionStringStep } from './ConnectionStringStep';
import { ExecuteStep } from './ExecuteStep';
import { type UpdateCSWizardContext } from './UpdateCSWizardContext';
import { updateConnectionString } from './updateConnectionString';

const {
    capturedContexts,
    showInputBox,
    showQuickPick,
    getConflictingTasks,
    getPlaygroundEvaluators,
    getRegisteredShellTerminals,
    stopPlaygroundEvaluator,
} = vi.hoisted(() => ({
    capturedContexts: [] as UpdateCSWizardContext[],
    showInputBox: vi.fn(),
    showQuickPick: vi.fn(),
    getConflictingTasks: vi.fn(),
    getPlaygroundEvaluators: vi.fn(),
    getRegisteredShellTerminals: vi.fn(),
    stopPlaygroundEvaluator: vi.fn(),
}));

vi.mock('@microsoft/vscode-azext-utils', async (importOriginal) => ({
    ...(await importOriginal<{
        AzureWizard: typeof AzureWizard;
        callWithTelemetryAndErrorHandling: typeof callWithTelemetryAndErrorHandling;
    }>()),
    AzureWizard: class {
        constructor(private readonly context: UpdateCSWizardContext | AuthenticateWizardContext) {
            if ('storageId' in context) {
                capturedContexts.push(context);
            }
        }
        public async prompt(): Promise<void> {
            if ('storageId' in this.context) {
                await new ConnectionStringStep().prompt(this.context);
            } else {
                await new ChooseAuthMethodStep().prompt(this.context);
            }
        }
        public async execute(): Promise<void> {
            if ('storageId' in this.context) {
                const step = new ExecuteStep();
                if (step.shouldExecute(this.context)) {
                    await step.execute(this.context);
                }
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
vi.mock('../../services/connectionStorageService', async (importOriginal) => ({
    ...(await importOriginal<typeof storageModule>()),
    ConnectionStorageService: { get: vi.fn(), save: vi.fn() },
}));
vi.mock('../../documentdb/ClustersClient', () => ({
    addEstablishedConnectionContext: vi.fn(),
    ClustersClient: {
        connectInteractive: vi.fn(),
        deleteClient: vi.fn(),
        exists: vi.fn(),
        hasPendingStartup: vi.fn(),
        getEpoch: vi.fn(() => 0),
        getLatchReason: vi.fn(),
        getExistingClient: vi.fn(),
        latch: vi.fn(),
        unlatch: vi.fn(),
        retireBoundViews: vi.fn(),
        clearLastVerifiedIdentity: vi.fn(),
        discardEntraPinForDifferentTenant: vi.fn(),
    },
}));
vi.mock('../../services/connectionReachabilityService', () => ({
    ConnectionReachabilityService: { ensureReachable: vi.fn() },
}));
vi.mock('../../services/SettingsService', () => ({
    SettingsService: { getSetting: vi.fn(() => false) },
}));
vi.mock('../../utils/dialogs/showConfirmation', () => ({ showConfirmationAsInSettings: vi.fn() }));
vi.mock('../../services/taskService/taskService', () => ({ TaskService: { getConflictingTasks } }));
vi.mock('../playground/executePlaygroundCode', () => ({ getPlaygroundEvaluators, stopPlaygroundEvaluator }));
vi.mock('../../documentdb/shell/ShellTerminalLinkProvider', () => ({ getRegisteredShellTerminals }));
vi.mock('../../extensionVariables', () => ({
    ext: {
        outputChannel: { appendLine: vi.fn(), append: vi.fn(), debug: vi.fn(), info: vi.fn(), error: vi.fn() },
        state: { wrapItemInStateHandling: (item: TreeElement): TreeElement => item },
    },
}));
vi.mock('../../tree/connections-view/LocalEmulators/LocalEmulatorsItem', () => ({ LocalEmulatorsItem: class {} }));
vi.mock('../../tree/connections-view/LocalQuickStart/LocalQuickStartItem', () => ({ LocalQuickStartItem: class {} }));

const originalUri = 'mongodb://old.example.com/';
const approvedUri = 'mongodb://new.mongocluster.cosmos.azure.com/';
const deleteCredentials = vi.spyOn(CredentialCache, 'deleteCredentials');
const showWarningMessage: (
    message: string,
    options: vscode.MessageOptions,
    ...items: string[]
) => Thenable<string | undefined> = vscode.window.showWarningMessage;
const showWarning = vi.mocked(showWarningMessage);
const registrations: vscode.Disposable[] = [];

function makeContext(): IActionContext {
    return {
        telemetry: { properties: {}, measurements: {} },
        errorHandling: {},
        valuesToMask: [],
        ui: { showInputBox, showQuickPick },
    } as unknown as IActionContext;
}

function makeConnection(): ConnectionItem {
    return {
        id: 'stable-id',
        name: 'Saved connection',
        properties: {
            type: ItemType.Connection,
            api: API.DocumentDB,
            availableAuthMethods: [AuthMethodId.MicrosoftEntraID, AuthMethodId.ManagedIdentity],
            selectedAuthMethod: AuthMethodId.ManagedIdentity,
        },
        secrets: { connectionString: originalUri, managedIdentityAuthConfig: {} },
    };
}

function makeItem(): DocumentDBClusterItem {
    return new DocumentDBClusterItem({
        treeId: 'connectionsView/folder/stable-id',
        clusterId: 'stable-id',
        storageId: 'stable-id',
        storageZone: ConnectionType.Clusters,
        name: 'Saved connection',
        dbExperience: DocumentDBExperience,
    } as TreeCluster<ConnectionClusterModel>);
}

describe('updateConnectionString rejected-destination recovery', () => {
    let provider: ConnectionsBranchDataProvider;
    let storedConnection: ConnectionItem;
    let item: DocumentDBClusterItem;
    let epoch: number;
    let latch: ReturnType<typeof ClustersClient.getLatchReason>;

    beforeEach((): void => {
        CredentialCache.deleteCredentials('stable-id');
        vi.resetAllMocks();
        epoch = 0;
        latch = undefined;
        vi.mocked(ClustersClient.getEpoch).mockImplementation(() => epoch);
        vi.mocked(ClustersClient.getLatchReason).mockImplementation(() => latch);
        vi.mocked(ClustersClient.latch).mockImplementation((_id, reason): void => {
            latch = reason;
            epoch++;
        });
        vi.mocked(ClustersClient.unlatch).mockImplementation((): void => {
            latch = undefined;
            epoch++;
        });
        vi.mocked(ClustersClient.exists).mockReturnValue(false);
        vi.mocked(ClustersClient.hasPendingStartup).mockReturnValue(false);
        getConflictingTasks.mockReturnValue([]);
        getPlaygroundEvaluators.mockReturnValue(new Map());
        getRegisteredShellTerminals.mockReturnValue([]);
        showWarning.mockImplementation(
            async (_message, _options, ...items) => items.find((item) => item === 'Keep open') ?? items[0],
        );
        vi.spyOn(vscode.l10n, 't').mockImplementation((message) =>
            typeof message === 'string' ? message : message.message,
        );
        capturedContexts.length = 0;
        provider = new ConnectionsBranchDataProvider();
        ext.connectionsBranchDataProvider = provider;
        storedConnection = makeConnection();
        item = makeItem();
        vi.mocked(vscode.workspace.getConfiguration).mockReturnValue({
            inspect: vi.fn(),
        } as unknown as vscode.WorkspaceConfiguration);
        vi.mocked(ConnectionStorageService.get).mockImplementation(async () => structuredClone(storedConnection));
        vi.mocked(ConnectionStorageService.save).mockImplementation(async (_zone, connection): Promise<void> => {
            storedConnection = structuredClone(connection);
        });
        showInputBox.mockResolvedValue(approvedUri);
        showQuickPick.mockImplementation(async (items: Array<{ authMethod?: AuthMethodId }>) =>
            items.find((entry) => entry.authMethod === AuthMethodId.NoAuth),
        );
        CredentialCache.setAuthCredentials('stable-id', AuthMethodId.ManagedIdentity, originalUri);
        vi.mocked(ClustersClient.connectInteractive).mockRejectedValue(
            new EntraDestinationRejectedError({ firstHost: 'old.example.com', hostCount: 1 }),
        );
    });

    afterEach((): void => {
        for (const registration of registrations.splice(0)) {
            registration.dispose();
        }
    });

    it.each([
        [approvedUri, AuthMethodId.ManagedIdentity],
        ['mongodb://new.example.com/', AuthMethodId.NoAuth],
    ] as const)(
        'evicts rejected caches and failed children so retry uses edited %s and %s',
        async (newUri, expectedMethod): Promise<void> => {
            const failedChildren = await provider.getChildren(item);
            expect(provider.hasNodeErrorState(item.id)).toBe(true);
            expect(item.lastConnectionFailureReason).toBe('entraDestinationRejected');
            vi.mocked(ClustersClient.hasPendingStartup).mockReturnValue(true);
            const resetError = vi.spyOn(provider, 'resetNodeErrorState');
            const refresh = vi.spyOn(provider, 'refresh');
            showInputBox.mockResolvedValue(newUri);
            vi.mocked(ClustersClient.deleteClient).mockImplementation(async (): Promise<void> => {
                expect(storedConnection.secrets.connectionString).toBe(originalUri);
                expect(provider.hasNodeErrorState(item.id)).toBe(true);
                expect(CredentialCache.hasCredentials('stable-id')).toBe(true);
            });

            await updateConnectionString(makeContext(), item);

            expect(capturedContexts[0].connectionStringSaved).toBe(true);
            expect(ClustersClient.deleteClient).toHaveBeenCalledExactlyOnceWith('stable-id', {
                alreadyInvalidated: true,
            });
            expect(deleteCredentials).toHaveBeenCalledExactlyOnceWith('stable-id');
            expect(resetError).toHaveBeenCalledExactlyOnceWith(item.id);
            expect(provider.hasNodeErrorState(item.id)).toBe(false);
            expect(CredentialCache.hasCredentials('stable-id')).toBe(false);
            expect(item.lastConnectionFailureReason).toBeUndefined();
            expect(item.lastConnectionOutcome).toBeUndefined();
            expect(ClustersClient.deleteClient).toHaveBeenCalledBefore(showInputBox);
            expect(ClustersClient.deleteClient).toHaveBeenCalledBefore(vi.mocked(ConnectionStorageService.save));
            expect(deleteCredentials.mock.invocationCallOrder[0]).toBeLessThan(resetError.mock.invocationCallOrder[0]);
            expect(resetError.mock.invocationCallOrder[0]).toBeLessThan(
                refresh.mock.invocationCallOrder[refresh.mock.invocationCallOrder.length - 1],
            );
            const client = { listDatabases: vi.fn().mockResolvedValue([]), connectionCorrelationId: 'retry' };
            vi.mocked(ClustersClient.connectInteractive).mockImplementation(
                async (clusterId): Promise<ClustersClient> => {
                    expect(clusterId).toBe('stable-id');
                    expect(CredentialCache.getCredentials(clusterId)).toMatchObject({
                        connectionString: newUri,
                        authMechanism: expectedMethod,
                    });
                    return client as unknown as ClustersClient;
                },
            );

            ClustersClient.unlatch('stable-id');
            const retriedChildren = await provider.getChildren(item);

            expect(retriedChildren).not.toEqual(failedChildren);
            expect(retriedChildren?.[0].id).toBe(`${item.id}/no-databases`);
            expect(item.lastConnectionOutcome).toBe('connected');
            expect(client.listDatabases).toHaveBeenCalledOnce();
            expect(showQuickPick).toHaveBeenCalledTimes(expectedMethod === AuthMethodId.NoAuth ? 1 : 0);
        },
    );

    it.each(['cancel', 'unchanged', 'missing storage', 'failed save'] as const)(
        'preserves caches and failed children after %s',
        async (outcome): Promise<void> => {
            const children = await provider.getChildren(item);
            const cachedCredentials = CredentialCache.getCredentials('stable-id');
            const resetError = vi.spyOn(provider, 'resetNodeErrorState');
            const refresh = vi.spyOn(provider, 'refresh');
            if (outcome === 'cancel') {
                showInputBox.mockRejectedValue(new UserCancelledError());
            } else if (outcome === 'unchanged') {
                showInputBox.mockResolvedValue(originalUri);
            } else if (outcome === 'missing storage') {
                vi.mocked(ConnectionStorageService.get)
                    .mockResolvedValueOnce(structuredClone(storedConnection))
                    .mockResolvedValueOnce(undefined);
            } else {
                vi.mocked(ConnectionStorageService.save).mockRejectedValue(new Error('save failed'));
            }

            const pending = updateConnectionString(makeContext(), item);
            if (outcome === 'cancel') {
                await expect(pending).rejects.toBeInstanceOf(UserCancelledError);
            } else {
                await expect(pending).resolves.toBeUndefined();
            }

            expect(capturedContexts[0].connectionStringSaved).toBe(false);
            expect(ClustersClient.deleteClient).not.toHaveBeenCalled();
            expect(deleteCredentials).not.toHaveBeenCalled();
            expect(resetError).not.toHaveBeenCalled();
            expect(refresh).toHaveBeenCalledTimes(outcome === 'cancel' ? 0 : 1);
            expect(CredentialCache.getCredentials('stable-id')).toBe(cachedCredentials);
            expect(provider.hasNodeErrorState(item.id)).toBe(true);
            expect(await provider.getChildren(item)).toEqual(children);
            expect(item.lastConnectionFailureReason).toBe('entraDestinationRejected');
            expect(storedConnection.secrets.connectionString).toBe(originalUri);
        },
    );

    it('ends the old session before an ordinary saved edit', async (): Promise<void> => {
        const resetError = vi.spyOn(provider, 'resetNodeErrorState');
        const refresh = vi.spyOn(provider, 'refresh');
        item.lastConnectionOutcome = 'connected';
        vi.mocked(ClustersClient.exists).mockReturnValue(true);

        await updateConnectionString(makeContext(), item);

        expect(capturedContexts[0].connectionStringSaved).toBe(true);
        expect(storedConnection.secrets.connectionString).toBe(approvedUri);
        expect(ClustersClient.retireBoundViews).toHaveBeenNthCalledWith(1, 'stable-id', 'userDisconnected');
        expect(ClustersClient.retireBoundViews).toHaveBeenNthCalledWith(2, 'stable-id', 'credentialsChanged');
        expect(ClustersClient.deleteClient).toHaveBeenCalledExactlyOnceWith('stable-id', { alreadyInvalidated: true });
        expect(deleteCredentials).toHaveBeenCalledExactlyOnceWith('stable-id');
        expect(resetError).not.toHaveBeenCalled();
        expect(CredentialCache.getCredentials('stable-id')).toBeUndefined();
        expect(item.lastConnectionOutcome).toBe('connected');
        expect(refresh).toHaveBeenCalledTimes(2);
        expect(latch).toBe('userDisconnected');
    });

    it('does not save an ordinary edit superseded while the input is open', async (): Promise<void> => {
        const refresh = vi.spyOn(provider, 'refresh');
        item.lastConnectionOutcome = 'connected';
        showInputBox.mockImplementationOnce(async (): Promise<string> => {
            epoch++;
            return approvedUri;
        });

        await updateConnectionString(makeContext(), item);

        expect(storedConnection.secrets.connectionString).toBe(originalUri);
        expect(capturedContexts[0].connectionStringSaved).toBe(false);
        expect(ConnectionStorageService.save).not.toHaveBeenCalled();
        expect(deleteCredentials).not.toHaveBeenCalled();
        expect(refresh).not.toHaveBeenCalled();
        expect(vscode.window.showErrorMessage).toHaveBeenCalledExactlyOnceWith(
            'This connection changed. Refresh the tree and try again.',
        );
    });

    it.each(['cancel offer', 'cancel tabs', 'active transfer', 'dirty close refusal', 'close failure'] as const)(
        'does not begin the wizard or save after %s',
        async (outcome): Promise<void> => {
            vi.mocked(ClustersClient.exists).mockReturnValue(true);
            const draft = {
                clusterId: 'stable-id',
                kind: 'documentView' as const,
                isDirty: (): boolean => true,
                disable: vi.fn(),
                dispose: vi.fn(),
            };
            registrations.push(registerConnectionSurface(draft));
            const task = { taskName: 'Copy orders', taskType: 'copy', cancel: vi.fn() };
            if (outcome === 'active transfer') {
                getConflictingTasks.mockReturnValue([task]);
            } else if (outcome === 'cancel offer') {
                showWarning.mockResolvedValueOnce(undefined);
            } else if (outcome === 'cancel tabs') {
                showWarning
                    .mockImplementationOnce(async (_message, _options, ...items) => items[0])
                    .mockResolvedValueOnce(undefined);
            } else if (outcome === 'dirty close refusal') {
                showWarning
                    .mockImplementationOnce(async (_message, _options, ...items) => items[0])
                    .mockImplementationOnce(async (_message, _options, ...items) => items[0])
                    .mockResolvedValueOnce(undefined);
            } else {
                vi.mocked(ClustersClient.deleteClient).mockRejectedValueOnce(
                    new Error('private driver connection details'),
                );
            }

            const pending = updateConnectionString(makeContext(), item);
            if (outcome === 'close failure') {
                await expect(pending).rejects.toThrow('Could not finish closing the connection.');
                expect(latch).toBe('userDisconnected');
            } else {
                await expect(pending).rejects.toBeInstanceOf(UserCancelledError);
                expect(draft.disable).not.toHaveBeenCalled();
                expect(draft.dispose).not.toHaveBeenCalled();
                expect(ClustersClient.deleteClient).not.toHaveBeenCalled();
                expect(stopPlaygroundEvaluator).not.toHaveBeenCalled();
            }
            expect(showInputBox).not.toHaveBeenCalled();
            expect(ConnectionStorageService.get).not.toHaveBeenCalled();
            expect(ConnectionStorageService.save).not.toHaveBeenCalled();
            expect(task.cancel).not.toHaveBeenCalled();
        },
    );

    it('keeps the connection disconnected when the edit wizard is cancelled', async (): Promise<void> => {
        vi.mocked(ClustersClient.exists).mockReturnValue(true);
        showInputBox.mockRejectedValueOnce(new UserCancelledError());

        await expect(updateConnectionString(makeContext(), item)).rejects.toBeInstanceOf(UserCancelledError);

        expect(latch).toBe('userDisconnected');
        expect(ClustersClient.deleteClient).toHaveBeenCalledOnce();
        expect(ConnectionStorageService.save).not.toHaveBeenCalled();
        expect(ClustersClient.unlatch).not.toHaveBeenCalled();
    });

    it.each(['idle', 'userDisconnected', 'held client', 'evicted surface', 'pending startup'] as const)(
        'edits %s without overlooking surviving connection work',
        async (state): Promise<void> => {
            latch = state === 'userDisconnected' ? 'userDisconnected' : 'credentialsRejected';
            vi.mocked(ClustersClient.exists).mockReturnValue(state === 'held client');
            vi.mocked(ClustersClient.hasPendingStartup).mockReturnValue(state === 'pending startup');
            const draft = {
                clusterId: 'stable-id',
                kind: 'documentView' as const,
                isDirty: (): boolean => true,
                disable: vi.fn(),
                dispose: vi.fn(),
            };
            if (state === 'evicted surface') {
                registrations.push(registerConnectionSurface(draft));
            }

            await updateConnectionString(makeContext(), item);

            expect(ConnectionStorageService.save).toHaveBeenCalledOnce();
            if (state === 'idle' || state === 'userDisconnected') {
                expect(ClustersClient.deleteClient).not.toHaveBeenCalled();
                expect(stopPlaygroundEvaluator).not.toHaveBeenCalled();
                expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();
            } else {
                expect(ClustersClient.deleteClient).toHaveBeenCalledBefore(showInputBox);
                expect(stopPlaygroundEvaluator).toHaveBeenCalledBefore(showInputBox);
                expect(latch).toBe('userDisconnected');
            }
            if (state === 'evicted surface') {
                expect(draft.disable).toHaveBeenCalledExactlyOnceWith('userDisconnected');
                expect(draft.dispose).not.toHaveBeenCalled();
            }
        },
    );
});

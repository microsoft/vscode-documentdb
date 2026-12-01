/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { UserCancelledError, type AzureWizard, type IActionContext } from '@microsoft/vscode-azext-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import { AuthMethodId } from '../../documentdb/auth/AuthMethod';
import { ClustersClient } from '../../documentdb/ClustersClient';
import { registerConnectionSurface, type ConnectionSurface } from '../../documentdb/connectionSurfaces';
import { CredentialCache } from '../../documentdb/CredentialCache';
import { SelectEntraTokenSourceStep } from '../../documentdb/wizards/authenticate/SelectEntraTokenSourceStep';
import { API } from '../../DocumentDBExperiences';
import { ext } from '../../extensionVariables';
import type * as storageModule from '../../services/connectionStorageService';
import { ItemType } from '../../services/connectionStorageService';
import { type DocumentDBClusterItem } from '../../tree/connections-view/DocumentDBClusterItem';
import { showConfirmationAsInSettings } from '../../utils/dialogs/showConfirmation';
import { ExecuteStep } from './ExecuteStep';
import { updateCredentials } from './updateCredentials';
import { type UpdateCredentialsWizardContext } from './UpdateCredentialsWizardContext';

const capturedContexts: UpdateCredentialsWizardContext[] = [];
const mockExecute = vi.fn<(context: UpdateCredentialsWizardContext) => Promise<void>>().mockResolvedValue(undefined);
const mockPrompt = vi.fn<() => Promise<void>>();
const mockGet = vi.fn();
const mockSave = vi.fn();
const mockGetEpoch = vi.fn(() => 0);
const mockDeleteClient = vi.fn();
const mockRetireBoundViews = vi.hoisted(() => vi.fn());
const mockDeleteCredentials = vi.spyOn(CredentialCache, 'deleteCredentials');
const mockShutdownEvaluator = vi.fn();
const mockGetRegisteredShellTerminals = vi.fn();
const mockGetPlaygroundEvaluators = vi.fn();
const mockGetConflictingTasks = vi.fn();
const showWarningMessage: (
    message: string,
    options: vscode.MessageOptions,
    ...items: string[]
) => Thenable<string | undefined> = vscode.window.showWarningMessage;
const showWarning = vi.mocked(showWarningMessage);
const registrations: vscode.Disposable[] = [];
let epoch = 0;
let latch: ReturnType<typeof ClustersClient.getLatchReason>;

vi.mock('@microsoft/vscode-azext-utils', async (importOriginal) => ({
    ...(await importOriginal<{ AzureWizard: typeof AzureWizard }>()),
    AzureWizard: class {
        constructor(private readonly context: UpdateCredentialsWizardContext) {
            capturedContexts.push(context);
        }
        public prompt(): Promise<void> {
            return mockPrompt();
        }
        public execute(): Promise<void> {
            return mockExecute(this.context);
        }
    },
    callWithTelemetryAndErrorHandling: async (
        _name: string,
        callback: (context: IActionContext) => Promise<void>,
    ): Promise<void> => {
        try {
            await callback({
                telemetry: { properties: {}, measurements: {} },
                errorHandling: {},
            } as unknown as IActionContext);
        } catch (error) {
            if (!(error instanceof UserCancelledError)) {
                throw error;
            }
        }
    },
}));

vi.mock('../../services/connectionStorageService', async (importOriginal) => ({
    ...(await importOriginal<typeof storageModule>()),
    ConnectionStorageService: {
        get: (...args: unknown[]): unknown => mockGet(...args),
        save: (...args: unknown[]): unknown => mockSave(...args),
    },
}));
vi.mock('../../documentdb/ClustersClient', () => ({
    ClustersClient: {
        deleteClient: (...args: unknown[]): unknown => mockDeleteClient(...args),
        getLastFailedStartupCorrelationId: (): undefined => undefined,
        getEpoch: (): number => mockGetEpoch(),
        getLatchReason: vi.fn(),
        exists: vi.fn(),
        hasPendingStartup: vi.fn(),
        latch: vi.fn(),
        unlatch: vi.fn(),
        retireBoundViews: mockRetireBoundViews,
        clearLastVerifiedIdentity: vi.fn(),
        discardEntraPinForDifferentTenant: vi.fn(),
    },
}));
vi.mock('../playground/executePlaygroundCode', () => ({
    stopPlaygroundEvaluator: (...args: unknown[]): unknown => mockShutdownEvaluator(...args),
    getPlaygroundEvaluators: (): unknown => mockGetPlaygroundEvaluators(),
}));
vi.mock('../../documentdb/shell/ShellTerminalLinkProvider', () => ({
    getRegisteredShellTerminals: (): unknown => mockGetRegisteredShellTerminals(),
}));
vi.mock('../refreshView/refreshView', () => ({ refreshView: vi.fn() }));
vi.mock('../../utils/dialogs/showConfirmation', () => ({ showConfirmationAsInSettings: vi.fn() }));
vi.mock('../../services/SettingsService', () => ({ SettingsService: { getSetting: (): undefined => undefined } }));
vi.mock('../../services/taskService/taskService', () => ({
    TaskService: { getConflictingTasks: (...args: unknown[]): unknown => mockGetConflictingTasks(...args) },
}));
vi.mock('../../extensionVariables', () => ({
    ext: {
        connectionsBranchDataProvider: { hasNodeErrorState: vi.fn(), resetNodeErrorState: vi.fn(), refresh: vi.fn() },
        outputChannel: { error: vi.fn(), warn: vi.fn() },
    },
}));

beforeEach(() => {
    CredentialCache.deleteCredentials('stable-cluster-id');
    vi.clearAllMocks();
    epoch = 0;
    latch = undefined;
    mockGetEpoch.mockImplementation((): number => epoch);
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
    mockDeleteClient.mockReset().mockResolvedValue(undefined);
    mockPrompt.mockReset().mockResolvedValue(undefined);
    mockExecute.mockReset().mockResolvedValue(undefined);
    mockGetConflictingTasks.mockReturnValue([]);
    mockGetPlaygroundEvaluators.mockReturnValue(new Map());
    vi.mocked(ext.connectionsBranchDataProvider.hasNodeErrorState).mockReturnValue(false);
    mockGetRegisteredShellTerminals.mockReturnValue([]);
    showWarning.mockImplementation(
        async (_message, _options, ...items) => items.find((item) => item === 'Keep open') ?? items[0],
    );
    vi.spyOn(vscode.l10n, 't').mockImplementation((message) =>
        typeof message === 'string' ? message : message.message,
    );
    capturedContexts.length = 0;
});

afterEach((): void => {
    for (const registration of registrations.splice(0)) {
        registration.dispose();
    }
});

async function inferMethods(
    host: string,
    suffix?: string,
    storedMethods: AuthMethodId[] = [AuthMethodId.NativeAuth, AuthMethodId.NoAuth],
): Promise<UpdateCredentialsWizardContext> {
    vi.mocked(vscode.workspace.getConfiguration).mockReturnValue({
        inspect: vi.fn().mockReturnValue({ globalValue: { hostnameSuffix: suffix } }),
    } as unknown as vscode.WorkspaceConfiguration);
    mockGet.mockResolvedValue({
        id: 'stable-cluster-id',
        name: 'cluster',
        properties: {
            type: ItemType.Connection,
            api: API.DocumentDB,
            availableAuthMethods: storedMethods,
            selectedAuthMethod: AuthMethodId.MicrosoftEntraID,
        },
        secrets: { connectionString: `mongodb://${host}:10255/` },
    });
    const context = {
        valuesToMask: [],
        telemetry: { properties: {}, measurements: {} },
        errorHandling: {},
    } as unknown as IActionContext;
    const node = {
        id: 'folder/current-tree-path',
        storageId: 'stable-cluster-id',
        cluster: { clusterId: 'stable-cluster-id', treeId: 'folder/current-tree-path' },
    } as unknown as DocumentDBClusterItem;
    await updateCredentials(context, node);
    expect(mockDeleteClient).not.toHaveBeenCalled();
    expect(mockDeleteCredentials).not.toHaveBeenCalled();
    const captured = capturedContexts[0];
    if (!captured) {
        throw new Error('Update Credentials did not construct its wizard');
    }
    return captured;
}

describe('updateCredentials host inference', () => {
    it.each(['com', 'us', 'cn'])('offers managed identity for azure.%s DocumentDB hosts', async (tld) => {
        const context = await inferMethods(`CLUSTER.global.mongocluster.cosmos.azure.${tld}`);
        expect(context.availableAuthenticationMethods).toEqual([
            AuthMethodId.NativeAuth,
            AuthMethodId.NoAuth,
            AuthMethodId.MicrosoftEntraID,
            AuthMethodId.ManagedIdentity,
        ]);
        const sourceStep = new SelectEntraTokenSourceStep<UpdateCredentialsWizardContext>(
            (wizardContext) => wizardContext.selectedAuthenticationMethod,
            (wizardContext, method) => {
                wizardContext.selectedAuthenticationMethod = method;
            },
        );
        expect(sourceStep.shouldPrompt(context)).toBe(true);
    });

    it('recognizes a configured service suffix without duplicating existing methods', async () => {
        const methods = [
            AuthMethodId.NativeAuth,
            AuthMethodId.NoAuth,
            AuthMethodId.MicrosoftEntraID,
            AuthMethodId.ManagedIdentity,
        ];
        const context = await inferMethods('cluster.database.example.com', ' .DATABASE.EXAMPLE.COM ', methods);
        expect(context.availableAuthenticationMethods).toEqual(methods);
    });

    it.each([
        ['cluster.mongocluster.cosmos.azure.us.evil.com', undefined],
        ['xmongocluster.cosmos.azure.com', undefined],
        ['cluster.mongo.cosmos.azure.com', undefined],
        ['notdatabase.example.com', '.database.example.com'],
        ['cluster.database.example.com.evil.com', '.database.example.com'],
        ['attacker.com.cn', '.com.cn'],
    ])('does not add Entra methods for lookalike, RU, or rejected custom host %s', async (host, suffix) => {
        const context = await inferMethods(host, suffix);
        expect(context.availableAuthenticationMethods).toEqual([AuthMethodId.NativeAuth, AuthMethodId.NoAuth]);
    });

    it.each([
        'cluster.eastus.cloudapp.azure.com',
        'cluster.mongo.cosmos.azure.com',
        'cluster.mongocluster.cosmos.azure.com,other.example.com',
        'cluster.mongocluster.cosmos.azure.com.',
    ])('removes stale Entra methods and preselection for rejected destination %s', async (host) => {
        const context = await inferMethods(host, undefined, [
            AuthMethodId.NativeAuth,
            AuthMethodId.MicrosoftEntraID,
            AuthMethodId.ManagedIdentity,
            AuthMethodId.NoAuth,
        ]);

        expect(context.availableAuthenticationMethods).toEqual([AuthMethodId.NativeAuth, AuthMethodId.NoAuth]);
        expect(context.selectedAuthenticationMethod).toBeUndefined();
        expect(context.connectionString).toBe(`mongodb://${host}:10255/`);
    });
});

describe('updateCredentials post-wizard updates', () => {
    const emulatorConfiguration = { isEmulator: true, disableEmulatorSecurity: false };
    const node = {
        id: 'folder/current-tree-path',
        storageId: 'stable-cluster-id',
        cluster: {
            clusterId: 'stable-cluster-id',
            treeId: 'folder/current-tree-path',
            name: 'cluster',
            emulatorConfiguration,
        },
    } as unknown as DocumentDBClusterItem;
    const originalConnection: storageModule.ConnectionItemInput = {
        id: 'stable-cluster-id',
        name: 'cluster',
        properties: {
            type: ItemType.Connection,
            api: API.DocumentDB,
            availableAuthMethods: [AuthMethodId.NativeAuth],
            selectedAuthMethod: AuthMethodId.NativeAuth,
        },
        secrets: {
            connectionString: 'mongodb://old.example.com:27017/',
            nativeAuthConfig: { connectionUser: 'old-user', connectionPassword: 'old-password' },
        },
    };
    let context: IActionContext;

    beforeEach(() => {
        context = {
            valuesToMask: [],
            telemetry: { properties: {}, measurements: {} },
            errorHandling: {},
        } as unknown as IActionContext;
        mockGet.mockResolvedValue(originalConnection);
        CredentialCache.setAuthCredentials(
            node.cluster.clusterId,
            AuthMethodId.NativeAuth,
            originalConnection.secrets.connectionString,
            originalConnection.secrets.nativeAuthConfig,
        );
    });

    it('disconnects before prompting and saving a password-only edit', async (): Promise<void> => {
        vi.mocked(ClustersClient.exists).mockReturnValue(true);
        let storedConnection: storageModule.ConnectionItem = originalConnection;
        const newCredentials = { connectionUser: 'old-user', connectionPassword: 'new-password' };
        mockGet.mockImplementation(async () => structuredClone(storedConnection));
        mockExecute.mockImplementationOnce(async (wizardContext): Promise<void> => {
            wizardContext.nativeAuthConfig = newCredentials;
            await new ExecuteStep().execute(wizardContext);
        });
        mockSave.mockImplementationOnce(
            async (_zone: storageModule.StorageZone, item: storageModule.ConnectionItem): Promise<void> => {
                storedConnection = structuredClone(item);
            },
        );

        await updateCredentials(context, node);

        expect(storedConnection.secrets.nativeAuthConfig).toEqual(newCredentials);
        expect(CredentialCache.getCredentials(node.cluster.clusterId)?.nativeAuthConfig).toEqual(newCredentials);
        expect(capturedContexts[0].credentialsSaved).toBe(true);
        expect(mockRetireBoundViews).toHaveBeenNthCalledWith(1, node.cluster.clusterId, 'userDisconnected');
        expect(mockRetireBoundViews).toHaveBeenNthCalledWith(2, node.cluster.clusterId, 'credentialsChanged');
        expect(mockDeleteClient).toHaveBeenCalledExactlyOnceWith(node.cluster.clusterId, { alreadyInvalidated: true });
        expect(mockShutdownEvaluator).toHaveBeenCalledExactlyOnceWith(node.cluster.clusterId);
        expect(mockDeleteClient).toHaveBeenCalledBefore(mockPrompt);
        expect(mockDeleteClient).toHaveBeenCalledBefore(mockSave);
        expect(ClustersClient.latch).toHaveBeenLastCalledWith(node.cluster.clusterId, 'userDisconnected');
    });

    it.each([true, false])(
        'only clears rejection and refreshes the recovery node when an unchanged edit saves (%s)',
        async (saved) => {
            latch = 'credentialsRejected';
            vi.mocked(ClustersClient.exists).mockReturnValue(true);
            vi.mocked(ext.connectionsBranchDataProvider.hasNodeErrorState).mockReturnValue(true);
            mockExecute.mockImplementationOnce((wizardContext) => {
                wizardContext.reconnectAfterError = true;
                wizardContext.credentialsSaved = saved;
                return Promise.resolve();
            });

            await updateCredentials(context, node);

            expect(mockRetireBoundViews).toHaveBeenNthCalledWith(1, node.cluster.clusterId, 'userDisconnected');
            expect(mockRetireBoundViews).toHaveBeenNthCalledWith(2, node.cluster.clusterId, 'credentialsChanged');
            expect(ClustersClient.latch).toHaveBeenLastCalledWith(node.cluster.clusterId, 'userDisconnected');
            if (saved) {
                expect(ClustersClient.unlatch).toHaveBeenCalledExactlyOnceWith(node.cluster.clusterId);
                expect(ClustersClient.unlatch).toHaveBeenCalledBefore(
                    vi.mocked(ext.connectionsBranchDataProvider.resetNodeErrorState),
                );
                expect(ext.connectionsBranchDataProvider.resetNodeErrorState).toHaveBeenCalledExactlyOnceWith(node.id);
            } else {
                expect(ClustersClient.unlatch).not.toHaveBeenCalled();
                expect(ext.connectionsBranchDataProvider.resetNodeErrorState).not.toHaveBeenCalled();
            }
        },
    );

    it('keeps the ended session disconnected if a secret write persists but metadata fails', async (): Promise<void> => {
        vi.mocked(ClustersClient.exists).mockReturnValue(true);
        const stored = structuredClone(originalConnection);
        mockGet.mockImplementation(async () => structuredClone(stored));
        mockExecute.mockImplementationOnce(async (wizardContext): Promise<void> => {
            wizardContext.nativeAuthConfig = { connectionUser: 'old-user', connectionPassword: 'new-password' };
            await new ExecuteStep().execute(wizardContext);
        });
        mockSave.mockImplementationOnce(
            async (_zone: storageModule.StorageZone, item: storageModule.ConnectionItem) => {
                stored.secrets = structuredClone(item.secrets);
                throw new Error('Metadata write failed');
            },
        );

        await updateCredentials(context, node);

        expect(capturedContexts[0].credentialsSaved).not.toBe(true);
        expect(mockRetireBoundViews).toHaveBeenNthCalledWith(1, node.cluster.clusterId, 'userDisconnected');
        expect(mockRetireBoundViews).toHaveBeenNthCalledWith(2, node.cluster.clusterId, 'credentialsChanged');
        expect(vscode.window.showWarningMessage).toHaveBeenCalledWith(
            'The connection update may be incomplete. Check the saved settings before reconnecting.',
        );
        expect(showConfirmationAsInSettings).not.toHaveBeenCalled();
    });

    it.each<{ authMethod: AuthMethodId; secrets: Partial<storageModule.ConnectionSecrets> }>([
        {
            authMethod: AuthMethodId.NativeAuth,
            secrets: { nativeAuthConfig: { connectionUser: 'new-user', connectionPassword: 'new-password' } },
        },
        {
            authMethod: AuthMethodId.MicrosoftEntraID,
            secrets: { entraIdAuthConfig: { tenantId: 'new-tenant', subscriptionId: 'new-subscription' } },
        },
        { authMethod: AuthMethodId.ManagedIdentity, secrets: { managedIdentityAuthConfig: {} } },
        {
            authMethod: AuthMethodId.ManagedIdentity,
            secrets: { managedIdentityAuthConfig: { clientId: 'new-client', tenantId: 'new-tenant' } },
        },
        { authMethod: AuthMethodId.NoAuth, secrets: {} },
    ])(
        'caches the saved $authMethod credentials without redundantly tearing down an idle connection',
        async ({ authMethod, secrets }) => {
            const savedConnection: storageModule.ConnectionItemInput = {
                ...originalConnection,
                properties: { ...originalConnection.properties, selectedAuthMethod: authMethod },
                secrets: { connectionString: 'mongodb://new.example.com:27017/', ...secrets },
            };
            mockGet
                .mockResolvedValueOnce(originalConnection)
                .mockResolvedValueOnce(originalConnection)
                .mockResolvedValue(savedConnection);
            mockExecute.mockImplementationOnce(async (wizardContext) => {
                wizardContext.credentialsSaved = true;
            });

            await updateCredentials(context, node);

            expect(mockGet).toHaveBeenCalledTimes(3);
            expect(mockGet.mock.calls[1]).toEqual(mockGet.mock.calls[0]);
            expect(CredentialCache.getCredentials(node.cluster.clusterId)).toEqual({
                clusterId: node.cluster.clusterId,
                authMechanism: authMethod,
                connectionString: savedConnection.secrets.connectionString,
                connectionStringWithPassword:
                    authMethod === AuthMethodId.NativeAuth
                        ? 'mongodb://new-user:new-password@new.example.com:27017/'
                        : savedConnection.secrets.connectionString,
                nativeAuthConfig: secrets.nativeAuthConfig,
                emulatorConfiguration,
                entraIdConfig: secrets.entraIdAuthConfig,
                managedIdentityConfig: secrets.managedIdentityAuthConfig,
            });
            expect(CredentialCache.hasCredentials(node.cluster.treeId)).toBe(false);
            expect(mockDeleteCredentials).toHaveBeenCalledExactlyOnceWith(node.cluster.clusterId);
            expect(mockDeleteClient).not.toHaveBeenCalled();
            expect(mockShutdownEvaluator).not.toHaveBeenCalled();
        },
    );

    it('deletes cached credentials when stored native authentication has no password', async () => {
        mockGet
            .mockResolvedValueOnce(originalConnection)
            .mockResolvedValueOnce(originalConnection)
            .mockResolvedValue({
                ...originalConnection,
                secrets: {
                    ...originalConnection.secrets,
                    nativeAuthConfig: { connectionUser: 'new-user' },
                },
            });

        await updateCredentials(context, node);

        expect(mockDeleteCredentials).toHaveBeenCalledExactlyOnceWith(node.cluster.clusterId);
        expect(CredentialCache.getCredentials(node.cluster.clusterId)).toBeUndefined();
    });

    it('deletes cached credentials when the stored authentication method is missing', async () => {
        mockGet
            .mockResolvedValueOnce(originalConnection)
            .mockResolvedValueOnce(originalConnection)
            .mockResolvedValue({
                ...originalConnection,
                properties: { ...originalConnection.properties, selectedAuthMethod: undefined },
            });

        await updateCredentials(context, node);

        expect(mockDeleteCredentials).toHaveBeenCalledExactlyOnceWith(node.cluster.clusterId);
        expect(CredentialCache.getCredentials(node.cluster.clusterId)).toBeUndefined();
    });

    it('stops only matching shells before editing without a post-save shell modal', async () => {
        const disconnect = vi.fn();
        const disconnectOther = vi.fn();
        mockGet
            .mockResolvedValueOnce(originalConnection)
            .mockResolvedValueOnce(originalConnection)
            .mockResolvedValue({
                ...originalConnection,
                secrets: {
                    ...originalConnection.secrets,
                    nativeAuthConfig: { connectionUser: 'old-user', connectionPassword: 'new-password' },
                },
            });
        mockExecute.mockImplementationOnce(async (wizardContext) => {
            wizardContext.credentialsSaved = true;
        });
        mockGetRegisteredShellTerminals.mockReturnValue([
            { info: { clusterId: 'another-cluster-id' }, disconnect: disconnectOther },
            { info: { clusterId: node.cluster.clusterId }, disconnect },
        ]);

        await updateCredentials(context, node);

        expect(vscode.window.showInformationMessage).not.toHaveBeenCalled();
        expect(disconnect).toHaveBeenCalledOnce();
        expect(disconnectOther).not.toHaveBeenCalled();
        expect(disconnect).toHaveBeenCalledBefore(mockPrompt);
        expect(mockShutdownEvaluator).toHaveBeenCalledBefore(mockPrompt);
    });

    it.each([
        { name: 'no shells are open', shells: [] },
        { name: 'only another cluster has a shell', shells: [{ info: { clusterId: 'another-cluster-id' } }] },
        {
            name: 'a shell cluster ID matches only the tree path',
            shells: [{ info: { clusterId: node.cluster.treeId } }],
        },
    ])('does not show a modal when $name', async ({ shells }) => {
        mockGetRegisteredShellTerminals.mockReturnValue(shells);

        await updateCredentials(context, node);

        expect(vscode.window.showInformationMessage).not.toHaveBeenCalled();
    });

    it.each(['cancel offer', 'cancel tabs', 'active transfer', 'dirty close refusal', 'close failure'] as const)(
        'does not begin the wizard or save after %s',
        async (outcome): Promise<void> => {
            vi.mocked(ClustersClient.exists).mockReturnValue(true);
            const draft: ConnectionSurface = {
                clusterId: node.cluster.clusterId,
                kind: 'documentView',
                isDirty: (): boolean => true,
                disable: vi.fn(),
                dispose: vi.fn(),
            };
            registrations.push(registerConnectionSurface(draft));
            const task = { taskName: 'Copy orders', taskType: 'copy', cancel: vi.fn() };
            if (outcome === 'active transfer') {
                mockGetConflictingTasks.mockReturnValue([task]);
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
                mockDeleteClient.mockRejectedValueOnce(new Error('private driver connection details'));
            }

            const pending = updateCredentials(context, node);
            if (outcome === 'close failure') {
                await expect(pending).rejects.toThrow('Could not finish closing the connection.');
                expect(latch).toBe('userDisconnected');
            } else {
                await expect(pending).rejects.toBeInstanceOf(UserCancelledError);
                expect(draft.disable).not.toHaveBeenCalled();
                expect(draft.dispose).not.toHaveBeenCalled();
                expect(mockDeleteClient).not.toHaveBeenCalled();
                expect(mockShutdownEvaluator).not.toHaveBeenCalled();
            }
            expect(mockPrompt).not.toHaveBeenCalled();
            expect(mockGet).not.toHaveBeenCalled();
            expect(mockSave).not.toHaveBeenCalled();
            expect(task.cancel).not.toHaveBeenCalled();
        },
    );

    it('keeps the connection disconnected when the edit wizard is cancelled', async (): Promise<void> => {
        vi.mocked(ClustersClient.exists).mockReturnValue(true);
        mockPrompt.mockRejectedValueOnce(new UserCancelledError());

        await expect(updateCredentials(context, node)).rejects.toBeInstanceOf(UserCancelledError);

        expect(latch).toBe('userDisconnected');
        expect(mockDeleteClient).toHaveBeenCalledOnce();
        expect(mockSave).not.toHaveBeenCalled();
        expect(ClustersClient.unlatch).not.toHaveBeenCalled();
    });

    it.each(['idle', 'userDisconnected', 'held client', 'evicted surface', 'pending startup'] as const)(
        'edits %s without overlooking surviving connection work',
        async (state): Promise<void> => {
            latch = state === 'userDisconnected' ? 'userDisconnected' : 'credentialsRejected';
            vi.mocked(ClustersClient.exists).mockReturnValue(state === 'held client');
            vi.mocked(ClustersClient.hasPendingStartup).mockReturnValue(state === 'pending startup');
            const draft: ConnectionSurface = {
                clusterId: node.cluster.clusterId,
                kind: 'documentView',
                isDirty: (): boolean => true,
                disable: vi.fn(),
                dispose: vi.fn(),
            };
            if (state === 'evicted surface') {
                registrations.push(registerConnectionSurface(draft));
            }
            mockExecute.mockImplementationOnce(async (wizardContext): Promise<void> => {
                wizardContext.nativeAuthConfig = { connectionUser: 'old-user', connectionPassword: 'new-password' };
                await new ExecuteStep().execute(wizardContext);
            });

            await updateCredentials(context, node);

            expect(mockSave).toHaveBeenCalledOnce();
            if (state === 'idle' || state === 'userDisconnected') {
                expect(mockDeleteClient).not.toHaveBeenCalled();
                expect(mockShutdownEvaluator).not.toHaveBeenCalled();
                expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();
            } else {
                expect(mockDeleteClient).toHaveBeenCalledBefore(mockPrompt);
                expect(mockShutdownEvaluator).toHaveBeenCalledBefore(mockPrompt);
                expect(latch).toBe('userDisconnected');
            }
            if (state === 'evicted surface') {
                expect(draft.disable).toHaveBeenCalledExactlyOnceWith('userDisconnected');
                expect(draft.dispose).not.toHaveBeenCalled();
            }
        },
    );

    it('does not save an ordinary edit superseded while the wizard is open', async (): Promise<void> => {
        mockPrompt.mockImplementationOnce(async (): Promise<void> => {
            epoch++;
        });

        await updateCredentials(context, node);

        expect(mockExecute).not.toHaveBeenCalled();
        expect(mockSave).not.toHaveBeenCalled();
        expect(mockDeleteCredentials).not.toHaveBeenCalled();
        expect(vscode.window.showErrorMessage).toHaveBeenCalledExactlyOnceWith(
            'This connection changed. Refresh the tree and try again.',
        );
    });
});

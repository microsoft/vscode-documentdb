/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../services/survey/SurveyService', (): object => ({ recordSurveyActivityWithInvitation: vi.fn() }));

import { type initWebviewTrpc as InitWebviewTrpc } from '@microsoft/vscode-ext-webview';
import { type Document, type MongoClient } from 'mongodb';
import * as vscode from 'vscode';

import { openCollectionViewInternal } from '../../../commands/openCollectionView/openCollectionView';
import type * as ClustersClientModule from '../../../documentdb/ClustersClient';
import { ClustersClient } from '../../../documentdb/ClustersClient';
import { getRetiredBindingReason, retireConnectionBindings } from '../../../documentdb/connectionBindingRetirement';
import { ConnectionUnavailableError } from '../../../documentdb/ConnectionUnavailableError';
import { API } from '../../../DocumentDBExperiences';

const mockResolveClusterNode = vi.fn();
const mockResolveNamespaceNode = vi.fn();
const mockUpdateGlobalSetting = vi.fn();

vi.mock('vscode', async (importOriginal) => ({
    ...(await importOriginal<typeof vscode>()),
    commands: { executeCommand: vi.fn() },
    authentication: { getSession: vi.fn<typeof vscode.authentication.getSession>() },
}));

vi.mock('../../../commands/openCollectionView/openCollectionView', () => ({
    openCollectionViewInternal: vi.fn(),
}));

vi.mock('../../../documentdb/ClustersClient', () => ({
    ClustersClient: {
        resolveBoundClient: vi.fn(),
        assertBindingActive: vi.fn(),
        getBinding: vi.fn(),
        getEpoch: vi.fn(),
        getLatchReason: vi.fn(),
        reportFailure: vi.fn(),
    },
}));
vi.mock('../../../documentdb/CredentialCache', () => ({ CredentialCache: { getCredentials: vi.fn() } }));

vi.mock('../../../extensionVariables', () => ({
    ext: { settingsKeys: { showDashboardOnConnect: 'documentDB.userInterface.showDashboardOnConnect' } },
}));

vi.mock('../../../services/SettingsService', () => ({
    SettingsService: { updateGlobalSetting: (...args: unknown[]) => mockUpdateGlobalSetting(...args) },
}));

vi.mock('../../../utils/readOnlyJsonDocumentProvider', () => ({
    readOnlyJsonDocumentProvider: { openDocument: vi.fn() },
}));

vi.mock('./resolveNamespaceNode', () => ({
    resolveClusterNode: (...args: unknown[]) => mockResolveClusterNode(...args) as unknown,
    resolveNamespaceNode: (...args: unknown[]) => mockResolveNamespaceNode(...args) as unknown,
    describeMissingNamespace: () => 'missing-namespace-explanation',
}));

vi.mock('../../_integration/trpc', async () => {
    const { initWebviewTrpc } = await vi.importActual<{ initWebviewTrpc: typeof InitWebviewTrpc }>(
        '@microsoft/vscode-ext-webview',
    );
    const trpc = initWebviewTrpc();
    return {
        createCallerFactory: trpc.createCallerFactory,
        publicProcedureWithTelemetry: trpc.publicProcedure,
        router: trpc.router,
    };
});

import { createCallerFactory, type WithTelemetry } from '../../_integration/trpc';
import { clusterDashboardRouter, collectRawCommandReplies, type RouterContext } from './clusterDashboardRouter';

const binding = { clusterId: 'cluster-id', fingerprint: 'dashboard-fingerprint', generation: 1 };

// The suite swaps `publicProcedureWithTelemetry` for a plain procedure, so the action context
// the telemetry middleware would inject has to be supplied here instead.
function createContext(
    onNamespaceBusy?: RouterContext['onNamespaceBusy'],
    selectedDatabaseName?: string,
    capturedBinding = binding,
): WithTelemetry<RouterContext> {
    return {
        dbExperience: API.DocumentDB,
        webviewName: 'clusterDashboard',
        clusterId: capturedBinding.clusterId,
        binding: capturedBinding,
        describeUnavailable: (reason) => ({
            unavailable: { reason, title: 'Connection unavailable', detail: 'Close this view.' },
        }),
        closeView: vi.fn(),
        clusterDisplayName: 'Test cluster',
        viewId: 'connectionsView',
        dashboardSessionId: 'dashboard-session',
        onNamespaceBusy,
        selectedDatabaseName,
        actionContext: {
            telemetry: { properties: {}, measurements: {} },
            errorHandling: {},
            ui: {},
            valuesToMask: [],
        } as unknown as WithTelemetry<RouterContext>['actionContext'],
    };
}

it('closes a retired dashboard without resolving a connection', async () => {
    const retiredBinding = { ...binding, clusterId: 'dashboard-close-retired' };
    const context = createContext(undefined, undefined, retiredBinding);
    retireConnectionBindings(retiredBinding.clusterId, retiredBinding.generation, 'userDisconnected');

    await createCallerFactory(clusterDashboardRouter)(context).closeView();

    expect(context.closeView).toHaveBeenCalledOnce();
    expect(ClustersClient.resolveBoundClient).not.toHaveBeenCalled();
    expect(getRetiredBindingReason(retiredBinding)).toBe('userDisconnected');
});

describe('collectRawCommandReplies', () => {
    it('keeps each command invocation beside its raw response or error', async () => {
        const command = vi.fn(async (invocation: Document): Promise<Document> => {
            if (invocation.serverStatus === 1) {
                throw new Error('not authorized');
            }

            return { ok: 1, commandName: Object.keys(invocation)[0] };
        });
        const client = {
            db: () => ({ admin: () => ({ command }) }),
        } as unknown as MongoClient;

        const diagnostics = await collectRawCommandReplies(client);

        // A refusal is recorded rather than dropped: "vCore refuses serverStatus" is a
        // finding a bug report needs, not a gap to hide.
        expect(diagnostics.map(({ command }) => command)).toEqual([
            { buildInfo: 1 },
            { serverStatus: 1 },
            { hello: 1 },
            { replSetGetStatus: 1 },
            { hostInfo: 1 },
            { listShards: 1 },
        ]);
        expect(diagnostics[0]).toEqual({
            database: 'admin',
            command: { buildInfo: 1 },
            result: { ok: true, response: { ok: 1, commandName: 'buildInfo' } },
        });
        expect(diagnostics[1]).toEqual({
            database: 'admin',
            command: { serverStatus: 1 },
            result: { ok: false, error: 'not authorized' },
        });
    });
});

describe('clusterDashboardRouter create actions', () => {
    afterEach((): void => {
        vi.restoreAllMocks();
        vi.useRealTimers();
        vi.mocked(ClustersClient.resolveBoundClient).mockReset();
    });

    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(ClustersClient.getBinding).mockReturnValue(binding);
        vi.mocked(ClustersClient.getEpoch).mockReturnValue(0);
        vi.mocked(ClustersClient.getLatchReason).mockReturnValue(undefined);
    });

    describe('clusterDashboardRouter health poll', () => {
        it('requests a background client for the sampled cluster', async () => {
            const unavailable = new Error('test connection unavailable');
            vi.mocked(ClustersClient.resolveBoundClient).mockRejectedValueOnce(unavailable);
            const caller = createCallerFactory(clusterDashboardRouter)(createContext());

            await expect(caller.measureRtt()).rejects.toMatchObject({ cause: unavailable });
            expect(ClustersClient.resolveBoundClient).toHaveBeenCalledExactlyOnceWith(binding, {
                trigger: 'clusterDashboardPoll',
                background: true,
            });
        });

        it('returns a bounded unavailable response for terminal poll resolution', async () => {
            vi.mocked(ClustersClient.resolveBoundClient).mockRejectedValueOnce(
                new ConnectionUnavailableError('signInRequired'),
            );

            await expect(createCallerFactory(clusterDashboardRouter)(createContext()).measureRtt()).resolves.toEqual({
                unavailable: {
                    reason: 'signInRequired',
                    title: 'Connection unavailable',
                    detail: 'Close this view.',
                },
            });
        });

        it.each([
            ['signInRequired', 'signInRequired'],
            ['credentialsRejected', 'credentialsRejected'],
            ['clientClosed', 'unreachable'],
        ] as const)('maps a %s ping failure to an unavailable poll result', async (kind, reason) => {
            const failure = new Error('test ping failure');
            const command = vi.fn(async (input: Document): Promise<Document> => {
                if (input.ping === 1) {
                    throw failure;
                }
                return { uptime: 42 };
            });
            vi.mocked(ClustersClient.resolveBoundClient).mockResolvedValueOnce({
                binding,
                getMongoClient: () => ({ db: () => ({ admin: () => ({ command }) }) }),
            } as unknown as ClustersClient);
            vi.mocked(ClustersClient.reportFailure).mockReturnValueOnce(kind);

            await expect(
                createCallerFactory(clusterDashboardRouter)(createContext()).measureRtt(),
            ).resolves.toMatchObject({
                unavailable: { reason },
            });
            expect(ClustersClient.reportFailure).toHaveBeenCalledWith(binding, failure);
        });

        it('returns a partial sample for an unsupported serverStatus command', async () => {
            const command = vi.fn(async (input: Document): Promise<Document> => {
                if (input.serverStatus === 1) {
                    throw Object.assign(new Error('unsupported serverStatus'), { code: 59 });
                }
                return { ok: 1 };
            });
            vi.mocked(ClustersClient.resolveBoundClient).mockResolvedValueOnce({
                binding,
                getMongoClient: () => ({ db: () => ({ admin: () => ({ command }) }) }),
            } as unknown as ClustersClient);
            vi.mocked(ClustersClient.reportFailure).mockReturnValueOnce('other');

            await expect(
                createCallerFactory(clusterDashboardRouter)(createContext()).measureRtt(),
            ).resolves.toMatchObject({
                pingLatencyMs: expect.any(Number),
                uptimeSeconds: null,
                errors: [expect.stringContaining('serverStatus')],
            });
        });
    });

    it('blocks frozen poll timers before acquisition, database calls or prompts and lets a fresh poll run once', async (): Promise<void> => {
        const { ClustersClient: actualClient } = await vi.importActual<typeof ClustersClientModule>(
            '../../../documentdb/ClustersClient',
        );
        const old = { ...binding, clusterId: 'frozen-dashboard-poll' };
        const fresh = { ...old, generation: 2 };
        const command = vi.fn(async (): Promise<Document> => ({ ok: 1, uptime: 42 }));
        const acquisition = vi
            .spyOn(actualClient as unknown as { acquireClient: () => Promise<ClustersClient> }, 'acquireClient')
            .mockResolvedValue({
                binding: fresh,
                getMongoClient: () => ({ db: () => ({ admin: () => ({ command }) }) }),
            } as unknown as ClustersClient);
        vi.mocked(ClustersClient.resolveBoundClient).mockImplementation(actualClient.resolveBoundClient);
        vi.mocked(ClustersClient.getBinding).mockReturnValue(fresh);
        retireConnectionBindings(old.clusterId, old.generation, 'userDisconnected');
        const frozen = createCallerFactory(clusterDashboardRouter)(createContext(undefined, undefined, old));
        const poll = vi.fn(async (): Promise<void> => {
            await expect(frozen.measureRtt()).resolves.toMatchObject({
                unavailable: { reason: 'userDisconnected' },
            });
        });
        vi.useFakeTimers();
        const scheduledPolls: Promise<void>[] = [];
        const timer = setInterval((): void => {
            scheduledPolls.push(poll());
        }, 100);
        try {
            await vi.advanceTimersByTimeAsync(500);
        } finally {
            clearInterval(timer);
        }
        const resolvedPolls = await Promise.all(scheduledPolls);
        expect(scheduledPolls).toHaveLength(5);
        expect(resolvedPolls).toHaveLength(5);
        expect(poll).toHaveBeenCalledTimes(5);
        expect(acquisition).not.toHaveBeenCalled();
        expect(command).not.toHaveBeenCalled();
        expect(vscode.window.showErrorMessage).not.toHaveBeenCalled();
        expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();
        expect(vscode.authentication.getSession).not.toHaveBeenCalled();
        await expect(
            createCallerFactory(clusterDashboardRouter)(createContext(undefined, undefined, fresh)).measureRtt(),
        ).resolves.toMatchObject({ uptimeSeconds: 42 });
        expect(acquisition).toHaveBeenCalledOnce();
        expect(command).toHaveBeenCalledTimes(2);
    });

    it.each(['createDatabase', 'createCollection'] as const)(
        'rejects old %s RPCs after explicit teardown without tree lookup or writes; a fresh action works once',
        async (action): Promise<void> => {
            const old = { ...binding, clusterId: `frozen-dashboard-${action}` };
            const fresh = { ...old, generation: 2 };
            vi.mocked(ClustersClient.getBinding).mockReturnValue(fresh);
            mockResolveClusterNode.mockResolvedValue({ id: 'cluster-tree-id' });
            mockResolveNamespaceNode.mockResolvedValue({ id: 'database-tree-id' });
            retireConnectionBindings(old.clusterId, old.generation, 'userDisconnected');
            const frozen = createCallerFactory(clusterDashboardRouter)(createContext(undefined, undefined, old));
            const input = { databaseName: 'database', activationSource: 'inventoryToolbar' as const };
            await expect(
                action === 'createDatabase' ? frozen.createDatabase(input) : frozen.createCollection(input),
            ).resolves.toMatchObject({ unavailable: { reason: 'userDisconnected' } });
            expect(mockResolveClusterNode).not.toHaveBeenCalled();
            expect(mockResolveNamespaceNode).not.toHaveBeenCalled();
            expect(vscode.commands.executeCommand).not.toHaveBeenCalled();
            const live = createCallerFactory(clusterDashboardRouter)(createContext(undefined, undefined, fresh));
            await (action === 'createDatabase' ? live.createDatabase(input) : live.createCollection(input));
            expect(vscode.commands.executeCommand).toHaveBeenCalledOnce();
            expect(vscode.commands.executeCommand).toHaveBeenCalledWith(
                `vscode-documentdb.command.${action}`,
                action === 'createDatabase' ? { id: 'cluster-tree-id' } : { id: 'database-tree-id' },
                null,
                expect.objectContaining({ binding: fresh }),
            );
        },
    );

    it('returns unavailable when a storage collector observes rejected credentials', async () => {
        const rejected = new Error('authentication failed');
        const client = {
            binding,
            getMongoClient: () => ({
                db: () => ({
                    admin: () => ({
                        listDatabases: vi.fn().mockRejectedValue(rejected),
                    }),
                }),
            }),
        };
        vi.mocked(ClustersClient.resolveBoundClient).mockResolvedValue(client as never);
        vi.mocked(ClustersClient.reportFailure).mockReturnValue('credentialsRejected');

        await expect(
            createCallerFactory(clusterDashboardRouter)(createContext()).getStorageStats({ loadReason: 'manual' }),
        ).resolves.toEqual({
            unavailable: {
                reason: 'credentialsRejected',
                title: 'Connection unavailable',
                detail: 'Close this view.',
            },
        });
        expect(ClustersClient.reportFailure).toHaveBeenCalledWith(binding, rejected);
    });

    it.each(['inventoryToolbar', 'emptyState', 'rowClick'] as const)(
        'forwards the Dashboard origin and signal when opening a collection from %s',
        async (activationSource): Promise<void> => {
            const signal = new AbortController().signal;
            const context = { ...createContext(), signal };
            const caller = createCallerFactory(clusterDashboardRouter)(context);

            await caller.openCollectionView({
                databaseName: 'sales',
                collectionName: 'orders',
                initialTab: 'tab_indexes',
                activationSource,
            });

            expect(openCollectionViewInternal).toHaveBeenCalledExactlyOnceWith(
                context.actionContext,
                {
                    clusterId: binding.clusterId,
                    clusterDisplayName: 'Test cluster',
                    viewId: 'connectionsView',
                    databaseName: 'sales',
                    collectionName: 'orders',
                    initialTab: 'tab_indexes',
                },
                { origin: binding, signal },
            );
        },
    );

    it('returns unavailable when bound collection opening rejects after the initial guard', async (): Promise<void> => {
        vi.mocked(openCollectionViewInternal).mockRejectedValueOnce(new ConnectionUnavailableError('userDisconnected'));
        const caller = createCallerFactory(clusterDashboardRouter)(createContext());

        await expect(caller.openCollectionView({ databaseName: 'sales', collectionName: 'orders' })).resolves.toEqual({
            unavailable: {
                reason: 'userDisconnected',
                title: 'Connection unavailable',
                detail: 'Close this view.',
            },
        });
        expect(openCollectionViewInternal).toHaveBeenCalledOnce();
    });

    it('opens the shell with the default database', async () => {
        const caller = createCallerFactory(clusterDashboardRouter)(createContext());

        await caller.openShell({ databaseName: 'test' });

        expect(vscode.commands.executeCommand).toHaveBeenCalledWith('vscode-documentdb.command.shell.open.withInput', {
            clusterId: 'cluster-id',
            clusterDisplayName: 'Test cluster',
            databaseName: 'test',
        });
    });

    it('opens the shell on the database currently shown, even from a cluster dashboard', async () => {
        const caller = createCallerFactory(clusterDashboardRouter)(createContext());

        await caller.openShell({ databaseName: 'catalog' });

        expect(vscode.commands.executeCommand).toHaveBeenCalledWith('vscode-documentdb.command.shell.open.withInput', {
            clusterId: 'cluster-id',
            clusterDisplayName: 'Test cluster',
            databaseName: 'catalog',
        });
    });

    it('uses the cluster-level database after navigating back from a database dashboard', async () => {
        const caller = createCallerFactory(clusterDashboardRouter)(createContext(undefined, 'catalog'));

        await caller.openShell({ databaseName: 'test' });

        expect(vscode.commands.executeCommand).toHaveBeenCalledWith('vscode-documentdb.command.shell.open.withInput', {
            clusterId: 'cluster-id',
            clusterDisplayName: 'Test cluster',
            databaseName: 'test',
        });
    });

    it('persists the dashboard-on-connect preference globally', async () => {
        vi.mocked(ClustersClient.getLatchReason).mockReturnValue('userDisconnected');
        const caller = createCallerFactory(clusterDashboardRouter)(createContext());

        await caller.setShowDashboardOnConnect(true);

        expect(mockUpdateGlobalSetting).toHaveBeenCalledWith('documentDB.userInterface.showDashboardOnConnect', true);
    });

    it('does not forward a command when the tree lookup returns under a changed identity', async () => {
        mockResolveClusterNode.mockImplementationOnce(async () => {
            vi.mocked(ClustersClient.getBinding).mockReturnValue({ ...binding, fingerprint: 'replacement' });
            return { id: 'cluster-tree-id' };
        });
        const caller = createCallerFactory(clusterDashboardRouter)(createContext());

        await expect(caller.copyConnectionString()).resolves.toEqual({
            unavailable: {
                reason: 'identityChanged',
                title: 'Connection unavailable',
                detail: 'Close this view.',
            },
        });
        expect(vscode.commands.executeCommand).not.toHaveBeenCalled();
    });

    it('opens connection diagnostics from a disconnected dashboard', async () => {
        const clusterNode = { id: 'cluster-tree-id' };
        mockResolveClusterNode.mockResolvedValue(clusterNode);
        const retiredBinding = { ...binding, clusterId: 'dashboard-diagnose-retired' };
        retireConnectionBindings(retiredBinding.clusterId, retiredBinding.generation, 'userDisconnected');

        await createCallerFactory(clusterDashboardRouter)(
            createContext(undefined, undefined, retiredBinding),
        ).openConnectionDiagnostics();

        expect(vscode.commands.executeCommand).toHaveBeenCalledWith(
            'vscode-documentdb.command.diagnoseConnection',
            clusterNode,
            undefined,
            'clusterDashboard',
        );
    });

    it('runs the existing copy-connection-string command against the resolved cluster node', async () => {
        const clusterNode = { id: 'cluster-tree-id' };
        mockResolveClusterNode.mockResolvedValue(clusterNode);
        const caller = createCallerFactory(clusterDashboardRouter)(createContext());

        await caller.copyConnectionString();

        expect(mockResolveClusterNode).toHaveBeenCalledWith('connectionsView', 'cluster-id');
        expect(vscode.commands.executeCommand).toHaveBeenCalledWith(
            'vscode-documentdb.command.copyConnectionString',
            clusterNode,
        );
    });

    it('runs the existing data-migration command against the resolved cluster node', async () => {
        const clusterNode = { id: 'cluster-tree-id' };
        mockResolveClusterNode.mockResolvedValue(clusterNode);
        const caller = createCallerFactory(clusterDashboardRouter)(createContext());

        await caller.openDataMigration();

        expect(mockResolveClusterNode).toHaveBeenCalledWith('connectionsView', 'cluster-id');
        expect(vscode.commands.executeCommand).toHaveBeenCalledWith(
            'vscode-documentdb.command.accessDataMigrationServices',
            clusterNode,
        );
    });

    it('opens the existing connection diagnostics workflow for the resolved cluster node', async () => {
        const clusterNode = { id: 'cluster-tree-id' };
        mockResolveClusterNode.mockResolvedValue(clusterNode);
        const caller = createCallerFactory(clusterDashboardRouter)(createContext());

        await caller.openConnectionDiagnostics();

        expect(mockResolveClusterNode).toHaveBeenCalledWith('connectionsView', 'cluster-id');
        expect(vscode.commands.executeCommand).toHaveBeenCalledWith(
            'vscode-documentdb.command.diagnoseConnection',
            clusterNode,
            undefined,
            'clusterDashboard',
        );
    });

    it('does not open connection diagnostics when the dashboard connection is no longer available', async () => {
        mockResolveClusterNode.mockResolvedValue(undefined);
        const caller = createCallerFactory(clusterDashboardRouter)(createContext());

        await expect(caller.openConnectionDiagnostics()).rejects.toThrow('missing-namespace-explanation');
        expect(vscode.commands.executeCommand).not.toHaveBeenCalled();
    });

    it('runs the existing create-database command against the resolved cluster node', async () => {
        const clusterNode = { id: 'cluster-tree-id' };
        mockResolveClusterNode.mockResolvedValue(clusterNode);
        const onNamespaceBusy = vi.fn(async () => undefined);
        vi.mocked(vscode.commands.executeCommand).mockImplementationOnce(async (_command, ...args: unknown[]) => {
            const options = args[2] as { onNameResolved: (name: string) => Promise<void> };
            await options.onNameResolved('new-database');
            return 'new-database';
        });
        const caller = createCallerFactory(clusterDashboardRouter)(createContext(onNamespaceBusy));

        await caller.createDatabase({ activationSource: 'emptyState' });

        expect(mockResolveClusterNode).toHaveBeenCalledWith('connectionsView', 'cluster-id');
        expect(vscode.commands.executeCommand).toHaveBeenCalledWith(
            'vscode-documentdb.command.createDatabase',
            clusterNode,
            null,
            expect.objectContaining({
                source: 'webview;clusterDashboard',
                activationSource: 'clusterDashboard:emptyState',
                binding: createContext().binding,
                onNameResolved: expect.any(Function),
            }),
        );
        expect(onNamespaceBusy).toHaveBeenCalledWith('new-database', undefined, true);
    });

    it('records which dashboard control asked for the database, and whether a name was confirmed', async () => {
        mockResolveClusterNode.mockResolvedValue({ id: 'cluster-tree-id' });
        const context = createContext();
        const caller = createCallerFactory(clusterDashboardRouter)(context);

        // The wizard swallows its own cancellation, so a resolved command with no name is the
        // shape of an abandoned dialog rather than a create.
        await caller.createDatabase({ activationSource: 'inventoryToolbar' });

        expect(context.actionContext.telemetry.properties).toMatchObject({
            activationSource: 'clusterDashboard:inventoryToolbar',
            dashboardSessionId: 'dashboard-session',
            viewId: 'connectionsView',
            nameConfirmed: 'false',
        });
    });

    it('runs the existing create-collection command against the resolved database node', async () => {
        const databaseNode = { id: 'cluster-tree-id/database' };
        mockResolveNamespaceNode.mockResolvedValue(databaseNode);
        const onNamespaceBusy = vi.fn(async () => undefined);
        vi.mocked(vscode.commands.executeCommand).mockImplementationOnce(async (_command, ...args: unknown[]) => {
            const options = args[2] as { onNameResolved: (name: string) => Promise<void> };
            await options.onNameResolved('new-collection');
        });
        const caller = createCallerFactory(clusterDashboardRouter)(createContext(onNamespaceBusy));

        await caller.createCollection({ databaseName: 'database', activationSource: 'inventoryToolbar' });

        expect(mockResolveNamespaceNode).toHaveBeenCalledWith('connectionsView', 'cluster-id', 'database');
        expect(vscode.commands.executeCommand).toHaveBeenCalledWith(
            'vscode-documentdb.command.createCollection',
            databaseNode,
            null,
            expect.objectContaining({
                source: 'webview;clusterDashboard',
                activationSource: 'clusterDashboard:inventoryToolbar',
                binding: createContext().binding,
                onNameResolved: expect.any(Function),
            }),
        );
        expect(onNamespaceBusy).toHaveBeenCalledWith('database', 'new-collection', true);
    });
});

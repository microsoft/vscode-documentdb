/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import { ClustersClient } from '../../../documentdb/ClustersClient';
import { retireConnectionBindings } from '../../../documentdb/connectionBindingRetirement';
import { ConnectionUnavailableError } from '../../../documentdb/ConnectionUnavailableError';
import { DocumentViewMode } from '../../../documentdb/DocumentViewMode';
import { API } from '../../../DocumentDBExperiences';
import { createCallerFactory } from '../../_integration/trpc';
import { collectionsViewRouter, type RouterContext } from './collectionViewRouter';

const mocks = vi.hoisted(() => ({
    getBinding: vi.fn(),
    getEpoch: vi.fn(),
    assertCurrent: vi.fn(),
    runFindQueryWithCache: vi.fn(),
    getSession: vi.fn(),
    findCollection: vi.fn(),
    updateGlobalState: vi.fn(),
}));

vi.mock('@microsoft/vscode-azext-utils', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@microsoft/vscode-azext-utils')>()),
    callWithTelemetryAndErrorHandling: vi.fn(async (): Promise<void> => {}),
}));
vi.mock('../../../documentdb/ClusterSession', () => ({
    ClusterSession: {
        getSession: mocks.getSession,
    },
}));
vi.mock('../../../extensionVariables', () => ({
    ext: {
        context: { globalState: { update: mocks.updateGlobalState } },
        connectionsBranchDataProvider: { findCollectionByClusterId: mocks.findCollection },
        discoveryBranchDataProvider: { findCollectionByClusterId: vi.fn() },
        azureResourcesVCoreBranchDataProvider: { findCollectionByClusterId: vi.fn() },
        azureResourcesRUBranchDataProvider: { findCollectionByClusterId: vi.fn() },
        outputChannel: { appendLog: vi.fn(), error: vi.fn(), trace: vi.fn(), warn: vi.fn() },
    },
}));
vi.mock('../../_integration/trpc', async () => {
    const { initWebviewTrpc } = await import('@microsoft/vscode-ext-webview');
    const { createCallerFactory, publicProcedure, router, mergeRouters } = initWebviewTrpc();
    return {
        createCallerFactory,
        mergeRouters,
        publicProcedure,
        publicProcedureWithTelemetry: publicProcedure,
        router,
    };
});

const binding = { clusterId: 'cluster', fingerprint: 'host-only-fingerprint', generation: 1 };
const describeUnavailable = vi.fn((reason: ConnectionUnavailableError['reason']) => ({
    unavailable: { reason, title: 'Connection unavailable', detail: 'Close this view.', action: 'close' as const },
}));
const callCollectionView = createCallerFactory(collectionsViewRouter);

function createCaller(sessionId = 'session', clusterId = binding.clusterId): ReturnType<typeof callCollectionView> {
    const context: RouterContext = {
        dbExperience: API.DocumentDB,
        webviewName: 'collectionView',
        sessionId,
        clusterId,
        clusterDisplayName: 'Cluster',
        viewId: 'connectionsView',
        databaseName: 'database',
        collectionName: 'collection',
        describeUnavailable,
        recoverUnavailable: vi.fn(),
    };
    return callCollectionView(context);
}

beforeEach((): void => {
    vi.resetAllMocks();
    describeUnavailable.mockImplementation((reason: ConnectionUnavailableError['reason']) => ({
        unavailable: { reason, title: 'Connection unavailable', detail: 'Close this view.', action: 'close' as const },
    }));
    mocks.getBinding.mockReturnValue(binding);
    mocks.getEpoch.mockReturnValue(1);
    mocks.getSession.mockReturnValue({
        getBinding: mocks.getBinding,
        getEpoch: mocks.getEpoch,
        assertCurrent: mocks.assertCurrent,
        runFindQueryWithCache: mocks.runFindQueryWithCache,
    });
    vi.spyOn(vscode.commands, 'executeCommand').mockResolvedValue(undefined);
});

afterEach((): void => {
    vi.restoreAllMocks();
});

it('returns structured unavailability from a Collection View query', async (): Promise<void> => {
    mocks.runFindQueryWithCache.mockRejectedValueOnce(new ConnectionUnavailableError('credentialsRejected'));

    await expect(
        createCaller().runFindQuery({
            filter: '{}',
            pageNumber: 1,
            pageSize: 50,
            executionIntent: 'initial',
        }),
    ).resolves.toEqual({
        unavailable: {
            reason: 'credentialsRejected',
            title: 'Connection unavailable',
            detail: 'Close this view.',
            action: 'close',
        },
    });
    expect(mocks.runFindQueryWithCache).toHaveBeenCalledOnce();
});

it('persists the selected document view without resolving a connection', async (): Promise<void> => {
    await createCaller().setCollectionDocumentView(DocumentViewMode.TREE);

    expect(mocks.updateGlobalState).toHaveBeenCalledWith(expect.any(String), DocumentViewMode.TREE);
    expect(mocks.getBinding).not.toHaveBeenCalled();
});

it('captures the transfer binding before asynchronous collection lookup', async (): Promise<void> => {
    let releaseLookup: ((node: unknown) => void) | undefined;
    mocks.findCollection.mockReturnValueOnce(
        new Promise<unknown>((resolve) => {
            releaseLookup = resolve;
        }),
    );
    const request = createCaller().exportDocuments({ filter: '{}' });
    await vi.waitFor(() => expect(mocks.findCollection).toHaveBeenCalledOnce());
    mocks.getBinding.mockReturnValue({ ...binding, fingerprint: 'identity-b', generation: 2 });
    releaseLookup?.({ id: 'collection-node' });
    await request;

    expect(vscode.commands.executeCommand).toHaveBeenCalledWith(
        'vscode-documentdb.command.internal.exportDocuments',
        { id: 'collection-node' },
        {
            queryParams: {
                filter: '{}',
                project: undefined,
                sort: undefined,
                skip: undefined,
                limit: undefined,
            },
            source: 'webview;collectionView',
            binding,
        },
    );
});

it.each(['userDisconnected', 'connectionRemoved', 'credentialsChanged'] as const)(
    'preserves the old Collection query and blocks its RPC after %s; a fresh session queries once',
    async (reason): Promise<void> => {
        const { ClusterSession } = await vi.importActual<typeof import('../../../documentdb/ClusterSession')>(
            '../../../documentdb/ClusterSession',
        );
        const old = { ...binding, clusterId: `collection-ended-${reason}` };
        const fresh = { ...old, generation: 2 };
        const database = vi.fn<ClustersClient['runFindQuery']>().mockResolvedValue([]);
        const client = { binding: old, runFindQuery: database } as unknown as ClustersClient;
        const replacement = { binding: fresh, runFindQuery: database } as unknown as ClustersClient;
        const getClient = vi.spyOn(ClustersClient, 'getClient').mockResolvedValue(client);
        const acquisition = vi.spyOn(
            ClustersClient as unknown as { acquireClient: () => Promise<ClustersClient> },
            'acquireClient',
        ).mockResolvedValue(client);
        const getBinding = vi.spyOn(ClustersClient, 'getBinding').mockReturnValue(old);
        mocks.getSession.mockImplementation((sessionId: string) => ClusterSession.getSession(sessionId));
        const oldId = await ClusterSession.initNewSession(old.clusterId);
        let freshId: string | undefined;
        try {
            const snapshot = createCaller(oldId, old.clusterId);
            const query = {
                filter: '{"field":"snapshot"}',
                pageNumber: 1,
                pageSize: 50,
                executionIntent: 'refresh' as const,
            };
            await expect(snapshot.runFindQuery(query)).resolves.toEqual({ documentCount: 0 });
            expect(database).toHaveBeenCalledOnce();
            retireConnectionBindings(old.clusterId, old.generation, reason);
            getBinding.mockReturnValue(fresh);
            getClient.mockResolvedValue(replacement);
            acquisition.mockResolvedValue(replacement);
            freshId = await ClusterSession.initNewSession(old.clusterId);
            acquisition.mockClear();
            database.mockClear();

            await expect(snapshot.runFindQuery({ ...query, filter: '{"field":"new"}' })).resolves.toMatchObject({
                unavailable: { reason },
            });
            await expect(snapshot.getFieldCompletionData()).resolves.toMatchObject({ unavailable: { reason } });
            expect(acquisition).not.toHaveBeenCalled();
            expect(database).not.toHaveBeenCalled();
            expect(ClusterSession.getSession(oldId).getCurrentFindQueryParams().filter).toBe(query.filter);

            await expect(createCaller(freshId, old.clusterId).runFindQuery(query)).resolves.toEqual({
                documentCount: 0,
            });
            expect(acquisition).toHaveBeenCalledOnce();
            expect(database).toHaveBeenCalledOnce();
        } finally {
            ClusterSession.closeSession(oldId);
            if (freshId) {
                ClusterSession.closeSession(freshId);
            }
        }
    },
);

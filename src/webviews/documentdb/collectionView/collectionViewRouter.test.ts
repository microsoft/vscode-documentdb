/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    callWithTelemetryAndErrorHandling,
    createTestActionContext,
    UserCancelledError,
    type IActionContext,
} from '@microsoft/vscode-azext-utils';
import { createTextDocument } from 'jest-mock-vscode';
import { MongoServerError } from 'mongodb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import {
    newPlaygroundWithContent,
    type NewPlaygroundWithContentParams,
} from '../../../commands/playground/newPlayground';
import { AuthMethodId } from '../../../documentdb/auth/AuthMethodId';
import { ClustersClient } from '../../../documentdb/ClustersClient';
import type * as ClusterSessionModule from '../../../documentdb/ClusterSession';
import { getRetiredBindingReason, retireConnectionBindings } from '../../../documentdb/connectionBindingRetirement';
import { classifyConnectionFailure } from '../../../documentdb/connectionFailures';
import { ConnectionUnavailableError } from '../../../documentdb/ConnectionUnavailableError';
import { DocumentViewMode } from '../../../documentdb/DocumentViewMode';
import { PLAYGROUND_LANGUAGE_ID } from '../../../documentdb/playground/constants';
import { PlaygroundService } from '../../../documentdb/playground/PlaygroundService';
import { API } from '../../../DocumentDBExperiences';
import { CopilotService } from '../../../services/copilotService';
import { createCallerFactory } from '../../_integration/trpc';
import { collectionsViewRouter, type RouterContext } from './collectionViewRouter';

const mocks = vi.hoisted(() => ({
    rpcProperties: vi.fn<(properties: Record<string, string>) => void>(),
    getBinding: vi.fn(),
    getEpoch: vi.fn(),
    assertCurrent: vi.fn(),
    runFindQueryWithCache: vi.fn(),
    getSession: vi.fn(),
    findCollection: vi.fn(),
    updateGlobalState: vi.fn(),
    generationAvailable: vi.fn(),
    generationSend: vi.fn(),
    generationTemplate: vi.fn(),
    generationErrorNotice: vi.fn(),
}));

vi.mock('../../../services/copilotService', () => ({
    CopilotService: { isAvailable: mocks.generationAvailable, sendMessage: mocks.generationSend },
}));
vi.mock('../../../services/promptTemplateService', () => ({
    PromptTemplateService: { getQueryGenerationPromptTemplate: mocks.generationTemplate },
}));
vi.mock('vscode', async (importOriginal) => ({
    ...(await importOriginal<typeof vscode>()),
    LanguageModelChatMessage: { User: vi.fn((content: string) => ({ role: 1, content })) },
}));
vi.mock('@microsoft/vscode-azext-utils', async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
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
        publicProcedureWithTelemetry: publicProcedure.use(async ({ next }) => {
            const properties: Record<string, string> = {};
            const result = await next({ ctx: { actionContext: { telemetry: { properties } } } });
            mocks.rpcProperties(properties);
            return result;
        }),
        router,
    };
});

const binding = { clusterId: 'cluster', fingerprint: 'host-only-fingerprint', generation: 1 };
const describeUnavailable = vi.fn((reason: ConnectionUnavailableError['reason']) => ({
    unavailable: { reason, title: 'Connection unavailable', detail: 'Close this view.' },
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
        closeView: vi.fn(),
    };
    return callCollectionView(context);
}

beforeEach((): void => {
    vi.resetAllMocks();
    describeUnavailable.mockImplementation((reason: ConnectionUnavailableError['reason']) => ({
        unavailable: { reason, title: 'Connection unavailable', detail: 'Close this view.' },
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

it('asks only the calling tab to restore a failed Find page', async (): Promise<void> => {
    const pageId = 'c0f1e4f0-d5f8-4a46-8896-b09f8fcded5a';
    const restoreFailedFindPage = vi.fn(() => true);
    mocks.getSession.mockReturnValueOnce({ assertAvailable: vi.fn(), restoreFailedFindPage });
    await expect(createCaller('nested-tab').restoreFailedFindPage(pageId)).resolves.toBe(true);
    expect(mocks.getSession).toHaveBeenCalledExactlyOnceWith('nested-tab');
    expect(restoreFailedFindPage).toHaveBeenCalledExactlyOnceWith(pageId);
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
        },
    });
    expect(mocks.runFindQueryWithCache).toHaveBeenCalledOnce();
    expect(mocks.rpcProperties).toHaveBeenLastCalledWith({ collectionSessionId: 'session' });
});

it('links first-page reads in the same tab, not pagination or reads in a different tab', async (): Promise<void> => {
    mocks.runFindQueryWithCache.mockResolvedValue(0);
    const query = { filter: '{}', pageNumber: 1, pageSize: 50, executionIntent: 'refresh' } as const;
    await createCaller('old-tab').runFindQuery(query);
    await createCaller('old-tab').runFindQuery({ ...query, executionIntent: 'pagination' });
    await createCaller('old-tab').runFindQuery({ ...query, pageNumber: 2, limit: 1 });
    await createCaller('new-tab').runFindQuery(query);
    expect(mocks.rpcProperties.mock.calls).toEqual([
        [{ collectionSessionId: 'old-tab' }],
        [{}],
        [{}],
        [{ collectionSessionId: 'new-tab' }],
    ]);
});

it('persists the selected document view without resolving a connection', async (): Promise<void> => {
    await createCaller().setCollectionDocumentView(DocumentViewMode.TREE);

    expect(mocks.updateGlobalState).toHaveBeenCalledWith(expect.any(String), DocumentViewMode.TREE);
    expect(mocks.getBinding).not.toHaveBeenCalled();
});

it('closes a retired view without resolving a connection', async (): Promise<void> => {
    const closeView = vi.fn();
    const retiredBinding = { ...binding, clusterId: 'collection-close-retired' };
    const context: RouterContext = {
        dbExperience: API.DocumentDB,
        webviewName: 'collectionView',
        sessionId: 'session',
        clusterId: retiredBinding.clusterId,
        clusterDisplayName: 'Cluster',
        viewId: 'connectionsView',
        databaseName: 'database',
        collectionName: 'collection',
        describeUnavailable,
        closeView,
    };
    retireConnectionBindings(retiredBinding.clusterId, retiredBinding.generation);

    await callCollectionView(context).closeView();

    expect(closeView).toHaveBeenCalledOnce();
    expect(mocks.getBinding).not.toHaveBeenCalled();
    expect(getRetiredBindingReason(retiredBinding)).toBe('sessionEnded');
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

let generationSequence = 0;

async function generationFixture(signal?: AbortSignal): Promise<{
    readonly caller: ReturnType<typeof callCollectionView>;
    readonly origin: typeof binding;
    readonly samples: ReturnType<typeof vi.fn<ClustersClient['getSampleDocuments']>>;
}> {
    const actionContext = await createTestActionContext();
    vi.mocked(callWithTelemetryAndErrorHandling).mockImplementation(
        async <T>(_id: string, callback: (context: IActionContext) => T | PromiseLike<T>): Promise<T | undefined> => {
            try {
                return await callback(actionContext);
            } catch (error) {
                if (!(error instanceof UserCancelledError)) {
                    mocks.generationErrorNotice(error);
                }
                return undefined;
            }
        },
    );
    const origin = { ...binding, clusterId: `collection-generation-${++generationSequence}` };
    const samples = vi.fn<ClustersClient['getSampleDocuments']>().mockResolvedValue([{ active: true }]);
    const client = { binding: origin, getSampleDocuments: samples } as unknown as ClustersClient;
    mocks.getBinding.mockReturnValue(origin);
    vi.spyOn(ClustersClient, 'getBinding').mockReturnValue(origin);
    vi.spyOn(ClustersClient, 'getEpoch').mockReturnValue(1);
    vi.spyOn(ClustersClient, 'resolveBoundClient').mockResolvedValue(client);
    vi.spyOn(ClustersClient, 'reportFailure').mockImplementation(
        (_binding, error) => classifyConnectionFailure(error, AuthMethodId.NativeAuth).kind,
    );
    mocks.generationAvailable.mockResolvedValue(true);
    mocks.generationTemplate.mockResolvedValue('Fake prompt');
    mocks.generationSend.mockResolvedValue({
        text: JSON.stringify({ explanation: 'Generated', command: { filter: '{"active":true}' } }),
        modelId: 'fake-model',
        modelFamily: 'fake-family',
        modelDisplayName: 'Fake model',
        modelVersion: '1',
        durationMs: 1,
    });
    const context: RouterContext = {
        dbExperience: API.DocumentDB,
        webviewName: 'collectionView',
        sessionId: 'generation-session',
        clusterId: origin.clusterId,
        clusterDisplayName: 'Cluster',
        viewId: 'connectionsView',
        databaseName: 'database',
        collectionName: 'collection',
        describeUnavailable,
        closeView: vi.fn(),
        signal,
    };
    return { caller: callCollectionView(context), origin, samples };
}

const generationInput = {
    currentQuery: { filter: '{"draft":true}', project: '{"draft":1}', sort: '{"draft":1}', skip: 5, limit: 10 },
    prompt: 'Find active records',
};

it('generates once with the captured binding and preserves unspecified current query fields', async (): Promise<void> => {
    const { caller, samples } = await generationFixture();

    await expect(caller.generateQuery(generationInput)).resolves.toEqual({
        ...generationInput.currentQuery,
        filter: '{"active":true}',
    });
    expect(mocks.getBinding).toHaveBeenCalledOnce();
    expect(samples).toHaveBeenCalledExactlyOnceWith('database', 'collection', 10);
    expect(mocks.generationSend).toHaveBeenCalledOnce();
    expect(mocks.generationErrorNotice).not.toHaveBeenCalled();
});

it('captures the origin before availability and cancels generation after retirement without replacement samples', async (): Promise<void> => {
    const { caller, origin } = await generationFixture();
    const replacementSamples = vi.fn<ClustersClient['getSampleDocuments']>().mockResolvedValue([]);
    let releaseAvailability!: (available: boolean) => void;
    mocks.generationAvailable.mockReturnValueOnce(
        new Promise<boolean>((resolve): void => {
            releaseAvailability = resolve;
        }),
    );
    const pending = caller.generateQuery(generationInput);
    await vi.waitFor(() => expect(mocks.generationAvailable).toHaveBeenCalledOnce());
    expect(mocks.getBinding).toHaveBeenCalledOnce();
    retireConnectionBindings(origin.clusterId, origin.generation);
    const replacement = { ...origin, fingerprint: 'replacement', generation: 2 };
    mocks.getBinding.mockReturnValue(replacement);
    vi.mocked(ClustersClient.getBinding).mockReturnValue(replacement);
    vi.mocked(ClustersClient.resolveBoundClient).mockResolvedValue({
        binding: replacement,
        getSampleDocuments: replacementSamples,
    } as unknown as ClustersClient);
    releaseAvailability(true);

    await expect(pending).rejects.toMatchObject({ cause: expect.any(UserCancelledError) });
    expect(ClustersClient.resolveBoundClient).not.toHaveBeenCalled();
    expect(replacementSamples).not.toHaveBeenCalled();
    expect(mocks.generationSend).not.toHaveBeenCalled();
    expect(mocks.generationErrorNotice).not.toHaveBeenCalled();
});

it('propagates request cancellation through generation without a generic failure or fallback', async (): Promise<void> => {
    const controller = new AbortController();
    const { caller, samples } = await generationFixture(controller.signal);
    let releaseAvailability!: (available: boolean) => void;
    mocks.generationAvailable.mockReturnValueOnce(
        new Promise<boolean>((resolve): void => {
            releaseAvailability = resolve;
        }),
    );
    const pending = caller.generateQuery(generationInput);
    await vi.waitFor(() => expect(mocks.generationAvailable).toHaveBeenCalledOnce());
    controller.abort();
    releaseAvailability(true);

    await expect(pending).rejects.toMatchObject({ cause: expect.any(UserCancelledError) });
    expect(samples).not.toHaveBeenCalled();
    expect(mocks.generationSend).not.toHaveBeenCalled();
    expect(mocks.generationErrorNotice).not.toHaveBeenCalled();
});

it('returns described authentication unavailability before the telemetry wrapper can swallow it', async (): Promise<void> => {
    const { caller, origin, samples } = await generationFixture();
    const cause = new MongoServerError({ message: 'Synthetic authentication failure', code: 18 });
    samples.mockRejectedValueOnce(cause);

    await expect(caller.generateQuery(generationInput)).resolves.toEqual({
        unavailable: {
            reason: 'credentialsRejected',
            title: 'Connection unavailable',
            detail: 'Close this view.',
        },
    });
    expect(ClustersClient.reportFailure).toHaveBeenCalledWith(origin, expect.objectContaining({ cause }));
    expect(describeUnavailable).toHaveBeenCalledExactlyOnceWith('credentialsRejected');
    expect(mocks.generationSend).not.toHaveBeenCalled();
    expect(mocks.generationErrorNotice).not.toHaveBeenCalled();
});

it('passes both host retirement and request cancellation to the model service', async (): Promise<void> => {
    const controller = new AbortController();
    const { caller, origin } = await generationFixture(controller.signal);
    await caller.generateQuery(generationInput);
    const options = vi.mocked(CopilotService.sendMessage).mock.calls[0][1];
    expect(options?.signal?.aborted).toBe(false);
    retireConnectionBindings(origin.clusterId, origin.generation);
    expect(options?.signal?.aborted).toBe(true);

    const next = await generationFixture(controller.signal);
    await next.caller.generateQuery(generationInput);
    const nextOptions = vi.mocked(CopilotService.sendMessage).mock.calls[1][1];
    expect(nextOptions?.signal?.aborted).toBe(false);
    controller.abort();
    expect(nextOptions?.signal?.aborted).toBe(true);
});

describe('Collection View Playground handoff effects', () => {
    let sequence = 0;
    let service: PlaygroundService;
    let document: vscode.TextDocument;
    let origin: typeof binding;
    let actionContext: IActionContext;
    const identity = {
        kind: 'entra',
        providerId: 'microsoft',
        accountId: 'original-account',
        accountLabel: 'Original account',
        tenantId: 'tenant',
    } as const;

    beforeEach(async (): Promise<void> => {
        actionContext = await createTestActionContext();
        origin = { ...binding, clusterId: `collection-playground-${++sequence}` };
        const uri = vscode.Uri.parse(`untitled:collection-handoff-${sequence}.documentdb.js`);
        document = createTextDocument(uri, "db.getCollection('collection').find({})", PLAYGROUND_LANGUAGE_ID);
        vi.spyOn(vscode.Uri, 'file').mockReturnValue(uri);
        vi.spyOn(vscode.workspace, 'applyEdit').mockClear().mockResolvedValue(true);
        vi.spyOn(vscode.workspace, 'openTextDocument').mockClear().mockResolvedValue(document);
        vi.spyOn(vscode.window, 'showTextDocument')
            .mockClear()
            .mockResolvedValue({ document } as vscode.TextEditor);
        vi.spyOn(vscode.window, 'showWarningMessage').mockClear().mockResolvedValue(undefined);
        vi.spyOn(ClustersClient, 'getBinding').mockReturnValue(origin);
        vi.spyOn(ClustersClient, 'getLastVerifiedIdentity').mockReturnValue(identity);
        mocks.getBinding.mockReturnValue(origin);
        mocks.getSession.mockReturnValue({
            getBinding: mocks.getBinding,
            getEpoch: mocks.getEpoch,
            assertCurrent: mocks.assertCurrent,
            getClient: vi.fn().mockResolvedValue(undefined),
        });
        service = PlaygroundService.getInstance();
        vi.spyOn(service, 'setConnectionFromHost');
        vi.mocked(vscode.commands.executeCommand)
            .mockClear()
            .mockImplementation(async (_command, ...args) => {
                await newPlaygroundWithContent(actionContext, args[0] as NewPlaygroundWithContentParams);
                return undefined;
            });
    });

    afterEach((): void => {
        service.dispose();
    });

    it.each([
        ['open', 'different'],
        ['show', 'same'],
        ['show', 'disconnect'],
        ['show', 'live'],
    ] as const)(
        'fences the actual Playground binding when %s pauses across %s replacement',
        async (boundary, replacement): Promise<void> => {
            let release!: () => void;
            const pause = new Promise<void>((resolve): void => {
                release = resolve;
            });
            if (boundary === 'open') {
                vi.mocked(vscode.workspace.openTextDocument).mockImplementationOnce(async () => {
                    await pause;
                    return document;
                });
            } else {
                vi.mocked(vscode.window.showTextDocument).mockImplementationOnce(async () => {
                    await pause;
                    return { document } as vscode.TextEditor;
                });
            }
            const context: RouterContext & { actionContext: IActionContext } = {
                dbExperience: API.DocumentDB,
                webviewName: 'collectionView',
                sessionId: 'handoff-session',
                clusterId: origin.clusterId,
                clusterDisplayName: 'Cluster',
                viewId: 'connectionsView',
                databaseName: 'database',
                collectionName: 'collection',
                describeUnavailable,
                closeView: vi.fn(),
                actionContext,
            };
            const pending = callCollectionView(context).openQueryInPlayground({ filter: '{"draft":true}' });
            await vi.waitFor(() =>
                expect(
                    boundary === 'open' ? vscode.workspace.openTextDocument : vscode.window.showTextDocument,
                ).toHaveBeenCalledOnce(),
            );
            if (replacement !== 'live') {
                retireConnectionBindings(origin.clusterId, origin.generation);
            }
            vi.mocked(ClustersClient.getBinding).mockReturnValue(
                replacement === 'disconnect'
                    ? undefined
                    : {
                          ...origin,
                          fingerprint: replacement === 'different' ? 'replacement' : origin.fingerprint,
                          generation: 2,
                      },
            );
            release();
            await pending;

            if (replacement === 'live') {
                expect(service.setConnectionFromHost).toHaveBeenCalledOnce();
                expect(service.getConnection(document.uri)).toMatchObject({
                    fingerprint: origin.fingerprint,
                    entraIdentity: identity,
                });
            } else {
                expect(service.setConnectionFromHost).not.toHaveBeenCalled();
                expect(service.getConnection(document.uri)).toBeUndefined();
            }
            expect(vscode.window.showTextDocument).toHaveBeenCalledWith(document, { preview: true });
            expect(vscode.commands.executeCommand).toHaveBeenCalledOnce();
        },
    );
});

it('preserves the old Collection query and blocks its retired RPC; a fresh session queries once', async (): Promise<void> => {
    const { ClusterSession } = await vi.importActual<typeof ClusterSessionModule>('../../../documentdb/ClusterSession');
    const old = { ...binding, clusterId: 'collection-ended' };
    const fresh = { ...old, generation: 2 };
    const database = vi.fn<ClustersClient['runFindQuery']>().mockResolvedValue([]);
    const client = { binding: old, runFindQuery: database } as unknown as ClustersClient;
    const replacement = { binding: fresh, runFindQuery: database } as unknown as ClustersClient;
    const getClient = vi.spyOn(ClustersClient, 'getClient').mockResolvedValue(client);
    const acquisition = vi
        .spyOn(ClustersClient as unknown as { acquireClient: () => Promise<ClustersClient> }, 'acquireClient')
        .mockResolvedValue(client);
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
        retireConnectionBindings(old.clusterId, old.generation);
        getBinding.mockReturnValue(fresh);
        getClient.mockResolvedValue(replacement);
        acquisition.mockResolvedValue(replacement);
        freshId = await ClusterSession.initNewSession(old.clusterId);
        acquisition.mockClear();
        database.mockClear();

        await expect(snapshot.runFindQuery({ ...query, filter: '{"field":"new"}' })).resolves.toMatchObject({
            unavailable: { reason: 'sessionEnded' },
        });
        await expect(snapshot.getFieldCompletionData()).resolves.toMatchObject({
            unavailable: { reason: 'sessionEnded' },
        });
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
});

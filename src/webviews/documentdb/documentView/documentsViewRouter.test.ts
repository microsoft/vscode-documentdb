/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { UserCancelledError } from '@microsoft/vscode-azext-utils';
import { EJSON, ObjectId } from 'bson';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ClustersClientModule from '../../../documentdb/ClustersClient';
import { type ClustersClient, type ConnectionBinding } from '../../../documentdb/ClustersClient';
import {
    correctFailedRemovalRetirement,
    getRetiredBindingReason,
    retireConnectionBindings,
} from '../../../documentdb/connectionBindingRetirement';
import { ConnectionUnavailableError } from '../../../documentdb/ConnectionUnavailableError';
import { API } from '../../../DocumentDBExperiences';
import { recordSurveyActivity } from '../../../services/survey/SurveyService';
import { showConfirmationAsInSettings } from '../../../utils/dialogs/showConfirmation';
import { createCallerFactory } from '../../_integration/trpc';
import { documentsViewRouter, type RouterContext } from './documentsViewRouter';

const mocks = vi.hoisted(() => ({
    resolveBoundClient: vi.fn(),
    assertBindingActive: vi.fn(),
    getBinding: vi.fn(),
    getEpoch: vi.fn(),
    getLatchReason: vi.fn(),
    reportFailure: vi.fn(),
}));
vi.mock('../../../documentdb/ClustersClient', () => ({ ClustersClient: mocks }));
vi.mock('../../../documentdb/CredentialCache', () => ({ CredentialCache: { getCredentials: vi.fn() } }));
vi.mock('../../../services/survey/SurveyService', () => ({ recordSurveyActivity: vi.fn() }));
vi.mock('../../../utils/dialogs/showConfirmation', () => ({ showConfirmationAsInSettings: vi.fn() }));
vi.mock('../../_integration/trpc', async () => {
    const { initWebviewTrpc } = await import('@microsoft/vscode-ext-webview');
    const { createCallerFactory, publicProcedure, router } = initWebviewTrpc();
    return { createCallerFactory, publicProcedure, publicProcedureWithTelemetry: publicProcedure, router };
});

const binding = { clusterId: 'cluster', fingerprint: 'host-only-fingerprint', generation: 1 };
const newerBinding = { ...binding, generation: 2 };
const upsertDocument = vi.fn<ClustersClient['upsertDocument']>();
const pointRead = vi.fn<ClustersClient['pointRead']>();
const viewPanelTitleSetter = vi.fn();
const setDirty = vi.fn();
const describeUnavailable = vi.fn((reason: ConnectionUnavailableError['reason']) => ({
    unavailable: { reason, title: 'Connection unavailable', detail: 'Close this view.' },
}));
const closeView = vi.fn();
const id = new ObjectId('000000000000000000000001');
const document = { _id: id, field: 'value' };
const serializedId = EJSON.stringify(id);
const input = { documentContent: EJSON.stringify(document) };

const callDocumentView = createCallerFactory(documentsViewRouter);

function createCaller(signal?: AbortSignal, capturedBinding = binding): ReturnType<typeof callDocumentView> {
    const context: RouterContext = {
        dbExperience: API.DocumentDB,
        webviewName: 'documentView',
        clusterId: capturedBinding.clusterId,
        viewId: 'connectionsView',
        databaseName: 'database',
        collectionName: 'collection',
        documentId: 'id',
        binding: capturedBinding,
        setDirty,
        describeUnavailable,
        closeView,
        signal,
        viewPanelTitleSetter,
    };
    return callDocumentView(context);
}

describe('Document View bound operations', () => {
    afterEach((): void => {
        vi.restoreAllMocks();
    });

    beforeEach(() => {
        vi.resetAllMocks();
        describeUnavailable.mockImplementation((reason: ConnectionUnavailableError['reason']) => ({
            unavailable: {
                reason,
                title: 'Connection unavailable',
                detail: 'Close this view.',
            },
        }));
        mocks.getBinding.mockReturnValue(newerBinding);
        mocks.getEpoch.mockReturnValue(3);
        mocks.resolveBoundClient.mockResolvedValue({ binding: newerBinding, upsertDocument, pointRead });
    });

    it('does not expose the binding through the info procedure', async () => {
        const info = await createCaller().getInfo();
        expect(info).toContain('"clusterId":"cluster"');
        expect(info).not.toContain('binding');
        expect(info).not.toContain(binding.fingerprint);
    });

    it('reports dirty state to its owning panel without resolving a connection', async () => {
        const view = createCaller();
        await view.reportDirty(true);
        await view.reportDirty(false);
        expect(setDirty.mock.calls).toEqual([[true], [false]]);
        expect(mocks.resolveBoundClient).not.toHaveBeenCalled();
    });

    it('closes a retired view without resolving a connection', async () => {
        const retiredBinding = { ...binding, clusterId: 'document-close-retired' };
        retireConnectionBindings(retiredBinding.clusterId, retiredBinding.generation, 'userDisconnected');

        await createCaller(undefined, retiredBinding).closeView();

        expect(closeView).toHaveBeenCalledOnce();
        expect(mocks.resolveBoundClient).not.toHaveBeenCalled();
        expect(getRetiredBindingReason(retiredBinding)).toBe('userDisconnected');
    });

    it('uses the captured identity and preserves the successful save and read shapes', async () => {
        pointRead.mockResolvedValue(document);
        upsertDocument.mockResolvedValue({ documentId: id, document });
        const caller = createCaller();

        expect(await caller.getDocumentById(serializedId)).toBe(EJSON.stringify(document, undefined, 4));
        expect(await caller.saveDocument(input)).toEqual({
            documentId: serializedId,
            documentStringified: EJSON.stringify(document, undefined, 4),
        });
        expect(mocks.resolveBoundClient).toHaveBeenNthCalledWith(2, binding, { trigger: 'documentView' });
        expect(upsertDocument).toHaveBeenCalledExactlyOnceWith('database', 'collection', serializedId, document);
        expect(viewPanelTitleSetter).toHaveBeenCalledWith(`database/collection/${serializedId}`);
        expect(showConfirmationAsInSettings).toHaveBeenCalledOnce();
    });

    it('drops a save reply after a same-identity reconnect without replay or host updates', async () => {
        upsertDocument.mockImplementationOnce(async () => {
            mocks.getEpoch.mockReturnValue(4);
            return { documentId: id, document };
        });

        await expect(createCaller().saveDocument(input)).rejects.toMatchObject({
            cause: expect.any(UserCancelledError),
        });
        expect(upsertDocument).toHaveBeenCalledOnce();
        expect(viewPanelTitleSetter).not.toHaveBeenCalled();
        expect(showConfirmationAsInSettings).not.toHaveBeenCalled();
        expect(recordSurveyActivity).not.toHaveBeenCalled();
    });

    it('rejects a changed identity before calling the driver', async () => {
        const unavailable = new ConnectionUnavailableError('identityChanged');
        mocks.resolveBoundClient.mockRejectedValueOnce(unavailable);
        await expect(createCaller().saveDocument(input)).resolves.toEqual({
            unavailable: {
                reason: 'identityChanged',
                title: 'Connection unavailable',
                detail: 'Close this view.',
            },
        });
        expect(upsertDocument).not.toHaveBeenCalled();
    });

    it('reports a terminal write failure on the generation that ran once', async () => {
        const failure = new Error('test server failure');
        upsertDocument.mockRejectedValueOnce(failure);
        mocks.reportFailure.mockReturnValueOnce('credentialsRejected');

        await expect(createCaller().saveDocument(input)).resolves.toEqual({
            unavailable: {
                reason: 'credentialsRejected',
                title: 'Connection unavailable',
                detail: 'Close this view.',
            },
        });
        expect(mocks.reportFailure).toHaveBeenCalledExactlyOnceWith(newerBinding, failure);
        expect(upsertDocument).toHaveBeenCalledOnce();
        expect(showConfirmationAsInSettings).not.toHaveBeenCalled();
    });

    it('returns structured read unavailability without reclassifying it', async (): Promise<void> => {
        pointRead.mockRejectedValueOnce(new ConnectionUnavailableError('signInRequired'));
        mocks.reportFailure.mockReturnValueOnce('signInRequired');

        await expect(createCaller().getDocumentById(serializedId)).resolves.toEqual({
            unavailable: {
                reason: 'signInRequired',
                title: 'Connection unavailable',
                detail: 'Close this view.',
            },
        });
    });

    it('returns save unavailability before attempting unrelated document validation', async (): Promise<void> => {
        mocks.resolveBoundClient.mockRejectedValueOnce(new ConnectionUnavailableError('userDisconnected'));

        await expect(createCaller().saveDocument({ documentContent: '{"invalid"' })).resolves.toEqual({
            unavailable: {
                reason: 'userDisconnected',
                title: 'Connection unavailable',
                detail: 'Close this view.',
            },
        });
        expect(upsertDocument).not.toHaveBeenCalled();
    });

    it('routes save retries through the preallocated identity so one insert target is reused', async (): Promise<void> => {
        const preallocatedId = '{"$oid":"000000000000000000000099"}';
        upsertDocument.mockResolvedValue({ documentId: id, document });

        await createCaller().saveDocument({
            documentContent: EJSON.stringify({ field: 'value' }),
            documentId: preallocatedId,
        });

        expect(upsertDocument).toHaveBeenCalledExactlyOnceWith('database', 'collection', preallocatedId, {
            field: 'value',
        });
    });

    it('uses the empty sentinel when adding a document without an _id or preallocated identity', async () => {
        upsertDocument.mockResolvedValue({ documentId: id, document });

        await createCaller().saveDocument({ documentContent: EJSON.stringify({ field: 'value' }) });

        expect(upsertDocument.mock.calls[0][2]).toBe('');
    });

    it.each([
        ['zero', 0],
        ['false', false],
        ['empty string', ''],
        ['null', null],
    ])('preserves a falsy %s _id instead of the preallocated identity', async (_label, falsyId) => {
        // The driver types _id as ObjectId by default; DocumentDB accepts any non-array BSON value.
        upsertDocument.mockResolvedValue({
            documentId: falsyId,
            document: { _id: falsyId, field: 'value' },
        } as unknown as Awaited<ReturnType<ClustersClient['upsertDocument']>>);

        const result = await createCaller().saveDocument({
            documentContent: EJSON.stringify({ _id: falsyId, field: 'value' }),
            documentId: '{"$oid":"000000000000000000000099"}',
        });

        expect(upsertDocument).toHaveBeenCalledOnce();
        expect(upsertDocument.mock.calls[0][2]).toBe(EJSON.stringify(falsyId));
        expect(result).toMatchObject({ documentId: EJSON.stringify(falsyId) });
    });

    it('does not turn a nonterminal write failure into unavailability', async () => {
        const failure = new Error('test write error');
        upsertDocument.mockRejectedValueOnce(failure);
        await expect(createCaller().saveDocument(input)).rejects.toMatchObject({ cause: failure });
        expect(upsertDocument).toHaveBeenCalledOnce();
    });

    it.each(['userDisconnected', 'connectionRemoved', 'credentialsChanged'] as const)(
        'blocks an old Document RPC after %s before acquisition or driver calls; a fresh panel saves once',
        async (reason): Promise<void> => {
            const { ClustersClient: actualClient } = await vi.importActual<typeof ClustersClientModule>(
                '../../../documentdb/ClustersClient',
            );
            const old: ConnectionBinding = { ...binding, clusterId: `document-ended-${reason}` };
            const fresh = { ...old, generation: 2 };
            const acquisition = vi
                .spyOn(actualClient as unknown as { acquireClient: () => Promise<ClustersClient> }, 'acquireClient')
                .mockResolvedValue({ binding: fresh, pointRead, upsertDocument } as unknown as ClustersClient);
            mocks.resolveBoundClient.mockImplementation(actualClient.resolveBoundClient);
            mocks.getBinding.mockReturnValue(fresh);
            const snapshot = createCaller(undefined, old);
            await snapshot.reportDirty(true);
            retireConnectionBindings(old.clusterId, old.generation, reason);

            await expect(snapshot.saveDocument(input)).resolves.toMatchObject({ unavailable: { reason } });
            await expect(snapshot.getDocumentById(serializedId)).resolves.toMatchObject({ unavailable: { reason } });
            expect(acquisition).not.toHaveBeenCalled();
            expect(upsertDocument).not.toHaveBeenCalled();
            expect(pointRead).not.toHaveBeenCalled();
            expect(setDirty).toHaveBeenCalledExactlyOnceWith(true);
            expect(viewPanelTitleSetter).not.toHaveBeenCalled();
            expect(showConfirmationAsInSettings).not.toHaveBeenCalled();

            upsertDocument.mockResolvedValue({ documentId: id, document });
            await expect(createCaller(undefined, fresh).saveDocument(input)).resolves.toMatchObject({
                documentId: serializedId,
            });
            expect(acquisition).toHaveBeenCalledOnce();
            expect(upsertDocument).toHaveBeenCalledOnce();
            expect(showConfirmationAsInSettings).toHaveBeenCalledOnce();
        },
    );

    it('reports a failed Remove as disconnected through an old RPC without acquiring or writing to the replacement', async (): Promise<void> => {
        const { ClustersClient: actualClient } = await vi.importActual<typeof ClustersClientModule>(
            '../../../documentdb/ClustersClient',
        );
        const old = { ...binding, clusterId: 'document-failed-removal' };
        const fresh = { ...old, generation: 2 };
        const acquisition = vi
            .spyOn(actualClient as unknown as { acquireClient: () => Promise<ClustersClient> }, 'acquireClient')
            .mockResolvedValue({ binding: fresh, pointRead, upsertDocument } as unknown as ClustersClient);
        mocks.resolveBoundClient.mockImplementation(actualClient.resolveBoundClient);
        mocks.getBinding.mockReturnValue(fresh);
        const snapshot = createCaller(undefined, old);
        await snapshot.reportDirty(true);
        retireConnectionBindings(old.clusterId, old.generation, 'connectionRemoved');
        expect(correctFailedRemovalRetirement(old.clusterId, old.generation)).toBe(true);

        await expect(snapshot.saveDocument(input)).resolves.toMatchObject({
            unavailable: { reason: 'userDisconnected' },
        });
        await expect(snapshot.getDocumentById(serializedId)).resolves.toMatchObject({
            unavailable: { reason: 'userDisconnected' },
        });
        expect(acquisition).not.toHaveBeenCalled();
        expect(upsertDocument).not.toHaveBeenCalled();
        expect(pointRead).not.toHaveBeenCalled();
        expect(setDirty).toHaveBeenCalledExactlyOnceWith(true);
    });

    it('keeps the draft and drops an already-sent save reply when the old lifetime ends without replay', async (): Promise<void> => {
        const old = { ...binding, clusterId: 'document-ended-save-reply' };
        mocks.getBinding.mockReturnValue({ ...old, generation: 2 });
        upsertDocument.mockImplementationOnce(async () => {
            retireConnectionBindings(old.clusterId, old.generation, 'userDisconnected');
            return { documentId: id, document };
        });
        const caller = createCaller(undefined, old);
        await caller.reportDirty(true);
        await expect(caller.saveDocument(input)).resolves.toMatchObject({
            unavailable: { reason: 'userDisconnected' },
        });
        expect(upsertDocument).toHaveBeenCalledOnce();
        expect(setDirty).toHaveBeenCalledExactlyOnceWith(true);
        expect(viewPanelTitleSetter).not.toHaveBeenCalled();
        expect(showConfirmationAsInSettings).not.toHaveBeenCalled();
    });
});

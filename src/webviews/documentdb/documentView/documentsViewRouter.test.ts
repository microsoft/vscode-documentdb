/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { UserCancelledError } from '@microsoft/vscode-azext-utils';
import { Double, EJSON, Long, ObjectId } from 'bson';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import type * as ClustersClientModule from '../../../documentdb/ClustersClient';
import { type ClustersClient, type ConnectionBinding } from '../../../documentdb/ClustersClient';
import {
    getRetiredBindingReason,
    isLatestRetirement,
    retireConnectionBindings,
} from '../../../documentdb/connectionBindingRetirement';
import { ConnectionUnavailableError } from '../../../documentdb/ConnectionUnavailableError';
import { DocumentEditRefusedError } from '../../../documentdb/DocumentEditRefusedError';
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
const insertDocument = vi.fn<ClustersClient['insertDocument']>();
const upsertDocument = vi.fn<ClustersClient['upsertDocument']>();
const pointRead = vi.fn<ClustersClient['pointRead']>();
const hasOtherDocumentWithId = vi.fn<ClustersClient['hasOtherDocumentWithId']>();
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

function createCallerContext(signal?: AbortSignal, capturedBinding = binding): RouterContext {
    return {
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
}

function createCaller(signal?: AbortSignal, capturedBinding = binding): ReturnType<typeof callDocumentView> {
    return callDocumentView(createCallerContext(signal, capturedBinding));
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
        mocks.resolveBoundClient.mockResolvedValue({
            binding: newerBinding,
            insertDocument,
            upsertDocument,
            pointRead,
            hasOtherDocumentWithId,
        });
        hasOtherDocumentWithId.mockResolvedValue(false);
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
        retireConnectionBindings(retiredBinding.clusterId, retiredBinding.generation);

        await createCaller(undefined, retiredBinding).closeView();

        expect(closeView).toHaveBeenCalledOnce();
        expect(mocks.resolveBoundClient).not.toHaveBeenCalled();
        expect(getRetiredBindingReason(retiredBinding)).toBe('sessionEnded');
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
        expect(viewPanelTitleSetter).toHaveBeenCalledWith('database/collection/000000000000000000000001');
        expect(showConfirmationAsInSettings).toHaveBeenCalledOnce();
    });

    it.each([
        [
            'large Double',
            1000000000000000128,
            new Double(1000000000000000128),
            '{"$numberDouble":"1000000000000000128.0"}',
        ],
        ['small Long', 5, Long.fromNumber(5), '{"$numberLong":"5"}'],
    ])(
        'uses the reread %s _id for the save response and panel title',
        async (_label, promotedId, exactId, expectedId) => {
            const rereadDocument = { _id: exactId, field: 'value' };
            upsertDocument.mockResolvedValue({
                documentId: promotedId,
                document: rereadDocument,
            });

            expect(await createCaller().saveDocument(input)).toMatchObject({ documentId: expectedId });
            const expectedTitleId = exactId instanceof Long ? exactId.toString() : String(exactId.value);
            expect(viewPanelTitleSetter).toHaveBeenCalledWith(`database/collection/${expectedTitleId}`);
        },
    );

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

    it.each([
        '{"_id":{"$numberInt":"4294967296"}}',
        '{"_id":9223372036854775808}',
        '{"_id":9007199254740993}',
        '{"_id":1e-500}',
        '{"_id":4503599627370495.75}',
        '{"_id":{"$numberDouble":"1e-500"}}',
        '{"_id":{"$timestamp":{"t":4294967296,"i":1}}}',
        '{"nested":{"$date":"not a date"}}',
        '{"nested":{"$date":{"$numberLong":"9223372036854775807"}}}',
        '{"nested":{"$regularExpression":{"pattern":"a","options":"i","note":"keep"}}}',
        '{"nested":{"$ref":"items","$id":null}}',
        '{"nested":{"$ref":"items","$id":1,"__proto__":{"keep":true}}}',
        '{"nested":{"$undefined":true}}',
        '{"_id":"one","0":"zero"}',
        '{"nested":[{"$numberLong":"-9223372036854775809"}]}',
        '{"nested":{"$numberDouble":"1.0oops"}}',
        '{"nested":{"$numberLong":"5","unit":"kg"}}',
        '{"nested":{"_bsontype":"Code","code":"x","scope":{},"keep":true}}',
        '{"$numberLong":"5"}',
    ])('rejects lossy editor input without issuing a write: %s', async (documentContent) => {
        await expect(createCaller().saveDocument({ documentContent })).rejects.toThrow();
        expect(upsertDocument).not.toHaveBeenCalled();
        expect(showConfirmationAsInSettings).not.toHaveBeenCalled();
    });

    it.each([
        ['confirmed', 'Overwrite', true],
        ['declined', undefined, false],
    ])(
        'asks before an edited _id replaces another existing document (%s)',
        async (_label, choice, written): Promise<void> => {
            const otherId = '{"$oid":"000000000000000000000002"}';
            hasOtherDocumentWithId.mockResolvedValueOnce(true);
            vi.mocked(vscode.window.showWarningMessage).mockResolvedValueOnce(choice as never);
            upsertDocument.mockResolvedValue({ documentId: id, document });

            const result = await createCaller().saveDocument({
                documentContent: `{"_id":${otherId},"field":"value"}`,
                documentId: serializedId,
            });

            expect(hasOtherDocumentWithId).toHaveBeenCalledExactlyOnceWith(
                'database',
                'collection',
                otherId,
                serializedId,
            );
            expect(vscode.window.showWarningMessage).toHaveBeenCalledOnce();
            if (written) {
                expect(upsertDocument).toHaveBeenCalledOnce();
            } else {
                expect(result).toEqual({ overwriteDeclined: true });
                expect(upsertDocument).not.toHaveBeenCalled();
                expect(showConfirmationAsInSettings).not.toHaveBeenCalled();
            }
        },
    );

    it.each([
        ['an unchanged _id', serializedId, false],
        ['an edited _id that no other document uses', '{"$oid":"000000000000000000000002"}', true],
    ])('saves %s without asking', async (_label, editorId, checked): Promise<void> => {
        upsertDocument.mockResolvedValue({ documentId: id, document });

        await createCaller().saveDocument({
            documentContent: `{"_id":${editorId},"field":"value"}`,
            documentId: serializedId,
        });

        expect(hasOtherDocumentWithId).toHaveBeenCalledTimes(checked ? 1 : 0);
        expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();
        expect(upsertDocument).toHaveBeenCalledOnce();
    });

    it('records the refusal reason in telemetry for refused reads and saves', async () => {
        const properties: Record<string, string | undefined> = {};
        const caller = callDocumentView({
            ...createCallerContext(),
            actionContext: { telemetry: { properties, measurements: {} } },
        } as RouterContext);

        await expect(caller.saveDocument({ documentContent: '{"_id":9007199254740993}' })).rejects.toThrow();
        expect(properties.refusalReason).toBe('unsafePlainNumber');

        pointRead.mockRejectedValueOnce(new DocumentEditRefusedError('storedBsonChangesOnDecode', 'refused'));
        await expect(caller.getDocumentById(serializedId)).rejects.toThrow('refused');
        expect(properties.refusalReason).toBe('storedBsonChangesOnDecode');
    });

    it.each([0, false, '', null, 'existing'])(
        'rejects a duplicate Add ID %j without offering replacement',
        async (value) => {
            insertDocument.mockRejectedValueOnce(new Error('E11000 duplicate key'));
            await expect(
                createCaller().saveDocument({
                    isNew: true,
                    documentId: serializedId,
                    documentContent: EJSON.stringify({ _id: value, field: 'changed' }),
                }),
            ).rejects.toThrow('E11000');
            expect(insertDocument.mock.calls[0][2]).toBe(EJSON.stringify(value, { relaxed: false }));
            expect(upsertDocument).not.toHaveBeenCalled();
            expect(hasOtherDocumentWithId).not.toHaveBeenCalled();
        },
    );

    it('routes save retries through the preallocated identity so one insert target is reused', async (): Promise<void> => {
        const preallocatedId = '{"$oid":"000000000000000000000099"}';
        insertDocument.mockResolvedValue({ documentId: id, document });

        await createCaller().saveDocument({
            isNew: true,
            documentContent: EJSON.stringify({ field: 'value' }),
            documentId: preallocatedId,
        });

        expect(insertDocument).toHaveBeenCalledExactlyOnceWith('database', 'collection', preallocatedId, {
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
        });

        const result = await createCaller().saveDocument({
            documentContent: EJSON.stringify({ _id: falsyId, field: 'value' }),
            documentId: '{"$oid":"000000000000000000000099"}',
        });

        expect(upsertDocument).toHaveBeenCalledOnce();
        expect(upsertDocument.mock.calls[0][2]).toBe(EJSON.stringify(falsyId, { relaxed: false }));
        expect(result).toMatchObject({ documentId: EJSON.stringify(falsyId, { relaxed: false }) });
    });

    it('does not turn a nonterminal write failure into unavailability', async () => {
        const failure = new Error('test write error');
        upsertDocument.mockRejectedValueOnce(failure);
        await expect(createCaller().saveDocument(input)).rejects.toMatchObject({ cause: failure });
        expect(upsertDocument).toHaveBeenCalledOnce();
    });

    it('blocks an old retired Document RPC before acquisition or driver calls; a fresh panel saves once', async (): Promise<void> => {
        const { ClustersClient: actualClient } = await vi.importActual<typeof ClustersClientModule>(
            '../../../documentdb/ClustersClient',
        );
        const old: ConnectionBinding = { ...binding, clusterId: 'document-ended' };
        const fresh = { ...old, generation: 2 };
        const acquisition = vi
            .spyOn(actualClient as unknown as { acquireClient: () => Promise<ClustersClient> }, 'acquireClient')
            .mockResolvedValue({ binding: fresh, pointRead, upsertDocument } as unknown as ClustersClient);
        mocks.resolveBoundClient.mockImplementation(actualClient.resolveBoundClient);
        mocks.getBinding.mockReturnValue(fresh);
        const snapshot = createCaller(undefined, old);
        await snapshot.reportDirty(true);
        retireConnectionBindings(old.clusterId, old.generation);

        await expect(snapshot.saveDocument(input)).resolves.toMatchObject({
            unavailable: { reason: 'sessionEnded' },
        });
        await expect(snapshot.getDocumentById(serializedId)).resolves.toMatchObject({
            unavailable: { reason: 'sessionEnded' },
        });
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
    });

    it('keeps a failed Remove terminal through an old RPC without acquiring or writing to the replacement', async (): Promise<void> => {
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
        retireConnectionBindings(old.clusterId, old.generation);
        expect(isLatestRetirement(old.clusterId, old.generation)).toBe(true);

        await expect(snapshot.saveDocument(input)).resolves.toMatchObject({
            unavailable: { reason: 'sessionEnded' },
        });
        await expect(snapshot.getDocumentById(serializedId)).resolves.toMatchObject({
            unavailable: { reason: 'sessionEnded' },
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
            retireConnectionBindings(old.clusterId, old.generation);
            return { documentId: id, document };
        });
        const caller = createCaller(undefined, old);
        await caller.reportDirty(true);
        await expect(caller.saveDocument(input)).resolves.toMatchObject({
            unavailable: { reason: 'sessionEnded' },
        });
        expect(upsertDocument).toHaveBeenCalledOnce();
        expect(setDirty).toHaveBeenCalledExactlyOnceWith(true);
        expect(viewPanelTitleSetter).not.toHaveBeenCalled();
        expect(showConfirmationAsInSettings).not.toHaveBeenCalled();
    });
});

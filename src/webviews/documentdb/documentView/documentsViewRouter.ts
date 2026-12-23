/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type IActionContext } from '@microsoft/vscode-azext-utils';
import * as l10n from '@vscode/l10n';
import { EJSON } from 'bson';
import { type Document } from 'mongodb';
import * as vscode from 'vscode';
import { z } from 'zod';
import { type ClustersClient, type ConnectionBinding } from '../../../documentdb/ClustersClient';
import { ConnectionUnavailableError } from '../../../documentdb/ConnectionUnavailableError';
import { DocumentEditRefusedError } from '../../../documentdb/DocumentEditRefusedError';
import { stringifyDocumentId } from '../../../documentdb/utils/parseDocumentId';
import { recordSurveyActivity } from '../../../services/survey/SurveyService';
import { showConfirmationAsInSettings } from '../../../utils/dialogs/showConfirmation';
import { type BaseRouterContext } from '../../_integration/appRouter';
import { type ConnectionUnavailableResponse } from '../../_integration/connectionUnavailable';
import {
    publicProcedure,
    publicProcedureWithTelemetry,
    router,
    type RpcEnrichment,
    type WithTelemetry,
} from '../../_integration/trpc';
import { guardBoundViewOperation, runBoundViewOperation } from '../boundViewOperations';
import { parseDocumentFromEditor, stringifyDocumentForEditor } from './documentEjson';
import { formatDocumentIdForTitle } from './formatDocumentIdForTitle';

export type RouterContext = BaseRouterContext & {
    clusterId: string;
    readonly binding: ConnectionBinding;
    readonly setDirty: (dirty: boolean) => void;
    readonly describeUnavailable: (reason: ConnectionUnavailableError['reason']) => ConnectionUnavailableResponse;
    readonly closeView: () => void;
    /**
     * Identifies which tree view this cluster belongs to.
     *
     * Required for finding the correct tree node when the webview needs to interact
     * with the tree. The same Azure Resource ID can appear in multiple views
     * (Discovery, Azure Resources, Workspace), so we need to know which branch
     * data provider to query.
     *
     * @see Views enum for possible values (e.g., 'connectionsView', 'discoveryView')
     */
    viewId: string;
    databaseName: string;
    collectionName: string;
    documentId?: string;

    viewPanelTitleSetter: (title: string) => void;
};

type UpsertResult = Awaited<ReturnType<ClustersClient['upsertDocument']>>;
type SaveTelemetry = IActionContext['telemetry'] | undefined;

interface SaveDocumentInput {
    readonly isNew?: boolean;
    readonly documentContent: string;
    readonly documentId?: string;
}

/** A save either completes at once or stops for confirmation before replacing another document. */
type SaveAttempt =
    | { readonly conflict: { readonly targetId: string; readonly documentBson: Document } }
    | { readonly saved: UpsertResult };

/**
 * Parses the editor content and writes it, unless an edited `_id` would replace a different existing
 * document. Then nothing is written and the conflict is returned, so the user is asked outside the
 * driver operation.
 */
async function prepareSave(
    client: ClustersClient,
    ctx: RouterContext,
    input: SaveDocumentInput,
    telemetry: SaveTelemetry,
): Promise<SaveAttempt> {
    // Parse only after the bound connection has resolved, so unavailable state
    // wins while malformed editor content remains an unrelated validation error.
    const documentBson: Document = parseDocumentFromEditor(input.documentContent);
    // An own _id may be falsy (0, '', false, null); only a missing _id uses the
    // view's preallocated insert identity.
    const targetId = Object.prototype.hasOwnProperty.call(documentBson, '_id')
        ? EJSON.stringify(documentBson._id, { relaxed: false })
        : (input.documentId ?? '');
    if (input.isNew) {
        return { saved: await client.insertDocument(ctx.databaseName, ctx.collectionName, targetId, documentBson) };
    }
    // An edited _id is allowed (e.g. to create copies), but must not silently replace
    // a different existing document. The view's own document is excluded.
    const originalId = input.documentId;
    const idChanged = !!originalId && targetId !== originalId;
    if (telemetry) {
        telemetry.properties.idChanged = idChanged ? 'true' : 'false';
    }
    if (
        idChanged &&
        (await client.hasOtherDocumentWithId(ctx.databaseName, ctx.collectionName, targetId, originalId ?? ''))
    ) {
        return { conflict: { targetId, documentBson } };
    }
    return { saved: await client.upsertDocument(ctx.databaseName, ctx.collectionName, targetId, documentBson) };
}

/** Asks in a modal whether an edited `_id` may replace the existing document that already has it. */
async function confirmOverwrite(targetId: string, telemetry: SaveTelemetry): Promise<boolean> {
    const overwrite = l10n.t('Overwrite');
    const choice = await vscode.window.showWarningMessage(
        l10n.t('A document with the _id "{0}" already exists. Overwrite it?', targetId),
        {
            modal: true,
            detail: l10n.t('Saving replaces the existing document with the editor content. This cannot be undone.'),
        },
        overwrite,
    );
    const confirmed = choice === overwrite;
    if (telemetry) {
        telemetry.properties.overwriteConfirmed = confirmed ? 'true' : 'false';
        if (!confirmed) {
            telemetry.properties.result = 'Canceled';
        }
    }
    return confirmed;
}

async function runDocumentViewOperation<T>(
    ctx: RouterContext & Partial<RpcEnrichment>,
    operation: (binding: ConnectionBinding) => Promise<T>,
): Promise<T | ConnectionUnavailableResponse> {
    try {
        return await operation(ctx.binding);
    } catch (error) {
        if (error instanceof ConnectionUnavailableError) {
            return ctx.describeUnavailable(error.reason);
        }
        if (error instanceof DocumentEditRefusedError && ctx.actionContext) {
            // A refusal is an intentional fail-closed outcome; record why without document content.
            ctx.actionContext.telemetry.properties.refusalReason = error.reason;
        }
        throw error;
    }
}

export const documentsViewRouter = router({
    reportDirty: publicProcedure.input(z.boolean()).mutation(({ input, ctx }) => {
        (ctx as RouterContext).setDirty(input);
    }),
    getInfo: publicProcedureWithTelemetry.query(({ ctx }) => {
        const info = Object.fromEntries(
            Object.entries(ctx as WithTelemetry<RouterContext>).filter(([key]) => key !== 'binding'),
        );

        return l10n.t('Info from the webview: ') + JSON.stringify(info);
    }),
    getDocumentById: publicProcedureWithTelemetry
        // parameters
        .input(z.string())
        // procedure type
        .query(async ({ input, ctx }) => {
            const myCtx = ctx as RouterContext;
            return runDocumentViewOperation(myCtx, async (binding) => {
                const assertCurrent = guardBoundViewOperation(binding, myCtx.signal);
                const documentContent = await runBoundViewOperation(
                    binding,
                    assertCurrent,
                    (client) => client.pointRead(myCtx.databaseName, myCtx.collectionName, input),
                    { trigger: 'documentView' },
                );

                /**
                 * Please note, the document is a 'Document' object, which is a BSON object.
                 * Not all BSON objects can be serialized to JSON. Therefore, we're using
                 * EJSON to serialize the document to an object that can be serialized to JSON.
                 */
                return stringifyDocumentForEditor(documentContent);
            });
        }),
    saveDocument: publicProcedureWithTelemetry
        // parameters
        .input(
            z.object({ documentContent: z.string(), documentId: z.string().optional(), isNew: z.boolean().optional() }),
        )
        // procedure type
        .mutation(async ({ input, ctx }) => {
            const myCtx = ctx as RouterContext & Partial<RpcEnrichment>;
            const telemetry = myCtx.actionContext?.telemetry;

            return runDocumentViewOperation(myCtx, async (binding) => {
                const assertCurrent = guardBoundViewOperation(binding, myCtx.signal);
                const runBound = <T>(operation: (client: ClustersClient) => Promise<T>): Promise<T> =>
                    runBoundViewOperation(binding, assertCurrent, operation, { trigger: 'documentView' });

                const attempt = await runBound((client) => prepareSave(client, myCtx, input, telemetry));
                if ('conflict' in attempt && !(await confirmOverwrite(attempt.conflict.targetId, telemetry))) {
                    return { overwriteDeclined: true as const };
                }
                // A confirmed overwrite is written in its own bound operation, after the modal.
                const upsertResult =
                    'saved' in attempt
                        ? attempt.saved
                        : await runBound((client) =>
                              client.upsertDocument(
                                  myCtx.databaseName,
                                  myCtx.collectionName,
                                  attempt.conflict.targetId,
                                  attempt.conflict.documentBson,
                              ),
                          );

                // extract the _id field from the document
                const newDocumentId = stringifyDocumentId(
                    upsertResult.document && Object.prototype.hasOwnProperty.call(upsertResult.document, '_id')
                        ? upsertResult.document._id
                        : upsertResult.documentId,
                );

                /**
                 * Please note, the document is a 'Document' object, which is a BSON object.
                 * Not all BSON objects can be serialized to JSON. Therefore, we're using
                 * EJSON to serialize the document to an object that can be serialized to JSON.
                 */
                const newDocumentStringified = stringifyDocumentForEditor(upsertResult.document);

                assertCurrent();
                myCtx.viewPanelTitleSetter(
                    `${myCtx.databaseName}/${myCtx.collectionName}/${formatDocumentIdForTitle(newDocumentId)}`,
                );

                showConfirmationAsInSettings(l10n.t('The document with the _id "{0}" has been saved.', newDocumentId));

                recordSurveyActivity('dataBrowsing');
                return { documentStringified: newDocumentStringified, documentId: newDocumentId };
            });
        }),
    closeView: publicProcedureWithTelemetry.mutation(({ ctx }) => {
        (ctx as RouterContext).closeView();
    }),
});

// function extractIdFromJson(jsonString: string): string | null {
//     let extractedId: string | null = null;

//     // Use JSON.parse with a reviver function
//     JSON.parse(jsonString, (key, value) => {
//         if (key === '_id') {
//             // eslint-disable-next-line
//             extractedId = value; // Extract _id when found
//         }
//         // Return the value to keep parsing
//         // eslint-disable-next-line @typescript-eslint/no-unsafe-return
//         return value;
//     });

//     return extractedId;
// }

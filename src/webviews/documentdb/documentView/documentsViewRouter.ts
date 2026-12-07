/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as l10n from '@vscode/l10n';
import { EJSON } from 'bson';
import { type Document } from 'mongodb';
import { z } from 'zod';
import { type ConnectionBinding } from '../../../documentdb/ClustersClient';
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
        .input(z.object({ documentContent: z.string(), documentId: z.string().optional() }))
        // procedure type
        .mutation(async ({ input, ctx }) => {
            const myCtx = ctx as RouterContext;

            return runDocumentViewOperation(myCtx, async (binding) => {
                const assertCurrent = guardBoundViewOperation(binding, myCtx.signal);
                const upsertResult = await runBoundViewOperation(
                    binding,
                    assertCurrent,
                    (client) => {
                        // Parse only after the bound connection has resolved, so unavailable state
                        // wins while malformed editor content remains an unrelated validation error.
                        const documentBson: Document = parseDocumentFromEditor(input.documentContent);
                        // An own _id may be falsy (0, '', false, null); only a missing _id uses the
                        // view's preallocated insert identity.
                        return client.upsertDocument(
                            myCtx.databaseName,
                            myCtx.collectionName,
                            Object.prototype.hasOwnProperty.call(documentBson, '_id')
                                ? EJSON.stringify(documentBson._id, { relaxed: false })
                                : (input.documentId ?? ''),
                            documentBson,
                        );
                    },
                    { trigger: 'documentView' },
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
                myCtx.viewPanelTitleSetter(`${myCtx.databaseName}/${myCtx.collectionName}/${newDocumentId}`);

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

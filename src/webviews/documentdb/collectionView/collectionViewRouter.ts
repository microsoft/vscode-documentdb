/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type FieldEntry } from '@documentdb-js/schema-analyzer';
import {
    callWithTelemetryAndErrorHandling,
    UserCancelledError,
    type IActionContext,
} from '@microsoft/vscode-azext-utils';
import * as vscode from 'vscode';
import { z } from 'zod';
import { ClustersClient } from '../../../documentdb/ClustersClient';
import { ClusterSession } from '../../../documentdb/ClusterSession';
import { ShellCommandIds } from '../../../documentdb/shell/constants';
import { getConfirmationAsInSettings } from '../../../utils/dialogs/getConfirmation';
import { publicProcedure, publicProcedureWithTelemetry, router, type WithTelemetry } from '../../_integration/trpc';

import * as l10n from '@vscode/l10n';
import {
    generateQuery,
    QueryGenerationType,
    type QueryGenerationContext,
} from '../../../commands/llmEnhancedCommands/queryGenerationCommands';
import { getBindingLifetimeSignal } from '../../../documentdb/connectionBindingRetirement';
import { showConfirmationAsInSettings } from '../../../utils/dialogs/showConfirmation';
import { type TablePage } from '../../../utils/documentGrid/types';

import {
    ConnectionUnavailableError,
    type ConnectionUnavailableReason,
} from '../../../documentdb/ConnectionUnavailableError';
import { parseFindExpression } from '../../../documentdb/playground/parseFindExpression';
import { Views } from '../../../documentdb/Views';
import { ext } from '../../../extensionVariables';
import { documentViewModeSchema, LiveConfigService } from '../../../services/LiveConfigService';
import { recordSurveyActivityWithInvitation } from '../../../services/survey/SurveyService';
import {
    COMPLETION_CATEGORIES,
    COMPLETION_OFFERED_EVENT,
    CompletionSources,
} from '../../../telemetry/completionCategories';
import { type CollectionItem } from '../../../tree/documentdb/CollectionItem';
import { accumulateTelemetry } from '../../../utils/accumulatingTelemetry';
import { escapeJsString } from '../../../utils/escapeJsString';
import { toFieldCompletionItems } from '../../../utils/json/data-api/autocomplete/toFieldCompletionItems';
import { readOnlyJsonDocumentProvider } from '../../../utils/readOnlyJsonDocumentProvider';
import { type BaseRouterContext } from '../../_integration/appRouter';
import { type ConnectionUnavailableResponse } from '../../_integration/connectionUnavailable';
import { queryInsightsRouter } from './queryInsights/queryInsightsRouter';
import { copyGridCell, gridCellAddressSchema } from './tableCellClipboard';

export type RouterContext = BaseRouterContext & {
    sessionId: string;
    /**
     * Stable cluster identifier for cache/client lookups.
     * Use this for ClustersClient.getClient() and CredentialCache operations.
     *
     * For Connections View: This is the storageId (UUID like 'storageId-xxx')
     * For Azure/Discovery Views: This is the Azure Resource ID (already a valid tree path)
     */
    clusterId: string;
    /**
     * Human-readable cluster display name for use in Playground headers and Shell titles.
     */
    clusterDisplayName: string;
    /**
     * Identifies which tree view this cluster belongs to.
     *
     * Required for finding the correct tree node when the webview needs to interact
     * with the tree (e.g., import/export). The same Azure Resource ID can appear in
     * multiple views (Discovery, Azure Resources, Workspace), so we need to know
     * which branch data provider to query.
     *
     * @see Views enum for possible values (e.g., 'connectionsView', 'discoveryView')
     */
    viewId: string;
    databaseName: string;
    collectionName: string;
    readonly describeUnavailable: (reason: ConnectionUnavailableReason) => ConnectionUnavailableResponse;
    readonly closeView: () => void;
};

export async function runCollectionViewOperation<T>(
    ctx: Pick<RouterContext, 'describeUnavailable'>,
    operation: () => Promise<T>,
): Promise<T | ConnectionUnavailableResponse> {
    try {
        return await operation();
    } catch (error) {
        if (error instanceof ConnectionUnavailableError) {
            return ctx.describeUnavailable(error.reason);
        }
        throw error;
    }
}

async function openBoundDocument(
    ctx: RouterContext,
    mode: 'add' | 'view' | 'edit',
    documentId?: string,
): Promise<void | ConnectionUnavailableResponse> {
    return runCollectionViewOperation(ctx, async () => {
        const session = ClusterSession.getSession(ctx.sessionId);
        const epoch = session.getEpoch();
        const client = await session.getClient();
        session.assertCurrent(epoch, ctx.signal);
        await vscode.commands.executeCommand(
            'vscode-documentdb.command.internal.documentView.open',
            {
                clusterId: ctx.clusterId,
                viewId: ctx.viewId,
                databaseName: ctx.databaseName,
                collectionName: ctx.collectionName,
                documentId,
                mode,
            },
            client.binding,
        );
    });
}

/**
 * Build a `db.getCollection('name').find(filter, project).sort(sort)` expression
 * from the Collection View's current query state. Used by cross-feature navigation
 * to carry the query to Playground or Shell.
 */
function buildFindExpression(
    collectionName: string,
    filter: string,
    project: string | undefined,
    sort: string | undefined,
    skip: number | undefined,
    limit: number | undefined,
): string {
    const hasProject = project && project.trim() !== '{}' && project.trim() !== '{  }' && project.trim() !== '';
    const hasSort = sort && sort.trim() !== '{}' && sort.trim() !== '{  }' && sort.trim() !== '';

    const filterArg = filter.trim() || '{}';

    const escaped = escapeJsString(collectionName);

    let expr: string;
    if (hasProject) {
        expr = `db.getCollection('${escaped}').find(${filterArg}, ${project})`;
    } else {
        expr = `db.getCollection('${escaped}').find(${filterArg})`;
    }

    if (hasSort) {
        expr += `.sort(${sort})`;
    }

    if (skip && skip > 0) {
        expr += `.skip(${skip})`;
    }

    if (limit && limit > 0) {
        expr += `.limit(${limit})`;
    }

    return expr;
}

// Helper function to find the collection node based on context
// Delegates to the appropriate branch data provider's findCollectionByClusterId method
async function findCollectionNodeInTree(
    clusterId: string,
    viewId: string,
    databaseName: string,
    collectionName: string,
): Promise<CollectionItem | undefined> {
    // Select the branch data provider based on viewId
    // The viewId tells us which tree view the cluster was opened from
    //
    // Each provider now implements findCollectionByClusterId for the dual-ID architecture.

    // Cast viewId to string enum values for comparison
    // (viewId comes from serialized context as a string)
    if (viewId === (Views.ConnectionsView as string)) {
        return (await ext.connectionsBranchDataProvider.findCollectionByClusterId(
            clusterId,
            databaseName,
            collectionName,
        )) as CollectionItem | undefined;
    } else if (viewId === (Views.DiscoveryView as string)) {
        return (await ext.discoveryBranchDataProvider.findCollectionByClusterId(
            clusterId,
            databaseName,
            collectionName,
        )) as CollectionItem | undefined;
    } else if (viewId === (Views.AzureResourcesView as string)) {
        // Azure Resources View has two providers: vCore and RU
        // Try both since we don't know which API type this cluster uses
        const vcoreResult = await ext.azureResourcesVCoreBranchDataProvider.findCollectionByClusterId(
            clusterId,
            databaseName,
            collectionName,
        );
        if (vcoreResult) {
            return vcoreResult as CollectionItem | undefined;
        }
        return (await ext.azureResourcesRUBranchDataProvider.findCollectionByClusterId(
            clusterId,
            databaseName,
            collectionName,
        )) as CollectionItem | undefined;
    } else if (viewId === (Views.AzureWorkspaceView as string)) {
        // Azure Workspace View doesn't surface cluster items directly
        console.warn(`findCollectionNodeInTree: Azure Workspace View does not support collection lookup`);
        return undefined;
    } else {
        // Fallback: try to infer from clusterId format
        // - Azure resources: clusterId is sanitized, contains '_providers_' or '_subscriptions_'
        // - Connections View: clusterId is a storageId (UUID like 'storageId-xxx')
        const isAzureResource = clusterId.includes('_providers_') || clusterId.includes('_subscriptions_');
        if (isAzureResource) {
            return (await ext.discoveryBranchDataProvider.findCollectionByClusterId(
                clusterId,
                databaseName,
                collectionName,
            )) as CollectionItem | undefined;
        }
        return (await ext.connectionsBranchDataProvider.findCollectionByClusterId(
            clusterId,
            databaseName,
            collectionName,
        )) as CollectionItem | undefined;
    }
}

async function reportCollectionNodeResolutionFailure(
    operation: 'import' | 'export',
    { clusterId, viewId, databaseName, collectionName }: RouterContext,
): Promise<void> {
    const showOutput = l10n.t('Show Output');
    ext.outputChannel.error(
        l10n.t(
            'Collection View {0} failed because the collection tree node could not be resolved. View ID: {1}; Cluster ID: {2}; Database: {3}; Collection: {4}',
            operation,
            viewId,
            clusterId,
            databaseName,
            collectionName,
        ),
    );

    const choice = await vscode.window.showErrorMessage(
        l10n.t('Failed to {0} documents.', operation),
        {
            modal: true,
            detail: l10n.t('Select "{0}" to see error details.', showOutput),
        },
        showOutput,
    );
    if (choice === showOutput) {
        ext.outputChannel.show();
    }
}

export const collectionsViewRouter = router({
    setCollectionDocumentView: publicProcedure
        .input(documentViewModeSchema)
        .mutation(({ input }) => LiveConfigService.setCollectionDocumentView(input)),

    getInfo: publicProcedureWithTelemetry.query(({ ctx }) => {
        const myCtx = ctx as RouterContext;

        return l10n.t('Info from the webview: ') + JSON.stringify(myCtx);
    }),
    runFindQuery: publicProcedureWithTelemetry
        // parameters
        .input(
            z.object({
                filter: z.string(),
                project: z.string().optional(),
                sort: z.string().optional(),
                skip: z.number().optional(),
                limit: z.number().optional(),
                pageNumber: z.number(),
                pageSize: z.number(),
                executionIntent: z.enum(['initial', 'refresh', 'pagination']).optional(),
            }),
        )
        // procedure type
        .query(async ({ input, ctx }) => {
            const myCtx = ctx as WithTelemetry<RouterContext>;
            // First-page Find/Refresh successes require a database read, unlike out-of-window pagination.
            if (
                input.pageNumber === 1 &&
                (input.executionIntent === 'initial' || input.executionIntent === 'refresh')
            ) {
                myCtx.actionContext.telemetry.properties.collectionSessionId = myCtx.sessionId;
            }
            return runCollectionViewOperation(myCtx, async () => {
                const executionIntent = input.executionIntent ?? 'pagination';
                const session: ClusterSession = ClusterSession.getSession(myCtx.sessionId);
                const size = await session.runFindQueryWithCache(
                    myCtx.databaseName,
                    myCtx.collectionName,
                    {
                        filter: input.filter,
                        project: input.project,
                        sort: input.sort,
                        skip: input.skip,
                        limit: input.limit,
                    },
                    input.pageNumber,
                    input.pageSize,
                    executionIntent,
                    myCtx.signal,
                );

                void callWithTelemetryAndErrorHandling('documentDB.query.executionIntent', (telemetryCtx) => {
                    telemetryCtx.errorHandling.suppressDisplay = true;
                    telemetryCtx.telemetry.properties.intent = executionIntent;
                    telemetryCtx.telemetry.measurements.pageNumber = input.pageNumber;
                    telemetryCtx.telemetry.measurements.documentCount = size;
                });

                if (executionIntent === 'initial' && !myCtx.signal?.aborted) {
                    recordSurveyActivityWithInvitation('dataBrowsing');
                }
                return { documentCount: size };
            });
        }),
    getFieldCompletionData: publicProcedureWithTelemetry
        // procedure type
        .query(async ({ ctx }) => {
            const myCtx = ctx as RouterContext;
            return runCollectionViewOperation(myCtx, async () => {
                const session = ClusterSession.getSession(myCtx.sessionId);
                session.assertAvailable(myCtx.signal);
                const fieldEntries: FieldEntry[] = session.getKnownFields();
                return toFieldCompletionItems(fieldEntries);
            });
        }),
    restoreFailedFindPage: publicProcedureWithTelemetry.input(z.string().uuid()).mutation(async ({ input, ctx }) => {
        const myCtx = ctx as RouterContext;
        return runCollectionViewOperation(myCtx, () => {
            const session = ClusterSession.getSession(myCtx.sessionId);
            session.assertAvailable(myCtx.signal);
            return Promise.resolve(session.restoreFailedFindPage(input));
        });
    }),
    getCurrentPageAsTable: publicProcedureWithTelemetry
        // parameters
        .input(z.array(z.string()))
        // procedure type
        .query(async ({ input, ctx }): Promise<TablePage | ConnectionUnavailableResponse> => {
            const myCtx = ctx as WithTelemetry<RouterContext>;
            return runCollectionViewOperation(myCtx, async () => {
                const session = ClusterSession.getSession(myCtx.sessionId);
                session.assertAvailable(myCtx.signal);
                const page = session.getCurrentPageAsTable(input);
                const { measurements } = myCtx.actionContext.telemetry;
                measurements.rowCount = page.rows.length;
                // Rows whose _id cannot be addressed exactly stay browsable but have no document actions.
                measurements.rowsWithoutDocumentId = page.rows.filter((row) => row.documentId === undefined).length;
                return page;
            });
        }),
    copyGridCell: publicProcedureWithTelemetry.input(gridCellAddressSchema).mutation(async ({ input, ctx }) => {
        await copyGridCell((ctx as RouterContext).sessionId, input);
    }),
    getCurrentPageAsTree: publicProcedureWithTelemetry
        // procedure type
        .query(async ({ ctx }) => {
            const myCtx = ctx as RouterContext;
            return runCollectionViewOperation(myCtx, async () => {
                const session = ClusterSession.getSession(myCtx.sessionId);
                session.assertAvailable(myCtx.signal);
                return session.getCurrentPageAsTree();
            });
        }),
    getCurrentPageAsJson: publicProcedureWithTelemetry
        // procedure type
        .query(async ({ ctx }) => {
            const myCtx = ctx as RouterContext;
            return runCollectionViewOperation(myCtx, async () => {
                const session = ClusterSession.getSession(myCtx.sessionId);
                session.assertAvailable(myCtx.signal);
                return session.getCurrentPageAsJson();
            });
        }),
    addDocument: publicProcedureWithTelemetry
        // procedure type
        .mutation(({ ctx }) => openBoundDocument(ctx as RouterContext, 'add')),
    viewDocumentById: publicProcedureWithTelemetry
        // parameters
        .input(z.string())
        // procedure type
        .mutation(({ input, ctx }) => openBoundDocument(ctx as RouterContext, 'view', input)),
    editDocumentById: publicProcedureWithTelemetry
        // parameters
        .input(z.string())
        // procedure type
        .mutation(({ input, ctx }) => openBoundDocument(ctx as RouterContext, 'edit', input)),
    deleteDocumentsById: publicProcedureWithTelemetry
        // parameters
        .input(z.array(z.string())) // stands for string[]
        // procedure type
        .mutation(async ({ input, ctx }) => {
            const myCtx = ctx as RouterContext;
            return runCollectionViewOperation(myCtx, async () => {
                const session = ClusterSession.getSession(myCtx.sessionId);
                const epoch = session.getEpoch();

                const confirmed = await getConfirmationAsInSettings(
                    l10n.t('Are you sure?'),
                    l10n.t('Delete {count} documents?', { count: input.length }) +
                        '\n' +
                        l10n.t('This cannot be undone.'),
                    'delete',
                );

                if (!confirmed || myCtx.signal?.aborted) {
                    return false;
                }

                const acknowledged = await session.deleteDocuments(
                    myCtx.databaseName,
                    myCtx.collectionName,
                    input,
                    epoch,
                );

                if (acknowledged) {
                    showConfirmationAsInSettings(
                        input.length > 1
                            ? l10n.t('{countMany} documents have been deleted.', { countMany: input.length })
                            : l10n.t('{countOne} document has been deleted.', { countOne: input.length }),
                    );
                } else {
                    void vscode.window.showErrorMessage(l10n.t('Failed to delete documents. Unknown error.'), {
                        modal: true,
                    });
                }

                return acknowledged;
            });
        }),
    exportDocuments: publicProcedureWithTelemetry
        // parameters
        .input(
            z.object({
                filter: z.string(),
                project: z.string().optional(),
                sort: z.string().optional(),
                skip: z.number().optional(),
                limit: z.number().optional(),
            }),
        )
        //procedure type
        .query(async ({ input, ctx }) => {
            const myCtx = ctx as WithTelemetry<RouterContext>;
            const session = ClusterSession.getSession(myCtx.sessionId);
            const binding = session.getBinding();
            const epoch = session.getEpoch();

            // TODO: remove the dependency on the tree node, in the end it was here only to show progress on the 'tree item'
            const collectionTreeNode = await findCollectionNodeInTree(
                myCtx.clusterId,
                myCtx.viewId,
                myCtx.databaseName,
                myCtx.collectionName,
            );

            if (collectionTreeNode) {
                session.assertCurrent(epoch, myCtx.signal);
                vscode.commands.executeCommand(
                    'vscode-documentdb.command.internal.exportDocuments',
                    collectionTreeNode,
                    {
                        queryParams: {
                            filter: input.filter,
                            project: input.project,
                            sort: input.sort,
                            skip: input.skip,
                            limit: input.limit,
                        },
                        source: 'webview;collectionView',
                        binding,
                    },
                );
            } else {
                myCtx.actionContext.telemetry.properties.failureReason = 'collectionNodeNotFound';
                await reportCollectionNodeResolutionFailure('export', myCtx);
                throw new Error('Collection tree node could not be resolved.');
            }
        }),

    importDocuments: publicProcedureWithTelemetry.query(async ({ ctx }) => {
        const myCtx = ctx as WithTelemetry<RouterContext>;
        const session = ClusterSession.getSession(myCtx.sessionId);
        const binding = session.getBinding();
        const epoch = session.getEpoch();

        // TODO: remove the dependency on the tree node, in the end it was here only to show progress on the 'tree item'
        const collectionTreeNode = await findCollectionNodeInTree(
            myCtx.clusterId,
            myCtx.viewId,
            myCtx.databaseName,
            myCtx.collectionName,
        );

        if (collectionTreeNode) {
            session.assertCurrent(epoch, myCtx.signal);
            vscode.commands.executeCommand('vscode-documentdb.command.importDocuments', collectionTreeNode, null, {
                source: 'webview;collectionView',
                binding,
            });
        } else {
            myCtx.actionContext.telemetry.properties.failureReason = 'collectionNodeNotFound';
            await reportCollectionNodeResolutionFailure('import', myCtx);
            throw new Error('Collection tree node could not be resolved.');
        }
    }),

    generateQuery: publicProcedureWithTelemetry
        // parameters
        .input(
            z.object({
                currentQuery: z.object({
                    filter: z.string(),
                    project: z.string().optional(),
                    sort: z.string().optional(),
                    skip: z.number().optional(),
                    limit: z.number().optional(),
                }),
                prompt: z.string(),
            }),
        )
        // handle generation request
        .query(async ({ input, ctx }) => {
            const generationCtx = ctx as RouterContext;
            const binding = ClusterSession.getSession(generationCtx.sessionId).getBinding();
            const signal = AbortSignal.any([
                getBindingLifetimeSignal(binding),
                ...(generationCtx.signal ? [generationCtx.signal] : []),
            ]);
            let cancellation: UserCancelledError | undefined;

            const result = await callWithTelemetryAndErrorHandling(
                'vscode-documentdb.collectionView.generateQuery',
                async (context: IActionContext) => {
                    try {
                        // Prepare query generation context
                        const queryContext: QueryGenerationContext = {
                            binding,
                            signal,
                            databaseName: generationCtx.databaseName,
                            collectionName: generationCtx.collectionName,
                            // For now, only handle Find queries
                            targetQueryType: 'Find',
                            naturalLanguageQuery: input.prompt,
                            generationType: QueryGenerationType.SingleCollection,
                        };

                        // Generate query with LLM
                        const generationResult = await generateQuery(context, queryContext);
                        if (generationResult.generatedQuery === undefined) {
                            const errorExplanation = generationResult.explanation
                                ? generationResult.explanation.startsWith('Error:')
                                    ? generationResult.explanation.slice(6).trim()
                                    : generationResult.explanation
                                : 'No detailed error message provided.';
                            context.telemetry.properties.generationError = errorExplanation;
                            throw new Error(l10n.t('Query generation failed with the error: {0}', errorExplanation));
                        }

                        // Parse the generated command
                        // For now we only support find query
                        let parsedCommand: {
                            filter?: string;
                            project?: string;
                            sort?: string;
                            skip?: number;
                            limit?: number;
                        };

                        try {
                            parsedCommand = JSON.parse(generationResult.generatedQuery) as {
                                filter?: string;
                                project?: string;
                                sort?: string;
                                skip?: number;
                                limit?: number;
                            };
                        } catch (error) {
                            // Add error details to telemetry
                            context.telemetry.properties.parseError =
                                error instanceof Error ? error.name : 'UnknownError';
                            context.telemetry.properties.parseErrorMessage =
                                error instanceof Error ? error.message : String(error);

                            throw new Error(
                                l10n.t(
                                    'Failed to parse generated query. Query generation provided an invalid response.',
                                ),
                            );
                        }

                        return {
                            filter: parsedCommand.filter ?? input.currentQuery.filter,
                            project: parsedCommand.project ?? input.currentQuery.project ?? '{  }',
                            sort: parsedCommand.sort ?? input.currentQuery.sort ?? '{  }',
                            skip: parsedCommand.skip ?? input.currentQuery.skip ?? 0,
                            limit: parsedCommand.limit ?? input.currentQuery.limit ?? 0,
                        };
                    } catch (error) {
                        if (error instanceof ConnectionUnavailableError) {
                            return generationCtx.describeUnavailable(error.reason);
                        }
                        if (error instanceof UserCancelledError) {
                            cancellation = error;
                        }
                        throw error;
                    }
                },
            );

            if (cancellation) {
                throw cancellation;
            }
            if (!result) {
                throw new Error(l10n.t('Query generation failed'));
            }

            return result;
        }),

    /**
     * Query Insights sub-router (Stage 1/2/3 + executeQueryInsightsAction).
     *
     * Mounted under `collectionView.queryInsights.*`. See
     * `./queryInsights/queryInsightsRouter.ts` for the procedure bodies.
     *
     * Note: this changes the tRPC rpc event path for these procedures
     * (now includes a `queryInsights` segment); telemetry queries that
     * hard-coded the old path must be updated.
     */
    queryInsights: queryInsightsRouter,

    /**
     * View Raw Explain Output
     * Opens the raw explain plan output in a new VS Code document
     */
    viewRawExplainOutput: publicProcedureWithTelemetry.mutation(async ({ ctx }) => {
        const myCtx = ctx as RouterContext;
        return runCollectionViewOperation(myCtx, async () => {
            const { sessionId, databaseName, collectionName } = myCtx;

            const session = ClusterSession.getSession(sessionId);
            session.assertAvailable(myCtx.signal);

            const rawExplainOutput = session.getRawExplainOutput(databaseName, collectionName);

            if (!rawExplainOutput) {
                throw new Error('No explain output available. Please run a query first.');
            }

            const prettyJson = JSON.stringify(rawExplainOutput, null, 4);

            await readOnlyJsonDocumentProvider.openDocument(l10n.t('Raw Explain Output'), prettyJson);

            return { success: true };
        });
    }),

    openQueryInPlayground: publicProcedureWithTelemetry
        .input(
            z.object({
                filter: z.string(),
                project: z.string().optional(),
                sort: z.string().optional(),
                skip: z.number().optional(),
                limit: z.number().optional(),
            }),
        )
        .mutation(async ({ input, ctx }) => {
            const myCtx = ctx as WithTelemetry<RouterContext>;
            return runCollectionViewOperation(myCtx, async () => {
                const session = ClusterSession.getSession(myCtx.sessionId);
                const epoch = session.getEpoch();
                await session.getClient();
                session.assertCurrent(epoch, myCtx.signal);

                // ── Telemetry: activation source for cross-feature analytics ──
                myCtx.actionContext.telemetry.properties.activationSource = 'collectionViewToolbar';
                myCtx.actionContext.telemetry.properties.hasFilter =
                    input.filter && input.filter.replace(/\s/g, '') !== '{}' ? 'true' : 'false';

                const binding = session.getBinding();
                const identity = ClustersClient.getLastVerifiedIdentity(myCtx.clusterId);
                const query = buildFindExpression(
                    myCtx.collectionName,
                    input.filter,
                    input.project,
                    input.sort,
                    input.skip,
                    input.limit,
                );

                await vscode.commands.executeCommand('vscode-documentdb.command.playground.new.withContent', {
                    clusterId: myCtx.clusterId,
                    clusterDisplayName: myCtx.clusterDisplayName,
                    databaseName: myCtx.databaseName,
                    content: query,
                    viewId: myCtx.viewId,
                    origin: {
                        kind: 'binding',
                        binding,
                        entraIdentity: identity?.kind === 'entra' ? identity : undefined,
                        signal: getBindingLifetimeSignal(binding),
                    },
                });
            });
        }),

    openQueryInShell: publicProcedureWithTelemetry
        .input(
            z.object({
                filter: z.string(),
                project: z.string().optional(),
                sort: z.string().optional(),
                skip: z.number().optional(),
                limit: z.number().optional(),
            }),
        )
        .mutation(async ({ input, ctx }) => {
            const myCtx = ctx as WithTelemetry<RouterContext>;
            return runCollectionViewOperation(myCtx, async () => {
                const session = ClusterSession.getSession(myCtx.sessionId);
                const epoch = session.getEpoch();
                await session.getClient();
                session.assertCurrent(epoch, myCtx.signal);

                // ── Telemetry: activation source for cross-feature analytics ──
                myCtx.actionContext.telemetry.properties.activationSource = 'collectionViewToolbar';

                const query = buildFindExpression(
                    myCtx.collectionName,
                    input.filter,
                    input.project,
                    input.sort,
                    input.skip,
                    input.limit,
                );

                await vscode.commands.executeCommand(ShellCommandIds.openWithInput, {
                    clusterId: myCtx.clusterId,
                    clusterDisplayName: myCtx.clusterDisplayName,
                    databaseName: myCtx.databaseName,
                    viewId: myCtx.viewId,
                    initialInput: query,
                });
            });
        }),

    copyQueryToClipboard: publicProcedureWithTelemetry
        .input(
            z.object({
                filter: z.string(),
                project: z.string().optional(),
                sort: z.string().optional(),
                skip: z.number().optional(),
                limit: z.number().optional(),
            }),
        )
        .mutation(async ({ input, ctx }) => {
            const myCtx = ctx as RouterContext;

            const query = buildFindExpression(
                myCtx.collectionName,
                input.filter,
                input.project,
                input.sort,
                input.skip,
                input.limit,
            );
            await vscode.env.clipboard.writeText(query);
            void vscode.window.showInformationMessage(l10n.t('Query copied to clipboard'));
        }),

    pasteQueryFromClipboard: publicProcedureWithTelemetry.mutation(async () => {
        const text = await vscode.env.clipboard.readText();

        if (!text.trim()) {
            throw new Error(l10n.t('Clipboard is empty.'));
        }

        const parsed = parseFindExpression(text);

        // Require at least one transferable query component before reporting success
        if (
            !parsed.filter &&
            !parsed.project &&
            !parsed.sort &&
            parsed.skip === undefined &&
            parsed.limit === undefined
        ) {
            throw new Error(l10n.t('Clipboard does not contain a recognizable find() query.'));
        }

        return {
            success: true as const,
            filter: parsed.filter,
            project: parsed.project,
            sort: parsed.sort,
            skip: parsed.skip,
            limit: parsed.limit,
        };
    }),

    /** Called once per panel, the first time the query editor offers a completion. */
    completionOffered: publicProcedureWithTelemetry.mutation(({ ctx }) => {
        const myCtx = ctx as WithTelemetry<RouterContext>;
        myCtx.actionContext.telemetry.suppressAll = true;
        accumulateTelemetry(COMPLETION_OFFERED_EVENT, (sample) => {
            sample.measurements[`src_${CompletionSources.CollectionView}`] = 1;
        });
    }),

    completionAccepted: publicProcedureWithTelemetry
        .input(
            z.object({
                category: z.enum([...COMPLETION_CATEGORIES, 'unknown']),
            }),
        )
        .mutation(({ input, ctx }) => {
            const myCtx = ctx as WithTelemetry<RouterContext>;
            // Suppress per-call tRPC telemetry — we accumulate instead
            myCtx.actionContext.telemetry.suppressAll = true;

            if (input.category === 'unknown') {
                ext.outputChannel.appendLog(
                    `Unknown completion category received (source: ${CompletionSources.CollectionView})`,
                );
            }
            accumulateTelemetry('completion.accepted.cv', (sample) => {
                sample.measurements[`cat_${input.category}_src_${CompletionSources.CollectionView}`] = 1;
            });
        }),
    closeView: publicProcedureWithTelemetry.mutation(({ ctx }) => {
        (ctx as RouterContext).closeView();
    }),
});

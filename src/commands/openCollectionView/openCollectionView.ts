/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type IActionContext } from '@microsoft/vscode-azext-utils';
import * as l10n from '@vscode/l10n';
import { readDeepLinkTelemetry } from '../../deepLinks/deepLinkTelemetry';

import { ClustersClient, type ConnectionBinding } from '../../documentdb/ClustersClient';
import { ClusterSession } from '../../documentdb/ClusterSession';
import { inferViewIdFromTreeId } from '../../documentdb/Views';
import { type CollectionItem } from '../../tree/documentdb/CollectionItem';
import { trackJourneyCorrelationId } from '../../utils/commandTelemetry';
import { isFeedbackPermitted } from '../../utils/feedbackPermission';
import { openCollectionWebview } from '../../webviews/documentdb/collectionView/collectionViewController';

export async function openCollectionView(context: IActionContext, node: CollectionItem) {
    // added manually here as this function can by called bypassing our general command registration
    trackJourneyCorrelationId(context, node);

    if (!node) {
        throw new Error(l10n.t('No node selected.'));
    }

    context.telemetry.properties.experience = node?.experience.api;

    // Extract viewId from the cluster model, or infer from treeId prefix
    // The viewId tells us which branch data provider owns this node
    const viewId = node.cluster.viewId ?? inferViewIdFromTreeId(node.cluster.treeId);

    return openCollectionViewInternal(context, {
        clusterId: node.cluster.clusterId,
        clusterDisplayName: node.cluster.name,
        viewId: viewId,
        databaseName: node.databaseInfo.name,
        collectionName: node.collectionInfo.name,
    });
}

export async function openCollectionViewInternal(
    context: IActionContext,
    props: {
        clusterId: string;
        clusterDisplayName: string;
        viewId: string;
        databaseName: string;
        collectionName: string;
        initialQuery?: {
            filter?: string;
            project?: string;
            sort?: string;
            skip?: number;
            limit?: number;
        };
        /**
         * Optional tab to land on when the view opens. When invoked from the
         * "Indexes" tree node we pass `'tab_indexes'` so the user lands
         * directly on the Index Management tab instead of Documents.
         */
        initialTab?: 'tab_result' | 'tab_indexes' | 'tab_queryInsights';
    },
    options?: { readonly origin?: ConnectionBinding; readonly signal?: AbortSignal },
): Promise<void> {
    /**
     * We're starting a new "session" using the existing connection.
     * A session can cache data, handle paging, and convert data.
     */
    const sessionId = options
        ? await ClusterSession.initNewSession(props.clusterId, options)
        : await ClusterSession.initNewSession(props.clusterId);
    context.telemetry.properties.collectionSessionId = sessionId;

    if (options?.origin) {
        try {
            ClustersClient.assertBindingActive(options.origin);
            ClusterSession.getSession(sessionId).assertAvailable(options.signal);
        } catch (error) {
            ClusterSession.closeSession(sessionId);
            throw error;
        }
    }

    const view = openCollectionWebview(
        {
            sessionId: sessionId,
            clusterId: props.clusterId,
            clusterDisplayName: props.clusterDisplayName,
            viewId: props.viewId,
            databaseName: props.databaseName,
            collectionName: props.collectionName,
            feedbackPermitted: isFeedbackPermitted(),
            initialQuery: props.initialQuery,
            initialTab: props.initialTab,
        },
        readDeepLinkTelemetry(context.telemetry.properties),
        typeof context.telemetry.properties.journeyCorrelationId === 'string'
            ? context.telemetry.properties.journeyCorrelationId
            : undefined,
    );

    // Clean up the ClusterSession when the tab is closed
    view.onDisposed(() => {
        ClusterSession.closeSession(sessionId);
    });

    view.revealToForeground();
}

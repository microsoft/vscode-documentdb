/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { type DeepLinkTelemetry } from '../../../deepLinks/deepLinkTelemetry';

import { type DocumentViewMode } from '../../../documentdb/DocumentViewMode';
import { API } from '../../../DocumentDBExperiences';
import { ext } from '../../../extensionVariables';
import { LiveConfigService } from '../../../services/LiveConfigService';
import { SettingsService } from '../../../services/SettingsService';
import { settingsKeys } from '../../../settingsKeys';
import { type AppWebviewController, openAppWebview } from '../../_integration/openAppWebview';
import { type RouterContext } from './collectionViewRouter';

export type CollectionViewWebviewConfigurationType = {
    sessionId: string;
    clusterId: string;
    /**
     * Human-readable cluster display name for Playground headers and Shell titles.
     */
    clusterDisplayName: string;
    /**
     * Identifies which tree view this cluster belongs to.
     * Required for finding the tree node during import/export operations.
     * @see Views enum
     */
    viewId: string;
    databaseName: string;
    collectionName: string;
    initialDocumentView: DocumentViewMode;
    defaultPageSize: number;
    enableAIQueryGeneration: boolean;
    disableHighlightOnHover: boolean;
    feedbackPermitted?: boolean;
    /** Pre-populated query from cross-feature navigation (e.g., Playground → Collection View). */
    initialQuery?: {
        filter?: string;
        project?: string;
        sort?: string;
        skip?: number;
        limit?: number;
    };
    /**
     * Optional tab to land on when the view opens. Defaults to `tab_result`
     * (the Documents tab). Used when the user double-clicks the "Indexes"
     * node in the tree so the Index Management tab is the first thing
     * they see.
     */
    initialTab?: 'tab_result' | 'tab_indexes' | 'tab_queryInsights';
};

export function openCollectionWebview(
    initialData: Omit<
        CollectionViewWebviewConfigurationType,
        'defaultPageSize' | 'enableAIQueryGeneration' | 'disableHighlightOnHover' | 'initialDocumentView'
    >,
    deepLink?: DeepLinkTelemetry,
    journeyCorrelationId?: string,
): AppWebviewController<CollectionViewWebviewConfigurationType> {
    const title: string = `${initialData.databaseName}/${initialData.collectionName}`;

    // Get the default page size from settings
    const defaultPageSize = SettingsService.getSetting<number>(settingsKeys.collectionViewDefaultPageSize) ?? 50;

    // Get the experimental AI query generation setting
    const enableAIQueryGeneration = SettingsService.getSetting<boolean>(settingsKeys.enableAIQueryGeneration) ?? false;

    const disableHighlightOnHover =
        SettingsService.getSetting<boolean>(settingsKeys.disableHighlightOnHover) ?? false;

    const fullInitialData: CollectionViewWebviewConfigurationType = {
        ...initialData,
        initialDocumentView: LiveConfigService.getCollectionDocumentView(),
        defaultPageSize,
        enableAIQueryGeneration,
        disableHighlightOnHover,
    };

    const trpcContext: RouterContext = {
        ...deepLink,
        dbExperience: API.DocumentDB,
        webviewName: 'collectionView',
        sessionId: initialData.sessionId,
        clusterId: initialData.clusterId,
        clusterDisplayName: initialData.clusterDisplayName,
        viewId: initialData.viewId,
        databaseName: initialData.databaseName,
        collectionName: initialData.collectionName,
    };

    return openAppWebview({
        title,
        webviewName: 'collectionView',
        panelViewType: 'vscode-documentdb-collection-view',
        config: fullInitialData,
        context: trpcContext,
        viewLoad: {
            kind: 'collectionView',
            correlation: {
                collectionSessionId: initialData.sessionId,
                viewId: initialData.viewId,
                initialTab: initialData.initialTab ?? 'tab_result',
                ...(journeyCorrelationId ? { journeyCorrelationId } : {}),
            },
        },
        viewColumn: vscode.ViewColumn.One,
        icon: {
            light: vscode.Uri.joinPath(ext.context.extensionUri, 'resources', 'icons', 'collection-view-light.svg'),
            dark: vscode.Uri.joinPath(ext.context.extensionUri, 'resources', 'icons', 'collection-view-dark.svg'),
        },
    });
}

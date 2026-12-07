/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { callWithTelemetryAndErrorHandling, type IActionContext } from '@microsoft/vscode-azext-utils';
import * as l10n from '@vscode/l10n';
import * as vscode from 'vscode';
import { type DeepLinkTelemetry } from '../../../deepLinks/deepLinkTelemetry';

import { registerConnectionSurface } from '../../../documentdb/connectionSurfaces';
import { type ConnectionUnavailableReason } from '../../../documentdb/ConnectionUnavailableError';
import { type DocumentViewMode } from '../../../documentdb/DocumentViewMode';
import { API } from '../../../DocumentDBExperiences';
import { ext } from '../../../extensionVariables';
import { LiveConfigService } from '../../../services/LiveConfigService';
import { SettingsService } from '../../../services/SettingsService';
import { settingsKeys } from '../../../settingsKeys';
import { type ConnectionUnavailableMessage } from '../../_integration/connectionUnavailable';
import { describeUnavailableConnection } from '../../_integration/describeUnavailableConnection';
import { type AppWebviewController, openAppWebview } from '../../_integration/openAppWebview';
import { type RouterContext } from './collectionViewRouter';
import {
    COLLECTION_VIEW_COLUMN_CONTEXT_MENU_COMMANDS,
    type CollectionViewColumnContextMenuContext,
    type CollectionViewColumnResizeMessage,
    MAX_COLUMN_WIDTH,
} from './components/resultsTab/collectionViewColumnContextMenu';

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
    isRemoteSession: boolean;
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

const openPanels = new Map<string, AppWebviewController<CollectionViewWebviewConfigurationType>>();

function isColumnContextMenuContext(value: unknown): value is CollectionViewColumnContextMenuContext {
    if (typeof value !== 'object' || value === null) {
        return false;
    }
    const context = value as Partial<CollectionViewColumnContextMenuContext>;
    return (
        context.collectionViewColumnHeader === true &&
        typeof context.collectionViewSessionId === 'string' &&
        (context.collectionViewColumnView === 'table' || context.collectionViewColumnView === 'tree') &&
        typeof context.collectionViewColumnKey === 'string' &&
        typeof context.collectionViewColumnLabel === 'string' &&
        typeof context.collectionViewColumnWidth === 'number' &&
        Number.isFinite(context.collectionViewColumnWidth)
    );
}

function minimumColumnWidth(context: CollectionViewColumnContextMenuContext): number {
    return context.collectionViewColumnView === 'tree' ? 100 : 50;
}

export function validateCollectionViewColumnWidth(value: string, minimum: number): string | undefined {
    const normalized = value.trim();
    if (!/^\d+$/.test(normalized)) {
        return l10n.t('Enter a whole number of pixels.');
    }
    const width = Number(normalized);
    if (!Number.isSafeInteger(width) || width < minimum || width > MAX_COLUMN_WIDTH) {
        return l10n.t('Enter a width between {0} and {1} pixels.', minimum, MAX_COLUMN_WIDTH);
    }
    return undefined;
}

async function postColumnResizeMessage(
    controller: AppWebviewController<CollectionViewWebviewConfigurationType>,
    message: CollectionViewColumnResizeMessage,
): Promise<void> {
    await controller.panel.webview.postMessage(message);
}

export function registerCollectionViewColumnContextMenuCommands(context: vscode.ExtensionContext): void {
    context.subscriptions.push(
        vscode.commands.registerCommand(
            COLLECTION_VIEW_COLUMN_CONTEXT_MENU_COMMANDS.resize,
            async (menuContext: unknown): Promise<void> => {
                if (!isColumnContextMenuContext(menuContext)) {
                    return;
                }
                const controller = openPanels.get(menuContext.collectionViewSessionId);
                if (!controller || controller.isDisposed) {
                    return;
                }
                await callWithTelemetryAndErrorHandling(
                    'collectionView.columnContextMenuAction',
                    async (actionContext: IActionContext) => {
                        actionContext.telemetry.properties.contextMenuCommand =
                            COLLECTION_VIEW_COLUMN_CONTEXT_MENU_COMMANDS.resize;
                        actionContext.telemetry.properties.columnView = menuContext.collectionViewColumnView;
                        const minimum = minimumColumnWidth(menuContext);
                        const initialWidth = Math.min(
                            MAX_COLUMN_WIDTH,
                            Math.max(minimum, Math.round(menuContext.collectionViewColumnWidth)),
                        );
                        const value = await vscode.window.showInputBox({
                            title: l10n.t('Set Column Width'),
                            prompt: l10n.t('Enter a width in pixels for {0}.', menuContext.collectionViewColumnLabel),
                            value: String(initialWidth),
                            validateInput: (input: string): string | undefined =>
                                validateCollectionViewColumnWidth(input, minimum),
                        });
                        if (controller.isDisposed) {
                            return;
                        }
                        await postColumnResizeMessage(controller, {
                            type: 'collectionView.columnResize',
                            action: 'resize',
                            view: menuContext.collectionViewColumnView,
                            columnKey: menuContext.collectionViewColumnKey,
                            width: value === undefined ? undefined : Number(value.trim()),
                        });
                    },
                );
            },
        ),
        vscode.commands.registerCommand(
            COLLECTION_VIEW_COLUMN_CONTEXT_MENU_COMMANDS.resizeByContent,
            async (menuContext: unknown): Promise<void> => {
                if (!isColumnContextMenuContext(menuContext)) {
                    return;
                }
                const controller = openPanels.get(menuContext.collectionViewSessionId);
                if (!controller || controller.isDisposed) {
                    return;
                }
                await callWithTelemetryAndErrorHandling(
                    'collectionView.columnContextMenuAction',
                    async (actionContext: IActionContext) => {
                        actionContext.telemetry.properties.contextMenuCommand =
                            COLLECTION_VIEW_COLUMN_CONTEXT_MENU_COMMANDS.resizeByContent;
                        actionContext.telemetry.properties.columnView = menuContext.collectionViewColumnView;
                        await postColumnResizeMessage(controller, {
                            type: 'collectionView.columnResize',
                            action: 'resizeByContent',
                            view: menuContext.collectionViewColumnView,
                            columnKey: menuContext.collectionViewColumnKey,
                        });
                    },
                );
            },
        ),
    );
}

export function openCollectionWebview(
    initialData: Omit<
        CollectionViewWebviewConfigurationType,
        | 'defaultPageSize'
        | 'enableAIQueryGeneration'
        | 'disableHighlightOnHover'
        | 'initialDocumentView'
        | 'isRemoteSession'
    >,
    deepLink?: DeepLinkTelemetry,
    journeyCorrelationId?: string,
): AppWebviewController<CollectionViewWebviewConfigurationType> {
    const title: string = `${initialData.databaseName}/${initialData.collectionName}`;

    // Get the default page size from settings
    const defaultPageSize = SettingsService.getSetting<number>(settingsKeys.collectionViewDefaultPageSize) ?? 50;

    // Get the experimental AI query generation setting
    const enableAIQueryGeneration = SettingsService.getSetting<boolean>(settingsKeys.enableAIQueryGeneration) ?? false;

    const disableHighlightOnHover = SettingsService.getSetting<boolean>(settingsKeys.disableHighlightOnHover) ?? false;

    const fullInitialData: CollectionViewWebviewConfigurationType = {
        ...initialData,
        initialDocumentView: LiveConfigService.getCollectionDocumentView(),
        defaultPageSize,
        enableAIQueryGeneration,
        disableHighlightOnHover,
        isRemoteSession: vscode.env.remoteName !== undefined,
    };

    const postUnavailable = (reason: ConnectionUnavailableReason): void => {
        registration.dispose();
        const message: ConnectionUnavailableMessage = {
            type: 'collectionView.connectionUnavailable',
            unavailable: describeUnavailableConnection(reason).unavailable,
        };
        if (!controller.isDisposed) {
            void controller.panel.webview.postMessage(message);
        }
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
        describeUnavailable: describeUnavailableConnection,
        closeView: () => controller.dispose(),
    };

    const controller: AppWebviewController<CollectionViewWebviewConfigurationType> = openAppWebview({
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

    const registration = registerConnectionSurface({
        clusterId: initialData.clusterId,
        kind: 'collectionView',
        disable: postUnavailable,
        dispose: () => controller.dispose(),
    });
    openPanels.set(initialData.sessionId, controller);
    controller.onDisposed((): void => {
        registration.dispose();
        if (openPanels.get(initialData.sessionId) === controller) {
            openPanels.delete(initialData.sessionId);
        }
    });
    return controller;
}

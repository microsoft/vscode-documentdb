/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { type DeepLinkTelemetry } from '../../../deepLinks/deepLinkTelemetry';
import { API } from '../../../DocumentDBExperiences';
import { ext } from '../../../extensionVariables';
import { SettingsService } from '../../../services/SettingsService';
import { type InstanceState, type QuickStartWizardPhase } from '../../../services/localQuickStart/quickStartTypes';
import { settingsKeys } from '../../../settingsKeys';
import { isFeedbackPermitted } from '../../../utils/feedbackPermission';
import { type AppWebviewController, openAppWebview } from '../../_integration/openAppWebview';
import { type RouterContext } from './localQuickStartRouter';
import { createWizardSession, reportWizardClosed } from './wizardTelemetry';

export type LocalQuickStartConfigurationType = {
    id: string;
    feedbackPermitted?: boolean;
    /** Applied only when the panel opens, like other webview configuration settings. */
    disableHighlightOnHover?: boolean;
    /** Instance status at open time, so the first render already knows which step and guard to show. */
    initialInstanceState?: InstanceState;
    initialInstanceMissing?: boolean;
    initialPhase?: QuickStartWizardPhase;
    initialDataChoice?: 'fresh';
    /** Correlates every event of this panel, from open to close. */
    quickStartSessionId?: string;
};

/**
 * Opens the Local Quick Start webview. Construction-only (no instance state, no
 * externally-called methods beyond the handle), so this is a Path B factory per
 * the webview-ext migration manual, replacing the former `WebviewControllerBase`
 * subclass.
 */
export function openLocalQuickStartWebview(
    initialData: LocalQuickStartConfigurationType,
    deepLink?: DeepLinkTelemetry,
): AppWebviewController<LocalQuickStartConfigurationType> {
    // The router context's closePanel needs the controller handle, which only
    // exists after openAppWebview returns. The closure is only invoked at
    // runtime (in response to a tRPC call), well after the handle is assigned.
    const handle: { controller?: AppWebviewController<LocalQuickStartConfigurationType> } = {};
    const wizardSession = createWizardSession(
        initialData.quickStartSessionId,
        initialData.initialPhase,
        Date.now(),
        deepLink,
    );

    const trpcContext: RouterContext = {
        ...deepLink,
        dbExperience: API.DocumentDB,
        webviewName: 'localQuickStart',
        wizardSession,
        // Success auto-close: dispose the PANEL (not the controller). The
        // framework deliberately does not close the panel from `dispose()`
        // (circular-chain guard); disposing the panel fires
        // `onDidDispose → dispose()`, so cleanup still runs.
        closePanel: () => {
            handle.controller?.panel.dispose();
        },
    };

    const controller = openAppWebview({
        title: vscode.l10n.t('Your own DocumentDB'),
        webviewName: 'localQuickStart',
        panelViewType: 'vscode-documentdb-local-quick-start',
        config: {
            ...initialData,
            feedbackPermitted: isFeedbackPermitted(),
            disableHighlightOnHover:
                SettingsService.getSetting<boolean>(settingsKeys.disableHighlightOnHover) ?? false,
        },
        context: trpcContext,
        viewColumn: vscode.ViewColumn.Active,
        icon: {
            light: vscode.Uri.joinPath(
                ext.context.extensionUri,
                'resources',
                'icons',
                'vscode-documentdb-icon-light-themes.svg',
            ),
            dark: vscode.Uri.joinPath(
                ext.context.extensionUri,
                'resources',
                'icons',
                'vscode-documentdb-icon-dark-themes.svg',
            ),
        },
    });

    handle.controller = controller;
    controller.onDisposed(() => reportWizardClosed(wizardSession));

    return controller;
}

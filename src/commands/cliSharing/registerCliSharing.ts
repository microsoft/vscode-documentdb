/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    callWithTelemetryAndErrorHandling,
    registerCommandWithTreeNodeUnwrapping,
    type IActionContext,
} from '@microsoft/vscode-azext-utils';
import * as vscode from 'vscode';
import { ext } from '../../extensionVariables';
import { type EndCause, type WaitingWrite } from '../../services/cliSharing/cliProtocol';
import { getCliPath } from '../../services/cliSharing/cliSetting';
import { CliSharingService, type CliSharingEvent, type Share } from '../../services/cliSharing/CliSharingService';
import { toMessageText } from '../../services/cliSharing/shareTexts';
import { settingsKeys } from '../../settingsKeys';
import { resolveConnectionsClusterTreeId } from '../../tree/connections-view/resolveConnectionsClusterTreeId';
import { ClusterItemBase } from '../../tree/documentdb/ClusterItemBase';
import { type TreeElement } from '../../tree/TreeElement';
import { withTreeNodeCommandCorrelation } from '../../utils/commandTelemetry';
import { shareConnection } from './shareConnection';
import {
    copyPromptForAgent,
    describeWaitingWrites,
    openCliTerminal,
    openReview,
    registerReviewTerminalCleanup,
    reviewWaitingChange,
    showWaitingChange,
    stopSharing,
} from './sharedConnectionCommands';

const COMMAND_PREFIX = 'vscode-documentdb.command.cliSharing';

/** Registers the sharing commands and follows the shares of this window. */
export function registerCliSharing(context: vscode.ExtensionContext): void {
    registerCommandWithTreeNodeUnwrapping(`${COMMAND_PREFIX}.share`, withTreeNodeCommandCorrelation(shareConnection));
    registerForShared('copyPrompt', copyPromptForAgent);
    registerForShared('openTerminal', openCliTerminal);
    registerForShared('review', async (clusterId) => reviewWaitingChange(clusterId, 'menu'));
    registerForShared('stop', stopSharing);

    let enabled = getCliPath() !== undefined;
    context.subscriptions.push(
        registerReviewTerminalCleanup(),
        CliSharingService.onEvent(handleEvent),
        vscode.workspace.onDidChangeConfiguration((event) => {
            if (!event.affectsConfiguration(settingsKeys.cliPath)) {
                return;
            }
            const nowEnabled = getCliPath() !== undefined;
            if (!nowEnabled) {
                void CliSharingService.stopAll('settingCleared');
            }
            if (nowEnabled !== enabled) {
                enabled = nowEnabled;
                ext.connectionsBranchDataProvider.refresh();
            }
        }),
    );
}

function registerForShared(name: string, run: (clusterId: string) => Promise<void>): void {
    registerCommandWithTreeNodeUnwrapping(
        `${COMMAND_PREFIX}.${name}`,
        withTreeNodeCommandCorrelation(async (context: IActionContext, node?: TreeElement): Promise<void> => {
            context.telemetry.maskEntireErrorMessage = true;
            if (node instanceof ClusterItemBase) {
                await run((node as ClusterItemBase).cluster.clusterId);
            }
        }),
    );
}

function handleEvent(event: CliSharingEvent): void {
    switch (event.kind) {
        case 'changed':
            void refreshRow(event.clusterId);
            return;
        case 'newWrites':
            void notifyWrites(event.share, event.writes);
            return;
        case 'ended':
            void notifyEnded(event.share, event.cause, event.endedAt);
            return;
        case 'stopped':
            reportEnd(event.reason);
            return;
        case 'stopFailed':
            if (event.reason !== 'windowClosed') {
                void notifyStopFailed(event.share);
            }
    }
}

async function refreshRow(clusterId: string): Promise<void> {
    try {
        const treeId = await resolveConnectionsClusterTreeId(clusterId);
        if (treeId) {
            ext.state.notifyChildrenChanged(treeId);
        }
    } catch {
        // The connection was removed, and its row with it.
    }
}

function reportEnd(reason: string): void {
    void callWithTelemetryAndErrorHandling('cliSharing.ended', (context: IActionContext) => {
        context.telemetry.properties.reason = reason;
    });
}

async function notifyWrites(share: Share, writes: readonly WaitingWrite[]): Promise<void> {
    await callWithTelemetryAndErrorHandling('cliSharing.changeWaiting', (context: IActionContext) => {
        context.telemetry.properties.writeKind = writes.length === 1 ? writes[0].kind : 'several';
        context.telemetry.measurements.count = writes.length;
    });
    const review = vscode.l10n.t('Review in Terminal');
    const show = vscode.l10n.t('Show Change');
    const single = share.waiting.length === 1 ? share.waiting[0] : undefined;
    let actions = single ? [review, show] : [review];
    for (;;) {
        const selected = await vscode.window.showWarningMessage(
            describeWaitingWrites(share, single ? [single] : share.waiting),
            ...actions,
        );
        if (selected === review) {
            // The message can be old: by now another write may be the one that waits.
            return single && CliSharingService.isWaiting(share, single.id)
                ? openReview(share, single, 'notification')
                : reviewWaitingChange(share.clusterId, 'notification');
        }
        if (selected !== show || !single || !(await showWaitingChange(share, single))) {
            return;
        }
        // Selecting an action closes the message, and the person still has to decide.
        actions = [review];
    }
}

async function notifyEnded(share: Share, cause: EndCause, endedAt: string | undefined): Promise<void> {
    reportEnd(cause);
    const shareAgain = vscode.l10n.t('Share Again…');
    if ((await vscode.window.showInformationMessage(describeEnd(share, cause, endedAt), shareAgain)) !== shareAgain) {
        return;
    }
    const node = await ext.connectionsBranchDataProvider.findClusterNodeByClusterId(share.clusterId);
    if (node) {
        await vscode.commands.executeCommand(`${COMMAND_PREFIX}.share`, node);
    } else {
        void vscode.window.showErrorMessage(vscode.l10n.t('This connection changed. Refresh the tree and try again.'));
    }
}

export function describeEnd(share: Share, cause: EndCause, endedAt: string | undefined): string {
    const name = toMessageText(share.connectionName);
    const date = new Date(endedAt ?? Date.now());
    const time = (Number.isNaN(date.getTime()) ? new Date() : date).toLocaleTimeString(undefined, {
        hour: '2-digit',
        minute: '2-digit',
    });
    switch (cause) {
        case 'idle':
            return vscode.l10n.t('Sharing "{0}" ended at {1} after 30 minutes without use.', name, time);
        case 'limit':
            return vscode.l10n.t('Sharing "{0}" ended at {1} after 8 hours.', name, time);
        case 'stopped':
            return vscode.l10n.t('Sharing "{0}" was stopped at {1} from a terminal or by an agent.', name, time);
        case 'unexpected':
            return vscode.l10n.t('Sharing "{0}" ended unexpectedly.', name);
    }
}

async function notifyStopFailed(share: Share): Promise<void> {
    const tryAgain = vscode.l10n.t('Try Again');
    const selected = await vscode.window.showErrorMessage(
        vscode.l10n.t(
            'Could not stop sharing "{0}". Agents and terminals may still be able to read it.',
            toMessageText(share.connectionName),
        ),
        tryAgain,
    );
    if (selected === tryAgain) {
        await stopSharing(share.clusterId);
    }
}

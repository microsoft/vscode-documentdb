/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { callWithTelemetryAndErrorHandling, type IActionContext } from '@microsoft/vscode-azext-utils';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { ext } from '../../extensionVariables';
import { shareAllowArgs, type WaitingWrite } from '../../services/cliSharing/cliProtocol';
import { CliSharingService, type Share } from '../../services/cliSharing/CliSharingService';
import { buildAgentPrompt, toMessageText, toPlainText } from '../../services/cliSharing/shareTexts';
import { prepareTerminalCli, type TerminalCli } from '../../services/cliSharing/terminalCli';
import { showConfirmationAsInSettings } from '../../utils/dialogs/showConfirmation';
import { readOnlyJsonDocumentProvider } from '../../utils/readOnlyJsonDocumentProvider';

interface ReviewTerminal {
    readonly share: Share;
    readonly writeId: string;
    readonly terminal: vscode.Terminal;
}

const reviewTerminals = new Set<ReviewTerminal>();

/** One write is never asked about twice, and decided reviews of the same connection do not pile up. */
function closeEarlierReviews(share: Share, writeId: string): void {
    for (const review of reviewTerminals) {
        if (
            review.share === share &&
            (review.writeId === writeId || !CliSharingService.isWaiting(share, review.writeId))
        ) {
            reviewTerminals.delete(review);
            review.terminal.dispose();
        }
    }
}

export function registerReviewTerminalCleanup(): vscode.Disposable {
    return vscode.window.onDidCloseTerminal((closed) => {
        for (const review of reviewTerminals) {
            if (review.terminal === closed) {
                reviewTerminals.delete(review);
            }
        }
    });
}

function getOpenShare(clusterId: string): Share | undefined {
    const share = CliSharingService.get(clusterId);
    if (share?.state === 'shared') {
        return share;
    }
    void vscode.window.showInformationMessage(vscode.l10n.t('This connection is no longer shared.'));
    return undefined;
}

async function getTerminalCli(share: Share): Promise<TerminalCli> {
    return prepareTerminalCli(share.program, ext.context.globalStorageUri.fsPath);
}

export async function copyPromptForAgent(clusterId: string): Promise<void> {
    const share = getOpenShare(clusterId);
    if (!share) {
        return;
    }
    const { command } = await getTerminalCli(share);
    await vscode.env.clipboard.writeText(buildAgentPrompt(share, command));
    void vscode.window.showInformationMessage(
        vscode.l10n.t('Prompt copied. Paste it into your agent and add your task at the end.'),
    );
}

export async function openCliTerminal(clusterId: string): Promise<void> {
    const share = getOpenShare(clusterId);
    if (!share) {
        return;
    }
    const { directory } = await getTerminalCli(share);
    const name = toPlainText(share.connectionName);
    const intro = vscode.l10n.t(
        'documentdb uses "{0}" in this terminal. Try: documentdb info, documentdb ls <database>, documentdb --help.',
        name,
    );
    const changes = share.writesAllowed
        ? vscode.l10n.t('Some changes run without asking.')
        : vscode.l10n.t(
              'Changes wait for your approval. After you approve one, run it again with the --request option that its reply shows.',
          );
    vscode.window
        .createTerminal({
            name: vscode.l10n.t('CLI: {0}', name),
            env: {
                PATH: `${directory}${path.delimiter}${process.env.PATH ?? ''}`,
                DOCUMENTDB_SESSION: share.sessionName,
                // The person types here, so the CLI may ask questions.
                DOCUMENTDB_AGENT: null,
            },
            message: `${intro} ${changes}`,
            iconPath: new vscode.ThemeIcon('terminal'),
            isTransient: true,
        })
        .show();
}

export async function stopSharing(clusterId: string): Promise<void> {
    const share = CliSharingService.get(clusterId);
    if (share && (await CliSharingService.stop(clusterId, 'command'))) {
        showConfirmationAsInSettings(vscode.l10n.t('Stopped sharing "{0}".', toMessageText(share.connectionName)));
    }
}

/** What a held write wants, as part of a sentence about the connection. */
export function describeWaitingWrites(share: Share, writes: readonly WaitingWrite[]): string {
    const name = toMessageText(share.connectionName);
    if (writes.length !== 1) {
        // Without a count, because VS Code replaces an open message only by one with the same text.
        return vscode.l10n.t(
            'Several changes in "{0}" wait for your approval. Nothing changes until you approve them.',
            name,
        );
    }
    const target = toMessageText(writes[0].namespace);
    switch (writes[0].kind) {
        case 'insert':
            return vscode.l10n.t(
                'An agent or terminal wants to insert into {0} in "{1}". Nothing changes until you approve it.',
                target,
                name,
            );
        case 'update':
            return vscode.l10n.t(
                'An agent or terminal wants to update {0} in "{1}". Nothing changes until you approve it.',
                target,
                name,
            );
        case 'delete':
            return vscode.l10n.t(
                'An agent or terminal wants to delete from {0} in "{1}". Nothing changes until you approve it.',
                target,
                name,
            );
        case 'createIndex':
            return vscode.l10n.t(
                'An agent or terminal wants to create an index on {0} in "{1}". Nothing changes until you approve it.',
                target,
                name,
            );
        case 'other':
            return vscode.l10n.t(
                'An agent or terminal wants to change {0} in "{1}". Nothing changes until you approve it.',
                target,
                name,
            );
    }
}

function writeLabel(write: WaitingWrite): string {
    const target = toPlainText(write.namespace);
    switch (write.kind) {
        case 'insert':
            return vscode.l10n.t('Insert into {0}', target);
        case 'update':
            return vscode.l10n.t('Update {0}', target);
        case 'delete':
            return vscode.l10n.t('Delete from {0}', target);
        case 'createIndex':
            return vscode.l10n.t('Create an index on {0}', target);
        case 'other':
            return vscode.l10n.t('Change {0}', target);
    }
}

export async function reviewWaitingChange(clusterId: string, source: 'menu' | 'notification'): Promise<void> {
    const share = getOpenShare(clusterId);
    if (!share) {
        return;
    }
    const waiting = share.waiting;
    if (waiting.length === 0) {
        void vscode.window.showInformationMessage(vscode.l10n.t('No change is waiting for this connection.'));
        return;
    }
    const picked =
        waiting.length === 1
            ? { write: waiting[0] }
            : await vscode.window.showQuickPick(
                  waiting.map((write) => ({ label: writeLabel(write), description: write.id, write })),
                  { placeHolder: vscode.l10n.t('Select a change to review'), ignoreFocusOut: true },
              );
    if (picked) {
        await openReview(share, picked.write, source);
    }
}

/** Opens the CLI's own review, where the person decides and types the password. */
export async function openReview(share: Share, write: WaitingWrite, source: 'menu' | 'notification'): Promise<void> {
    await callWithTelemetryAndErrorHandling('cliSharing.review', async (context: IActionContext) => {
        context.telemetry.maskEntireErrorMessage = true;
        context.telemetry.properties.source = source;
        context.telemetry.properties.writeKind = write.kind;
        if (!CliSharingService.isWaiting(share, write.id)) {
            context.telemetry.properties.stillWaiting = 'false';
            showNoLongerWaiting();
            return;
        }
        const { shell } = await getTerminalCli(share);
        closeEarlierReviews(share, write.id);
        const name = toPlainText(share.connectionName);
        const terminal = vscode.window.createTerminal({
            name: vscode.l10n.t('Review: {0}', name),
            shellPath: shell.path,
            shellArgs: shell.argsFor(shareAllowArgs(write.id, share.sessionName)),
            env: { DOCUMENTDB_AGENT: null },
            message: vscode.l10n.t('Review of a change in "{0}"', name),
            iconPath: new vscode.ThemeIcon('question'),
            isTransient: true,
            // The review refuses to start when the whole change does not fit, and the panel is often too low.
            location: vscode.TerminalLocation.Editor,
        });
        reviewTerminals.add({ share, writeId: write.id, terminal });
        terminal.show();
    });
}

function showNoLongerWaiting(): void {
    void vscode.window.showInformationMessage(vscode.l10n.t('This change is no longer waiting.'));
}

/** Opens the held write read-only. Resolves to `false` when there is nothing to show any more. */
export async function showWaitingChange(share: Share, write: WaitingWrite): Promise<boolean> {
    const shown = await callWithTelemetryAndErrorHandling('cliSharing.showChange', async (context: IActionContext) => {
        context.telemetry.maskEntireErrorMessage = true;
        const change = await CliSharingService.showWrite(share, write.id);
        context.telemetry.properties.stillWaiting = change ? 'true' : 'false';
        if (!change) {
            showNoLongerWaiting();
            return false;
        }
        await readOnlyJsonDocumentProvider.openDocument(
            toPlainText(`${share.connectionName}: ${write.kind} ${write.namespace}`),
            JSON.stringify(change, undefined, 2),
        );
        return true;
    });
    return shown === true;
}

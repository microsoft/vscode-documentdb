/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    callWithTelemetryAndErrorHandling,
    UserCancelledError,
    type IActionContext,
} from '@microsoft/vscode-azext-utils';
import * as vscode from 'vscode';
import { ClustersClient } from '../../documentdb/ClustersClient';
import { resolveCliProgram, type CliProgram } from '../../services/cliSharing/cliProgram';
import { getCliPath } from '../../services/cliSharing/cliSetting';
import { CliSharingService, type StartResult } from '../../services/cliSharing/CliSharingService';
import { buildShareTarget, type ShareTarget, type ShareTargetResult } from '../../services/cliSharing/shareTarget';
import { toMessageText } from '../../services/cliSharing/shareTexts';
import { ConnectionStorageService } from '../../services/connectionStorageService';
import { settingsKeys } from '../../settingsKeys';
import { DocumentDBClusterItem } from '../../tree/connections-view/DocumentDBClusterItem';
import { resolveStorageZone } from '../../tree/connections-view/models/ConnectionClusterModel';
import { type TreeElement } from '../../tree/TreeElement';
import { copyPromptForAgent, openCliTerminal, stopSharing } from './sharedConnectionCommands';

/** Share with Agents and Terminals: opens a CLI session with read access from the saved password. */
export async function shareConnection(context: IActionContext, node?: TreeElement): Promise<void> {
    const cliPath = getCliPath();
    if (!(node instanceof DocumentDBClusterItem) || !cliPath) {
        return;
    }
    context.telemetry.maskEntireErrorMessage = true;
    const { clusterId, name } = node.cluster;
    assertNotBeingChanged(clusterId);

    const program = await findProgram(context, cliPath);
    const target = program && (await loadTarget(context, node));
    if (!program || !target) {
        return;
    }
    await confirmStart(name, target);

    const result = await vscode.window.withProgress(
        {
            location: vscode.ProgressLocation.Notification,
            title: vscode.l10n.t('Sharing "{0}"…', toMessageText(name)),
            cancellable: true,
        },
        async (_progress, token): Promise<StartResult> => {
            token.onCancellationRequested(() => void CliSharingService.stop(clusterId, 'cancelled'));
            return CliSharingService.start(clusterId, name, program, async () => {
                assertNotBeingChanged(clusterId);
                const current = await loadTarget(context, node);
                if (current && !isSameTarget(current, target)) {
                    // The person agreed to another server or user.
                    void vscode.window.showErrorMessage(
                        vscode.l10n.t('This connection changed. Refresh the tree and try again.'),
                    );
                    return undefined;
                }
                return current;
            });
        },
    );
    context.telemetry.properties.shareResult = result.kind;
    if (result.kind === 'cancelled') {
        throw new UserCancelledError();
    }
    // Not awaited: the command is done, while its message can stay open for long.
    void callWithTelemetryAndErrorHandling('cliSharing.startMessage', async (messageContext: IActionContext) => {
        messageContext.telemetry.maskEntireErrorMessage = true;
        await reportStart(node, program, result);
    });
}

function assertNotBeingChanged(clusterId: string): void {
    const reason = ClustersClient.getLatchReason(clusterId);
    if (reason === 'credentialsUpdating' || reason === 'connectionRemoved') {
        throw new Error(vscode.l10n.t('A connection is already being updated or removed. Try again when it finishes.'));
    }
}

function isSameTarget(a: ShareTarget, b: ShareTarget): boolean {
    return a.address === b.address && a.user === b.user && a.tlsFlags.join() === b.tlsFlags.join();
}

async function findProgram(context: IActionContext, cliPath: string): Promise<CliProgram | undefined> {
    const found = await resolveCliProgram(cliPath);
    if (found.kind === 'found') {
        return found.program;
    }
    context.telemetry.properties.shareResult = found.kind;
    void showCliProblem(
        found.kind === 'missing'
            ? vscode.l10n.t('The DocumentDB CLI was not found at {0}.', cliPath)
            : vscode.l10n.t('The path to the DocumentDB CLI must be absolute: {0}', cliPath),
    );
    return undefined;
}

async function loadTarget(context: IActionContext, node: DocumentDBClusterItem): Promise<ShareTarget | undefined> {
    const item = await ConnectionStorageService.get(node.storageId, resolveStorageZone(node.cluster));
    const result = buildShareTarget(item);
    if (result.kind === 'ready') {
        const { password, address, user, hosts } = result.target;
        context.valuesToMask.push(password, address, user, hosts);
        return result.target;
    }
    context.telemetry.properties.shareResult = result.kind;
    void showTargetProblem(node, result);
    return undefined;
}

async function confirmStart(name: string, target: ShareTarget): Promise<void> {
    const start = vscode.l10n.t('Start Sharing');
    const detail = [
        vscode.l10n.t(
            'Programs that run as you on this computer can read everything {0} can read on {1}. They do not get the password. What an agent reads may go to its AI provider.',
            toMessageText(target.user),
            toMessageText(target.hosts, 200),
        ),
        vscode.l10n.t(
            'Sharing starts with read access. Each change waits for your approval, unless you allow more in a review.',
        ),
        vscode.l10n.t(
            'Sharing ends when you stop it, disconnect, edit or remove the connection, or close this window. It also ends after 30 minutes without use, or after 8 hours.',
        ),
        ...(target.tlsFlags.length > 0 ? [vscode.l10n.t('Certificate checks are off for this connection.')] : []),
    ].join('\n\n');
    const selected = await vscode.window.showInformationMessage(
        vscode.l10n.t('Share "{0}" with agents and terminals?', toMessageText(name)),
        { modal: true, detail },
        start,
    );
    if (selected !== start) {
        throw new UserCancelledError();
    }
}

async function showTargetProblem(node: DocumentDBClusterItem, result: ShareTargetResult): Promise<void> {
    const name = toMessageText(node.cluster.name);
    switch (result.kind) {
        case 'noPassword':
            return offerUpdateCredentials(
                node,
                vscode.l10n.t('No password is saved for "{0}". Save it, then share the connection.', name),
            );
        case 'passwordLineBreak':
            await vscode.window.showErrorMessage(
                vscode.l10n.t('Could not share "{0}": its password contains a line break.', name),
            );
            return;
        case 'portForward':
            await vscode.window.showErrorMessage(
                vscode.l10n.t('Could not share "{0}": sharing does not support port-forward connections.', name),
            );
            return;
        case 'authMethod':
            await vscode.window.showErrorMessage(
                vscode.l10n.t('Could not share "{0}": sharing needs a user name and password.', name),
            );
            return;
        case 'option':
            await vscode.window.showErrorMessage(
                vscode.l10n.t(
                    'Could not share "{0}": sharing does not support the connection string option {1}.',
                    name,
                    toMessageText(result.option, 40),
                ),
            );
            return;
        default:
            await vscode.window.showErrorMessage(
                vscode.l10n.t('Could not share "{0}": the saved connection could not be read.', name),
            );
    }
}

async function reportStart(node: DocumentDBClusterItem, program: CliProgram, result: StartResult): Promise<void> {
    const name = toMessageText(node.cluster.name);
    switch (result.kind) {
        case 'started':
            return offerNextSteps(node, name);
        case 'authFailed':
            return offerUpdateCredentials(
                node,
                vscode.l10n.t('The saved password for "{0}" was not accepted. Nothing was shared.', name),
            );
        case 'failed':
            return offerDiagnosis(
                node,
                vscode.l10n.t('Could not share "{0}": {1}', name, toMessageText(result.reason, 300)),
            );
        case 'timeout':
            return offerDiagnosis(
                node,
                vscode.l10n.t('Could not share "{0}": the DocumentDB CLI did not answer in time.', name),
            );
        case 'notRunnable':
            return showCliProblem(vscode.l10n.t('The DocumentDB CLI at {0} could not be run.', program.path));
        case 'notCli':
            return showCliProblem(
                vscode.l10n.t('The program at {0} does not answer like the DocumentDB CLI.', program.path),
            );
        case 'tooOld':
            return showCliProblem(
                vscode.l10n.t('The DocumentDB CLI at {0} is too old to share a connection.', program.path),
            );
        default:
            return;
    }
}

async function offerNextSteps(node: DocumentDBClusterItem, name: string): Promise<void> {
    const copyPrompt = vscode.l10n.t('Copy Prompt for Agent');
    const openTerminal = vscode.l10n.t('Open Terminal');
    const stop = vscode.l10n.t('Stop Sharing');
    const selected = await vscode.window.showInformationMessage(
        vscode.l10n.t('"{0}" is shared with read access.', name),
        copyPrompt,
        openTerminal,
        stop,
    );
    const { clusterId } = node.cluster;
    if (selected === copyPrompt) {
        await copyPromptForAgent(clusterId);
    } else if (selected === openTerminal) {
        await openCliTerminal(clusterId);
    } else if (selected === stop) {
        await stopSharing(clusterId);
    }
}

async function offerUpdateCredentials(node: DocumentDBClusterItem, message: string): Promise<void> {
    const update = vscode.l10n.t('Update Credentials…');
    if ((await vscode.window.showErrorMessage(message, update)) === update) {
        await vscode.commands.executeCommand('vscode-documentdb.command.connectionsView.updateCredentials', node);
    }
}

async function offerDiagnosis(node: DocumentDBClusterItem, message: string): Promise<void> {
    const diagnose = vscode.l10n.t('Diagnose Connection');
    if ((await vscode.window.showErrorMessage(message, diagnose)) === diagnose) {
        await vscode.commands.executeCommand('vscode-documentdb.command.diagnoseConnection', node);
    }
}

async function showCliProblem(message: string): Promise<void> {
    const openSettings = vscode.l10n.t('Open Settings');
    if ((await vscode.window.showErrorMessage(message, openSettings)) === openSettings) {
        await vscode.commands.executeCommand('workbench.action.openSettings', settingsKeys.cliPath);
    }
}

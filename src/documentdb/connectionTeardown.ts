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
import {
    clearRemovedPlaygroundConnections,
    getPlaygroundEvaluators,
    stopPlaygroundEvaluator,
} from '../commands/playground/executePlaygroundCode';
import { CliSharingService, type StopReason } from '../services/cliSharing/CliSharingService';
import { SettingsService } from '../services/SettingsService';
import { checkCanProceedAndInformUser } from '../services/taskService/resourceUsageHelper';
import { TaskService } from '../services/taskService/taskService';
import { settingsKeys } from '../settingsKeys';
import { clearEntraTokenFailure } from './auth/entraErrors/entraTokenFailures';
import { ClustersClient } from './ClustersClient';
import { isLatestRetirement } from './connectionBindingRetirement';
import { getConnectionSurfaces, takeConnectionSurfaces, type ConnectionSurface } from './connectionSurfaces';
import { CredentialCache } from './CredentialCache';
import { getRegisteredShellTerminals } from './shell/ShellTerminalLinkProvider';

export type TeardownReason = 'userDisconnected' | 'connectionRemoved' | 'credentialsChanged';
export type TeardownChoice = 'close' | 'keepOpenDisabled';

type TeardownConfirmation =
    | {
          readonly outcome: 'confirmed';
          readonly choice: TeardownChoice;
          readonly discardConfirmed?: ReadonlySet<ConnectionSurface>;
      }
    | { readonly outcome: 'blockedByTask' | 'cancelled' };

export interface TeardownOptions {
    readonly reason: TeardownReason;
    readonly choice: TeardownChoice;
    readonly discardConfirmed?: ReadonlySet<ConnectionSurface>;
    readonly dropCredentials?: boolean;
    /** A caller that fenced a batch or a save must still hold the matching latch. */
    readonly alreadyLatched?: boolean;
    readonly onRetired?: (generation: number) => void;
    readonly refreshTree: () => void;
}

const SHARE_STOP_REASONS: Readonly<Record<TeardownReason, StopReason>> = {
    userDisconnected: 'disconnected',
    connectionRemoved: 'removed',
    credentialsChanged: 'edited',
};

function clusterIds(target: string | readonly string[]): readonly string[] {
    return typeof target === 'string' ? [target] : [...new Set(target)];
}

function operationName(intent: TeardownReason): string {
    switch (intent) {
        case 'connectionRemoved':
            return vscode.l10n.t('remove this connection');
        case 'credentialsChanged':
            return vscode.l10n.t('update this connection');
        case 'userDisconnected':
            return vscode.l10n.t('disconnect this connection');
    }
}

function isConnectionIdle(clusterId: string): boolean {
    return (
        !ClustersClient.exists(clusterId) &&
        !ClustersClient.hasPendingStartup(clusterId) &&
        getConnectionSurfaces(clusterId).length === 0 &&
        !getPlaygroundEvaluators().has(clusterId) &&
        !getRegisteredShellTerminals().some((shell) => shell.info.clusterId === clusterId) &&
        !CliSharingService.isSharing(clusterId)
    );
}

export function canSaveEdit(clusterId: string, epoch: number): boolean {
    return (
        ClustersClient.getEpoch(clusterId) === epoch &&
        ((ClustersClient.getLatchReason(clusterId) === 'userDisconnected' && !CliSharingService.isSharing(clusterId)) ||
            isConnectionIdle(clusterId))
    );
}

export function refusedEditMessage(clusterId: string): string {
    return CliSharingService.isSharing(clusterId)
        ? vscode.l10n.t(
              'Nothing was saved, because this connection is still shared with agents and terminals. Stop sharing, then try again.',
          )
        : vscode.l10n.t('This connection changed. Refresh the tree and try again.');
}

export async function ensureDisconnectedForEdit(clusterId: string, refreshTree: () => void): Promise<number> {
    const reason = ClustersClient.getLatchReason(clusterId);
    if (reason === 'connectionRemoved' || reason === 'credentialsUpdating') {
        throw new Error(vscode.l10n.t('A connection is already being updated or removed. Try again when it finishes.'));
    }
    if (TaskService.getConflictingTasks({ clusterId }).length > 0) {
        await checkCanProceedAndInformUser({ clusterId }, operationName('userDisconnected'));
        throw new UserCancelledError();
    }
    const epoch = ClustersClient.getEpoch(clusterId);
    if (canSaveEdit(clusterId, epoch)) {
        return epoch;
    }

    const disconnectAndUpdate = vscode.l10n.t('Disconnect and update');
    const selected = await vscode.window.showWarningMessage(
        vscode.l10n.t('Disconnect?'),
        {
            modal: true,
            detail: [
                vscode.l10n.t('You can only update credentials or the connection string while disconnected.'),
                ...(CliSharingService.isSharing(clusterId)
                    ? [vscode.l10n.t('This also ends sharing with agents and terminals.')]
                    : []),
            ].join('\n\n'),
        },
        disconnectAndUpdate,
    );
    if (selected !== disconnectAndUpdate || ClustersClient.getEpoch(clusterId) !== epoch) {
        throw new UserCancelledError();
    }
    await teardownConnection(clusterId, 'userDisconnected', refreshTree);
    if (ClustersClient.getLatchReason(clusterId) !== 'userDisconnected') {
        throw new UserCancelledError();
    }
    return ClustersClient.getEpoch(clusterId);
}

/** Read-only preflight. A folder can ask once for all its descendants. */
export async function confirmTeardown(
    target: string | readonly string[],
    intent: TeardownReason,
): Promise<TeardownConfirmation> {
    const ids = clusterIds(target);
    for (const clusterId of ids) {
        if (!(await checkCanProceedAndInformUser({ clusterId }, operationName(intent)))) {
            return { outcome: 'blockedByTask' };
        }
    }

    if (intent === 'credentialsChanged') {
        return { outcome: 'confirmed', choice: 'keepOpenDisabled' };
    }

    const setting = SettingsService.getSetting<string>(settingsKeys.openTabsOnDisconnect);
    let choice: TeardownChoice = setting === 'keepOpenDisabled' ? 'keepOpenDisabled' : 'close';
    const closeAll = vscode.l10n.t('Close all');
    if (
        setting !== 'closeAll' &&
        setting !== 'keepOpenDisabled' &&
        ids.some((id) => getConnectionSurfaces(id).length)
    ) {
        const keepOpen = vscode.l10n.t('Keep open');
        const selected = await vscode.window.showWarningMessage(
            intent === 'connectionRemoved' ? vscode.l10n.t('Remove the connection?') : vscode.l10n.t('Disconnect?'),
            { modal: true, detail: vscode.l10n.t('What should happen to the open tabs for this connection?') },
            closeAll,
            keepOpen,
        );
        if (selected !== closeAll && selected !== keepOpen) {
            return { outcome: 'cancelled' };
        }
        choice = selected === closeAll ? 'close' : 'keepOpenDisabled';
    }

    if (choice === 'close') {
        const discardConfirmed = new Set(
            ids.flatMap((id) => getConnectionSurfaces(id).filter((surface) => surface.editable)),
        );
        if (discardConfirmed.size > 0) {
            const discard = vscode.l10n.t('Discard changes');
            const selected = await vscode.window.showWarningMessage(
                vscode.l10n.t('Discard unsaved document changes?'),
                { modal: true, detail: vscode.l10n.t('Closing these tabs will discard their unsaved changes.') },
                discard,
            );
            if (selected !== discard) {
                return { outcome: 'cancelled' };
            }
            return { outcome: 'confirmed', choice, discardConfirmed };
        }
    }

    return { outcome: 'confirmed', choice };
}

/** Check the whole batch and fence it synchronously, before any resource is changed. */
export function latchForTeardown(
    target: string | readonly string[],
    reason: TeardownReason | 'credentialsUpdating',
): boolean {
    const ids = clusterIds(target);
    if (ids.some((clusterId) => TaskService.getConflictingTasks({ clusterId }).length > 0)) {
        return false;
    }
    for (const clusterId of ids) {
        ClustersClient.latch(clusterId, reason);
    }
    return true;
}

export async function commitTeardown(
    clusterId: string,
    options: TeardownOptions,
): Promise<'committed' | 'blockedByTask' | 'superseded'> {
    const { reason, choice, discardConfirmed, dropCredentials, alreadyLatched, onRetired, refreshTree } = options;
    if (alreadyLatched) {
        if (ClustersClient.getLatchReason(clusterId) !== reason) {
            return 'superseded';
        }
    } else {
        const latch = ClustersClient.getLatchReason(clusterId);
        if (
            reason === 'userDisconnected' &&
            ((latch === 'userDisconnected' && !CliSharingService.isSharing(clusterId)) ||
                latch === 'connectionRemoved' ||
                latch === 'credentialsUpdating' ||
                isConnectionIdle(clusterId))
        ) {
            return 'superseded';
        }
        if (!latchForTeardown(clusterId, reason)) {
            await checkCanProceedAndInformUser({ clusterId }, operationName(reason));
            return 'blockedByTask';
        }
    }

    // Not awaited: a slow CLI must not hold up the disconnect. A failed stop reports itself.
    void CliSharingService.stop(clusterId, SHARE_STOP_REASONS[reason]);

    try {
        const generation = ClustersClient.retireBoundViews(clusterId);
        const surfaces = takeConnectionSurfaces(clusterId);
        onRetired?.(generation);
        for (const surface of surfaces) {
            if (choice === 'close' && (!surface.editable || discardConfirmed?.has(surface))) {
                surface.dispose();
            } else {
                surface.disable('sessionEnded');
            }
        }

        for (const shell of getRegisteredShellTerminals()) {
            if (shell.info.clusterId === clusterId) {
                shell.disconnect?.();
            }
        }
        stopPlaygroundEvaluator(clusterId);

        const closing = ClustersClient.deleteClient(clusterId, { alreadyInvalidated: true });
        clearEntraTokenFailure(clusterId);
        if (dropCredentials) {
            CredentialCache.deleteCredentials(clusterId);
            ClustersClient.clearLastVerifiedIdentity(clusterId);
        }
        await closing;
    } finally {
        refreshTree();
    }
    return 'committed';
}

export async function withConnectionRemoval(
    ids: readonly string[],
    remove: (
        removeConnection: (clusterId: string, deleteStored: () => Promise<void>) => Promise<void>,
    ) => Promise<void>,
): Promise<void> {
    await reportTeardown(ids, 'connectionRemoved', async ({ telemetry }) => {
        await removeConnections(ids, remove, telemetry.properties);
    });
}

async function removeConnections(
    ids: readonly string[],
    remove: (
        removeConnection: (clusterId: string, deleteStored: () => Promise<void>) => Promise<void>,
    ) => Promise<void>,
    properties: IActionContext['telemetry']['properties'],
): Promise<void> {
    const confirmed = await confirmTeardown(ids, 'connectionRemoved');
    if (confirmed.outcome !== 'confirmed') {
        properties.blockedByTask = confirmed.outcome === 'blockedByTask' ? 'true' : 'false';
        throw new UserCancelledError();
    }
    properties.surfacesChoice = confirmed.choice;

    const targets = new Map(
        clusterIds(ids).map((id) => [
            id,
            {
                previous: ClustersClient.getLatchReason(id),
                epoch: 0,
                started: false,
                generation: undefined as number | undefined,
            },
        ]),
    );
    if (
        [...targets.values()].some(
            ({ previous }) => previous === 'credentialsUpdating' || previous === 'connectionRemoved',
        )
    ) {
        throw new Error(vscode.l10n.t('A connection is already being updated or removed. Try again when it finishes.'));
    }
    if (!latchForTeardown(ids, 'connectionRemoved')) {
        properties.blockedByTask = 'true';
        for (const id of targets.keys()) {
            if (!(await checkCanProceedAndInformUser({ clusterId: id }, operationName('connectionRemoved')))) {
                break;
            }
        }
        throw new UserCancelledError();
    }
    for (const [id, target] of targets) {
        target.epoch = ClustersClient.getEpoch(id);
    }

    try {
        await remove(async (id, deleteStored) => {
            const target = targets.get(id);
            if (!target || target.started || ClustersClient.getEpoch(id) !== target.epoch) {
                throw new Error(vscode.l10n.t('The connections to remove changed. Refresh the tree and try again.'));
            }
            target.started = true;
            const result = await commitTeardown(id, {
                reason: 'connectionRemoved',
                choice: confirmed.choice,
                discardConfirmed: confirmed.discardConfirmed,
                dropCredentials: true,
                alreadyLatched: true,
                onRetired: (generation): void => {
                    target.generation = generation;
                },
                refreshTree: () => {},
            });
            if (result !== 'committed' || ClustersClient.getEpoch(id) !== target.epoch) {
                throw new Error(vscode.l10n.t('The connections to remove changed. Refresh the tree and try again.'));
            }
            await deleteStored();
            clearRemovedPlaygroundConnections(id);
            targets.delete(id);
        });
    } finally {
        for (const [id, target] of targets) {
            if (
                ClustersClient.getEpoch(id) !== target.epoch ||
                ClustersClient.getLatchReason(id) !== 'connectionRemoved'
            ) {
                continue;
            }
            if (target.started) {
                // A failed storage delete must not leave the surviving connection locked as removed.
                if (target.generation !== undefined && isLatestRetirement(id, target.generation)) {
                    ClustersClient.latch(id, 'userDisconnected');
                }
            } else if (target.previous) {
                ClustersClient.latch(id, target.previous);
            } else {
                ClustersClient.unlatch(id);
            }
        }
    }
}

async function reportTeardown(
    ids: readonly string[],
    reason: TeardownReason,
    operation: (context: IActionContext) => Promise<void>,
): Promise<void> {
    let cancellation: UserCancelledError | undefined;
    await callWithTelemetryAndErrorHandling('connection.disconnect', async (context) => {
        context.errorHandling.suppressDisplay = true;
        context.errorHandling.rethrow = true;
        context.telemetry.maskEntireErrorMessage = true;
        context.telemetry.properties.source = {
            userDisconnected: 'command',
            connectionRemoved: 'remove',
            credentialsChanged: 'credentialsChanged',
        }[reason];
        context.telemetry.properties.surfacesChoice = 'none';
        context.telemetry.properties.blockedByTask = 'false';
        const targets = new Set(ids);
        context.telemetry.measurements.surfaceCount = [...targets].reduce(
            (total, id) => total + getConnectionSurfaces(id).length,
            0,
        );
        context.telemetry.measurements.shellCount = getRegisteredShellTerminals().filter((shell) =>
            targets.has(shell.info.clusterId),
        ).length;
        const playgrounds = getPlaygroundEvaluators();
        context.telemetry.measurements.playgroundCount = [...targets].filter((id) => playgrounds.has(id)).length;
        try {
            await operation(context);
        } catch (error) {
            if (error instanceof UserCancelledError) {
                cancellation = error;
            }
            throw error;
        }
    });
    // The telemetry wrapper records cancellation but does not propagate it, even with rethrow set.
    if (cancellation) {
        throw cancellation;
    }
}

/** The single-cluster confirm/commit path, with one event covering both phases. */
export async function teardownConnection(
    clusterId: string,
    reason: TeardownReason,
    refreshTree: () => void,
): Promise<void> {
    await reportTeardown([clusterId], reason, async (context) => {
        const confirmed = await confirmTeardown(clusterId, reason);
        if (confirmed.outcome !== 'confirmed') {
            context.telemetry.properties.blockedByTask = confirmed.outcome === 'blockedByTask' ? 'true' : 'false';
            throw new UserCancelledError();
        }
        context.telemetry.properties.surfacesChoice = confirmed.choice;
        try {
            const result = await commitTeardown(clusterId, {
                reason,
                choice: confirmed.choice,
                discardConfirmed: confirmed.discardConfirmed,
                dropCredentials: reason === 'connectionRemoved',
                refreshTree,
            });
            if (result === 'committed') {
                return;
            }
            context.telemetry.properties.blockedByTask = result === 'blockedByTask' ? 'true' : 'false';
        } catch {
            // Driver cleanup failures may contain connection details. Keep both UI and event bounded.
            throw new Error(vscode.l10n.t('Could not finish closing the connection.'));
        }
        throw new UserCancelledError();
    });
}

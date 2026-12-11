/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { UserCancelledError } from '@microsoft/vscode-azext-utils';
import { checkCanProceedAndInformUser } from '@microsoft/vscode-ext-tasks/vscode';
import { isDeepStrictEqual } from 'node:util';
import * as vscode from 'vscode';
import { clearEntraTokenFailure } from '../documentdb/auth/entraErrors/entraTokenFailures';
import { ClustersClient } from '../documentdb/ClustersClient';
import { latchForTeardown } from '../documentdb/connectionTeardown';
import { CredentialCache } from '../documentdb/CredentialCache';
import { ext } from '../extensionVariables';
import { ConnectionStorageService, isConnection, type StoredItem } from '../services/connectionStorageService';
import { getExtensionResourceUsageStrings } from '../services/taskService/extension/extensionPresentationStrings';
import { TaskService } from '../services/taskService/extension/taskServiceInstance';
import { type DocumentDBClusterItem } from '../tree/connections-view/DocumentDBClusterItem';
import { resolveStorageZone } from '../tree/connections-view/models/ConnectionClusterModel';

function storedSettings(item: StoredItem | undefined): object | undefined {
    if (!item || !isConnection(item)) {
        return undefined;
    }
    return {
        secrets: item.secrets,
        authMethod: item.properties.selectedAuthMethod,
        emulator: item.properties.emulatorConfiguration,
    };
}

/**
 * Exclude startup across both storage writes and verify what actually persisted.
 * The old session has already ended; secret storage and metadata are not written atomically.
 */
export async function saveConnectionEdit(
    node: DocumentDBClusterItem,
    save: (isCurrent: () => boolean) => Promise<boolean>,
    options?: {
        readonly canStart?: () => boolean;
        readonly publishCredentials?: (connection: StoredItem | undefined) => void;
    },
): Promise<boolean> {
    const { clusterId } = node.cluster;
    const zone = resolveStorageZone(node.cluster);
    if (options?.canStart?.() === false) {
        throw new UserCancelledError();
    }
    const previous = ClustersClient.getLatchReason(clusterId);
    if (previous === 'connectionRemoved' || previous === 'credentialsUpdating') {
        throw new Error(vscode.l10n.t('A connection is already being updated or removed. Try again when it finishes.'));
    }
    if (!latchForTeardown(clusterId, 'credentialsUpdating')) {
        await checkCanProceedAndInformUser(
            TaskService,
            { clusterId },
            vscode.l10n.t('update this connection'),
            getExtensionResourceUsageStrings(),
        );
        throw new UserCancelledError();
    }

    ClustersClient.retireBoundViews(clusterId);
    const epoch = ClustersClient.getEpoch(clusterId);
    const isCurrent = (): boolean => ClustersClient.getEpoch(clusterId) === epoch;
    let changed = false;
    let saved = false;
    try {
        const before = await ConnectionStorageService.get(node.storageId, zone);
        const originalSettings = structuredClone(storedSettings(before));
        if (!originalSettings) {
            void vscode.window.showErrorMessage(vscode.l10n.t('The connection could not be read from storage.'));
            return false;
        }
        try {
            if (!isCurrent()) {
                throw new UserCancelledError();
            }
            saved = await save(isCurrent);
        } finally {
            let after: StoredItem | undefined;
            try {
                after = await ConnectionStorageService.get(node.storageId, zone);
            } catch {
                ext.outputChannel.warn(vscode.l10n.t('Could not verify the saved connection settings.'));
            }
            if (isCurrent() && !isDeepStrictEqual(originalSettings, storedSettings(after))) {
                changed = true;
                CredentialCache.deleteCredentials(clusterId);
                clearEntraTokenFailure(clusterId);
                if (
                    !after ||
                    !isConnection(after) ||
                    !before ||
                    !isConnection(before) ||
                    before.properties.selectedAuthMethod !== after.properties.selectedAuthMethod
                ) {
                    ClustersClient.clearLastVerifiedIdentity(clusterId);
                } else if (before.secrets.entraIdAuthConfig?.tenantId !== after.secrets.entraIdAuthConfig?.tenantId) {
                    ClustersClient.discardEntraPinForDifferentTenant(
                        clusterId,
                        after.secrets.entraIdAuthConfig?.tenantId,
                    );
                }
                if (!saved || !after) {
                    void vscode.window.showWarningMessage(
                        vscode.l10n.t(
                            'The connection update may be incomplete. Check the saved settings before reconnecting.',
                        ),
                    );
                }
                if (isCurrent()) {
                    options?.publishCredentials?.(after);
                }
            }
        }
    } finally {
        if (isCurrent()) {
            const recovered = previous === 'credentialsRejected' && saved;
            if (previous && !recovered && (!changed || previous === 'userDisconnected')) {
                ClustersClient.latch(clusterId, previous);
            } else {
                ClustersClient.unlatch(clusterId);
            }
        }
    }
    return changed;
}

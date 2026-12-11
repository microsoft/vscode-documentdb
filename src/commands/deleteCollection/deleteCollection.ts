/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type IActionContext } from '@microsoft/vscode-azext-utils';
import { checkCanProceedAndInformUser } from '@microsoft/vscode-ext-tasks/vscode';
import * as l10n from '@vscode/l10n';
import { ClustersClient, type ConnectionBinding } from '../../documentdb/ClustersClient';
import { SchemaStore } from '../../documentdb/SchemaStore';
import { ext } from '../../extensionVariables';
import { getExtensionResourceUsageStrings } from '../../services/taskService/extension/extensionPresentationStrings';
import { TaskService } from '../../services/taskService/extension/taskServiceInstance';
import { type CollectionItem } from '../../tree/documentdb/CollectionItem';
import { getConfirmationAsInSettings } from '../../utils/dialogs/getConfirmation';
import { showConfirmationAsInSettings } from '../../utils/dialogs/showConfirmation';
import { rethrowBoundCommandUnavailable } from '../rethrowBoundCommandUnavailable';
import { runBoundNamespaceCommand } from '../runBoundNamespaceCommand';

export async function deleteCollection(
    context: IActionContext,
    node: CollectionItem,
    _nodes?: CollectionItem[],
    options?: { readonly binding?: ConnectionBinding },
): Promise<void> {
    if (!node) {
        throw new Error(l10n.t('No node selected.'));
    }

    context.telemetry.properties.experience = node.experience.api;
    const confirmationEpoch = options?.binding ? ClustersClient.getEpoch(node.cluster.clusterId) : undefined;

    // Check if any running tasks are using this collection
    const canProceed = await checkCanProceedAndInformUser(
        TaskService,
        {
            clusterId: node.cluster.clusterId,
            databaseName: node.databaseInfo.name,
            collectionName: node.collectionInfo.name,
        },
        l10n.t('delete this collection'),
        getExtensionResourceUsageStrings(),
    );

    if (!canProceed) {
        return;
    }

    const message = l10n.t('Delete collection "{collectionId}" and its contents?', {
        collectionId: node.collectionInfo.name,
    });
    const successMessage = l10n.t('The collection "{collectionId}" has been deleted.', {
        collectionId: node.collectionInfo.name,
    });

    const confirmed = await getConfirmationAsInSettings(
        l10n.t('Delete "{nodeName}"?', { nodeName: node.collectionInfo.name }),
        message + '\n' + l10n.t('This cannot be undone.'),
        node.collectionInfo.name,
        { fallbackWord: 'delete' },
    );

    if (!confirmed) {
        return;
    }

    try {
        const { clusterId } = node.cluster;
        const drop = (client: ClustersClient): Promise<boolean> =>
            client.dropCollection(node.databaseInfo.name, node.collectionInfo.name);
        const binding = options?.binding;
        let runDrop: () => Promise<boolean>;
        if (binding) {
            runDrop = () => runBoundNamespaceCommand(clusterId, binding, drop, confirmationEpoch);
        } else {
            const client = await ClustersClient.getClient(clusterId);
            runDrop = () => drop(client);
        }

        let success = false;
        await ext.state.showDeleting(node.id, async () => {
            success = await runDrop();
        });

        if (success) {
            SchemaStore.getInstance().clearSchema(
                node.cluster.clusterId,
                node.databaseInfo.name,
                node.collectionInfo.name,
            );
            showConfirmationAsInSettings(successMessage);
        }
    } catch (error) {
        if (options?.binding) {
            rethrowBoundCommandUnavailable(context, error);
        }
        throw error;
    } finally {
        const lastSlashIndex = node.id.lastIndexOf('/');
        let parentId = node.id;
        if (lastSlashIndex !== -1) {
            parentId = parentId.substring(0, lastSlashIndex);
        }
        ext.state.notifyChildrenChanged(parentId);
    }
}

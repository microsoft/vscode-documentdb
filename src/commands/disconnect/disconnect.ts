/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { UserCancelledError, type IActionContext } from '@microsoft/vscode-azext-utils';
import { randomUUID } from 'node:crypto';
import { ClustersClient } from '../../documentdb/ClustersClient';
import { getConnectionSurfaces } from '../../documentdb/connectionSurfaces';
import { teardownConnection } from '../../documentdb/connectionTeardown';
import { getRegisteredShellTerminals } from '../../documentdb/shell/ShellTerminalLinkProvider';
import { Views } from '../../documentdb/Views';
import { ext } from '../../extensionVariables';
import { CliSharingService } from '../../services/cliSharing/CliSharingService';
import { ClusterItemBase } from '../../tree/documentdb/ClusterItemBase';
import { type TreeElement } from '../../tree/TreeElement';
import { getPlaygroundEvaluators } from '../playground/executePlaygroundCode';
import { refreshAuthenticationNode, showObsoleteTreeAction } from '../retryAuthentication/retryAuthentication';

function isClusterNode(node: TreeElement | undefined): node is ClusterItemBase {
    return node instanceof ClusterItemBase;
}

export async function disconnect(context: IActionContext, node?: TreeElement): Promise<void> {
    context.telemetry.suppressAll = true; // connection.disconnect owns this operation's telemetry.
    if (!isClusterNode(node)) {
        throw new UserCancelledError();
    }

    const { clusterId } = node.cluster;
    const reason = ClustersClient.getLatchReason(clusterId);
    const isSharing = CliSharingService.isSharing(clusterId);
    if (
        (reason === 'userDisconnected' && !isSharing) ||
        reason === 'connectionRemoved' ||
        reason === 'credentialsUpdating' ||
        (!ClustersClient.exists(clusterId) &&
            !ClustersClient.hasPendingStartup(clusterId) &&
            getConnectionSurfaces(clusterId).length === 0 &&
            !getPlaygroundEvaluators().has(clusterId) &&
            !getRegisteredShellTerminals().some((shell) => shell.info.clusterId === clusterId) &&
            !isSharing)
    ) {
        if (
            node.cluster.viewId !== String(Views.ConnectionsView) &&
            node.cluster.viewId !== String(Views.DiscoveryView) &&
            !(
                node.cluster.viewId === String(Views.AzureResourcesView) &&
                /\bruBranch\b|\bdocumentDbBranch\b/i.test(node.contextValue)
            )
        ) {
            throw new UserCancelledError();
        }
        refreshAuthenticationNode(node);
        showObsoleteTreeAction(context, reason);
        return;
    }

    await teardownConnection(clusterId, 'userDisconnected', () => refreshAuthenticationNode(node));
}

export function connectDisconnected(context: IActionContext, node?: TreeElement): void {
    if (!isClusterNode(node)) {
        return;
    }
    const reason = ClustersClient.getLatchReason(node.cluster.clusterId);
    if (reason !== 'userDisconnected') {
        if (
            node.cluster.viewId !== String(Views.ConnectionsView) &&
            node.cluster.viewId !== String(Views.DiscoveryView) &&
            !(
                node.cluster.viewId === String(Views.AzureResourcesView) &&
                /\bruBranch\b|\bdocumentDbBranch\b/i.test(node.contextValue)
            )
        ) {
            return;
        }
        refreshAuthenticationNode(node);
        showObsoleteTreeAction(context, reason);
        return;
    }

    if (context.telemetry?.properties) {
        const requestedStartupId = randomUUID();
        context.telemetry.properties.requestedStartupCorrelationId = requestedStartupId;
        ClustersClient.unlatch(node.cluster.clusterId, requestedStartupId);
    } else {
        ClustersClient.unlatch(node.cluster.clusterId);
    }
    ext.state.notifyChildrenChanged(node.id);
}

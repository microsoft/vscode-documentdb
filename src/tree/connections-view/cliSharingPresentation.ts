/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { AuthMethodId } from '../../documentdb/auth/AuthMethod';
import { Views } from '../../documentdb/Views';
import { getCliPath } from '../../services/cliSharing/cliSetting';
import { CliSharingService } from '../../services/cliSharing/CliSharingService';
import { type TreeCluster } from '../models/BaseClusterModel';
import { type ConnectionClusterModel } from './models/ConnectionClusterModel';

/** The context tags that select the sharing entries in the connection menu. */
export function getCliSharingTags(cluster: TreeCluster<ConnectionClusterModel>): string[] {
    if (cluster.viewId !== String(Views.ConnectionsView)) {
        return [];
    }
    const share = CliSharingService.get(cluster.clusterId);
    if (share) {
        if (share.state !== 'shared') {
            return [];
        }
        return share.waiting.length > 0 ? ['cliSharing_shared', 'cliSharing_waiting'] : ['cliSharing_shared'];
    }
    const hasPassword =
        cluster.selectedAuthMethod === String(AuthMethodId.NativeAuth) &&
        Boolean(cluster.connectionUser) &&
        cluster.hasSavedPassword === true;
    return hasPassword && getCliPath() ? ['cliSharing_available'] : [];
}

/** What the row and its tooltip say about a shared connection. */
export function getCliSharingPresentation(clusterId: string): { description: string; tooltip: string } | undefined {
    const share = CliSharingService.get(clusterId);
    if (share?.state !== 'shared') {
        return undefined;
    }
    const count = share.waiting.length;
    const tooltip = [vscode.l10n.t('with agents and terminals')];
    let description = vscode.l10n.t('shared');
    if (share.writesAllowed) {
        tooltip.push(vscode.l10n.t('writes allowed'));
        description = vscode.l10n.t('shared: writes allowed');
    }
    // The row has room for one of the two, and a waiting change needs the person.
    if (count > 0) {
        tooltip.push(count === 1 ? vscode.l10n.t('1 change waiting') : vscode.l10n.t('{0} changes waiting', count));
        description =
            count === 1
                ? vscode.l10n.t('shared: 1 change waiting')
                : vscode.l10n.t('shared: {0} changes waiting', count);
    }
    return { description, tooltip: tooltip.join(', ') };
}

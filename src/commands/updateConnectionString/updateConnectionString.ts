/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { AzureWizard, type IActionContext } from '@microsoft/vscode-azext-utils';
import * as l10n from '@vscode/l10n';
import { window } from 'vscode';
import { ClustersClient } from '../../documentdb/ClustersClient';
import { canSaveEdit, ensureDisconnectedForEdit } from '../../documentdb/connectionTeardown';
import { maskSensitiveValuesInTelemetry } from '../../documentdb/utils/connectionStringHelpers';
import { DocumentDBConnectionString } from '../../documentdb/utils/DocumentDBConnectionString';
import { Views } from '../../documentdb/Views';
import { ext } from '../../extensionVariables';
import { ConnectionStorageService } from '../../services/connectionStorageService';
import { type DocumentDBClusterItem } from '../../tree/connections-view/DocumentDBClusterItem';
import { resolveStorageZone } from '../../tree/connections-view/models/ConnectionClusterModel';
import { refreshView } from '../refreshView/refreshView';
import { saveConnectionEdit } from '../saveConnectionEdit';
import { ConnectionStringStep } from './ConnectionStringStep';
import { ExecuteStep } from './ExecuteStep';
import { type UpdateCSWizardContext } from './UpdateCSWizardContext';

/**
 * Updates the connection string (hosts, ports, etc.) for a cluster connection.
 *
 * Architecture:
 * 1. Ends the old session, then loads the current connection string with credentials masked
 * 2. Runs wizard to collect new connection string:
 *    - ConnectionStringStep: Enter new connection string
 * 3. ExecuteStep: Saves updated connection string to storage
 * 4. Post-wizard: Refreshes the view
 *
 * Tabs kept during Disconnect remain read-only, even if the edit is cancelled.
 */
export async function updateConnectionString(context: IActionContext, node: DocumentDBClusterItem): Promise<void> {
    if (!node) {
        throw new Error(l10n.t('No node selected.'));
    }
    const recoveringRejectedDestination = node.lastConnectionFailureReason === 'entraDestinationRejected';
    const clusterId = node.cluster.clusterId;
    const recoveringRejectedCredentials = ClustersClient.getLatchReason(clusterId) === 'credentialsRejected';
    const epoch = await ensureDisconnectedForEdit(clusterId, () => ext.connectionsBranchDataProvider.refresh());
    const recovering = recoveringRejectedDestination || recoveringRejectedCredentials;
    const isRecoveryCurrent = recovering ? (): boolean => ClustersClient.getEpoch(clusterId) === epoch : undefined;

    // Extract the connection string but hide the username and password

    // Note to future maintainers: the node.cluster might be out of date
    // as the object is cached in the tree view, and in the 'retry/error' nodes
    // that's why we need to get the fresh one each time.

    const resourceType = resolveStorageZone(node.cluster);
    const connection = await ConnectionStorageService.get(node.storageId, resourceType);
    if (ClustersClient.getEpoch(clusterId) !== epoch) {
        return;
    }
    const connectionString = connection?.secrets?.connectionString || '';

    context.valuesToMask.push(connectionString);

    const parsedCS = new DocumentDBConnectionString(connectionString);
    maskSensitiveValuesInTelemetry(context, parsedCS);

    parsedCS.username = '';
    parsedCS.password = '';

    const wizardContext: UpdateCSWizardContext = {
        ...context,
        originalConnectionString: parsedCS.toString(),
        isEmulator: Boolean(node.cluster.emulatorConfiguration?.isEmulator),
        storageZone: resolveStorageZone(node.cluster),
        storageId: node.storageId,
        connectionStringSaved: false,
        isRecoveryCurrent,
    };

    const wizard = new AzureWizard(wizardContext, {
        title: l10n.t('Update Connection String'),
        promptSteps: [new ConnectionStringStep()],
        executeSteps: [new ExecuteStep()],
    });

    await wizard.prompt();
    if (!canSaveEdit(clusterId, epoch)) {
        void window.showErrorMessage(l10n.t('This connection changed. Refresh the tree and try again.'));
        return;
    }
    const changed =
        wizardContext.newConnectionString &&
        wizardContext.newConnectionString !== wizardContext.originalConnectionString
            ? await saveConnectionEdit(
                  node,
                  async (isCurrent) => {
                      wizardContext.isRecoveryCurrent = isCurrent;
                      await wizard.execute();
                      return wizardContext.connectionStringSaved === true;
                  },
                  { canStart: () => canSaveEdit(clusterId, epoch) },
              )
            : false;
    if (recovering && changed && wizardContext.connectionStringSaved) {
        ext.connectionsBranchDataProvider.resetNodeErrorState(node.id);
        node.lastConnectionFailureReason = undefined;
        node.lastConnectionOutcome = undefined;
    }

    await refreshView(context, Views.ConnectionsView);
}

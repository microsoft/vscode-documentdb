/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { AzureWizardExecuteStep } from '@microsoft/vscode-azext-utils';
import * as l10n from '@vscode/l10n';
import { window } from 'vscode';
import { ext } from '../../../extensionVariables';
import { CliSharingService } from '../../../services/cliSharing/CliSharingService';
import { ConnectionStorageService, ConnectionType } from '../../../services/connectionStorageService';
import {
    refreshParentInConnectionsView,
    withConnectionsViewProgress,
} from '../../../tree/connections-view/connectionsViewHelpers';
import { nonNullValue } from '../../../utils/nonNull';
import { type RenameConnectionWizardContext } from './RenameConnectionWizardContext';

export class ExecuteStep extends AzureWizardExecuteStep<RenameConnectionWizardContext> {
    public priority: number = 100;

    public async execute(context: RenameConnectionWizardContext): Promise<void> {
        const resourceType =
            context.storageZone ?? (context.isEmulator ? ConnectionType.Emulators : ConnectionType.Clusters);
        // Set telemetry properties
        context.telemetry.properties.connectionType = resourceType;

        await withConnectionsViewProgress(async () => {
            const connection = await ConnectionStorageService.get(context.storageId, resourceType);

            if (connection) {
                connection.name = nonNullValue(
                    context.newConnectionName,
                    'context.newConnectionName',
                    'ExecuteStep.ts',
                );

                try {
                    await ConnectionStorageService.save(resourceType, connection, true);
                    CliSharingService.rename(context.storageId, connection.name);
                } catch (pushError) {
                    ext.outputChannel.error(l10n.t('Failed to rename connection: {0}', String(pushError)));
                    void window.showErrorMessage(l10n.t('Failed to rename the connection.'));
                }
            } else {
                ext.outputChannel.error(l10n.t('Failed to rename connection: connection not found in storage.'));
                void window.showErrorMessage(l10n.t('Failed to rename the connection.'));
            }

            refreshParentInConnectionsView(context.treeItemPath);
        });
    }

    public shouldExecute(context: RenameConnectionWizardContext): boolean {
        return !!context.newConnectionName && context.newConnectionName !== context.originalConnectionName;
    }
}

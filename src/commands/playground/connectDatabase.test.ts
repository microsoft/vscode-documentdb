/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type IActionContext } from '@microsoft/vscode-azext-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import { ClustersClient } from '../../documentdb/ClustersClient';
import { PLAYGROUND_LANGUAGE_ID } from '../../documentdb/playground/constants';
import { PlaygroundService } from '../../documentdb/playground/PlaygroundService';
import { DatabaseItem } from '../../tree/documentdb/DatabaseItem';
import { pickTreeNode } from '../../utils/pickItem/pickTreeNode';
import { showConnectionInfo } from './connectDatabase';

vi.mock('../../utils/pickItem/pickTreeNode', () => ({ pickTreeNode: vi.fn() }));

describe('playground connection information', () => {
    let service: PlaygroundService;
    let context: IActionContext;
    let sequence = 0;
    let uri: vscode.Uri;
    let clusterId: string;

    beforeEach((): void => {
        vi.clearAllMocks();
        clusterId = `playground-connection-info-${++sequence}`;
        uri = vscode.Uri.parse(`untitled:connection-info-${sequence}.documentdb.js`);
        Object.assign(vscode.window, {
            activeTextEditor: {
                document: {
                    uri,
                    languageId: PLAYGROUND_LANGUAGE_ID,
                },
            } as vscode.TextEditor,
        });
        context = {
            telemetry: { properties: {}, measurements: {} },
            errorHandling: {},
        } as IActionContext;
        service = PlaygroundService.getInstance();
        service.setConnection(uri, {
            clusterId,
            clusterDisplayName: 'Original Cluster',
            databaseName: 'original',
        });
    });

    afterEach((): void => {
        ClustersClient.unlatch(clusterId);
        service.dispose();
        Object.assign(vscode.window, { activeTextEditor: undefined });
        vi.restoreAllMocks();
    });

    it('explains an explicit disconnect without clearing the selected connection', async () => {
        ClustersClient.latch(clusterId, 'userDisconnected');
        expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();

        await showConnectionInfo(context);

        expect(vscode.window.showWarningMessage).toHaveBeenCalledExactlyOnceWith(
            'This connection is disconnected. Reconnect from the tree, then run the script again.',
            { modal: true },
            'Connect to a different database…',
        );
        expect(vscode.window.showInformationMessage).not.toHaveBeenCalled();
        expect(pickTreeNode).not.toHaveBeenCalled();
        expect(context.telemetry.properties.reconnectChoice).toBe('dismissed');
        expect(service.getConnection(uri)).toMatchObject({
            clusterId,
            clusterDisplayName: 'Original Cluster',
            databaseName: 'original',
        });
    });

    it('keeps the switch action on the normal picker flow', async () => {
        const replacement = Object.assign(Object.create(DatabaseItem.prototype) as DatabaseItem, {
            cluster: {
                clusterId: `replacement-${sequence}`,
                name: 'Replacement Cluster',
                viewId: 'connectionsView',
            },
            databaseInfo: { name: 'replacement' },
            experience: { api: 'DocumentDB' },
        });
        vi.mocked(vscode.window.showWarningMessage).mockResolvedValue('Connect to a different database…' as never);
        vi.mocked(pickTreeNode).mockResolvedValue(replacement);
        ClustersClient.latch(clusterId, 'userDisconnected');

        await showConnectionInfo(context);

        expect(pickTreeNode).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                leafContextValue: 'treeItem_database',
                telemetrySource: 'playground.connect',
                placeHolder: 'Select a database to connect this playground to',
            }),
        );
        expect(context.telemetry.properties).toMatchObject({
            reconnectChoice: 'switch',
            outcome: 'connected',
            experience: 'DocumentDB',
        });
        expect(service.getConnection(uri)).toMatchObject({
            clusterId: `replacement-${sequence}`,
            clusterDisplayName: 'Replacement Cluster',
            databaseName: 'replacement',
        });
    });
});

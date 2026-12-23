/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { UserCancelledError, type IActionContext } from '@microsoft/vscode-azext-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import { ClustersClient } from '../../documentdb/ClustersClient';
import { getConnectionSurfaces } from '../../documentdb/connectionSurfaces';
import { teardownConnection } from '../../documentdb/connectionTeardown';
import { type PlaygroundEvaluator } from '../../documentdb/playground/PlaygroundEvaluator';
import { getRegisteredShellTerminals } from '../../documentdb/shell/ShellTerminalLinkProvider';
import { Views } from '../../documentdb/Views';
import { ext } from '../../extensionVariables';
import { CliSharingService } from '../../services/cliSharing/CliSharingService';
import { ClusterItemBase } from '../../tree/documentdb/ClusterItemBase';
import { getPlaygroundEvaluators } from '../playground/executePlaygroundCode';
import { refreshAuthenticationNode } from '../retryAuthentication/retryAuthentication';
import { connectDisconnected, disconnect } from './disconnect';

vi.mock('../../documentdb/ClustersClient', () => ({
    ClustersClient: { exists: vi.fn(), hasPendingStartup: vi.fn(), getLatchReason: vi.fn(), unlatch: vi.fn() },
}));
vi.mock('../../documentdb/connectionSurfaces', () => ({ getConnectionSurfaces: vi.fn() }));
vi.mock('../../documentdb/connectionTeardown', () => ({ teardownConnection: vi.fn() }));
vi.mock('../../documentdb/shell/ShellTerminalLinkProvider', () => ({ getRegisteredShellTerminals: vi.fn() }));
vi.mock('../playground/executePlaygroundCode', () => ({ getPlaygroundEvaluators: vi.fn() }));
vi.mock('../../extensionVariables', () => ({ ext: { state: { notifyChildrenChanged: vi.fn() } } }));
vi.mock('../../tree/documentdb/ClusterItemBase', () => ({ ClusterItemBase: class {} }));
vi.mock(import('../retryAuthentication/retryAuthentication'), async (importOriginal) => ({
    ...(await importOriginal()),
    refreshAuthenticationNode: vi.fn(),
}));

function actionContext(): IActionContext {
    return { telemetry: { properties: {}, measurements: {} }, errorHandling: {} } as IActionContext;
}

function clusterNode(viewId: Views = Views.ConnectionsView): ClusterItemBase {
    return Object.assign(Object.create(ClusterItemBase.prototype) as ClusterItemBase, {
        id: `${viewId}/folder/cluster`,
        contextValue: `${viewId};treeItem_documentdbcluster`,
        cluster: { clusterId: 'stable-cluster', treeId: `${viewId}/folder/cluster`, viewId },
    });
}

describe('tree disconnect recovery', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(ClustersClient.exists).mockReturnValue(true);
        vi.mocked(ClustersClient.hasPendingStartup).mockReturnValue(false);
        vi.mocked(ClustersClient.getLatchReason).mockReturnValue(undefined);
        vi.mocked(getConnectionSurfaces).mockReturnValue([]);
        vi.mocked(getPlaygroundEvaluators).mockReturnValue(new Map());
        vi.mocked(getRegisteredShellTerminals).mockReturnValue([]);
    });

    it.each([
        [disconnect, 'connectionRemoved'],
        [connectDisconnected, 'identityChanged'],
    ] as const)(
        '%s rejects removed or changed stale actions after refreshing once',
        async (command, reason): Promise<void> => {
            vi.mocked(ClustersClient.getLatchReason).mockReturnValue(reason);
            if (command === disconnect) {
                vi.mocked(ClustersClient.exists).mockReturnValue(false);
            }
            const context = actionContext();
            const node = clusterNode();

            await command(context, node);

            expect(ClustersClient.getLatchReason).toHaveBeenCalledWith('stable-cluster');
            expect(refreshAuthenticationNode).toHaveBeenCalledExactlyOnceWith(node);
            expect(refreshAuthenticationNode).toHaveBeenCalledBefore(vi.mocked(vscode.window.showErrorMessage));
            expect(vscode.window.showErrorMessage).toHaveBeenCalledExactlyOnceWith(
                'This connection is no longer available for that action. Refresh the tree and try again.',
                { modal: true },
            );
            expect(context.errorHandling.suppressDisplay).toBe(true);
            expect(teardownConnection).not.toHaveBeenCalled();
            expect(ClustersClient.unlatch).not.toHaveBeenCalled();
            expect(ext.state.notifyChildrenChanged).not.toHaveBeenCalled();
            expect(vscode.commands.executeCommand).not.toHaveBeenCalled();
        },
    );

    it.each([undefined, 'credentialsRejected', 'userDisconnected'] as const)(
        'refreshes an obsolete Disconnect quietly for %s',
        async (reason): Promise<void> => {
            const node = clusterNode();
            vi.mocked(ClustersClient.exists).mockReturnValue(false);
            vi.mocked(ClustersClient.getLatchReason).mockReturnValue(reason);

            await disconnect(actionContext(), node);

            expect(refreshAuthenticationNode).toHaveBeenCalledExactlyOnceWith(node);
            expect(vscode.window.showErrorMessage).not.toHaveBeenCalled();
            expect(teardownConnection).not.toHaveBeenCalled();
            expect(ClustersClient.unlatch).not.toHaveBeenCalled();
        },
    );

    it.each([undefined, 'credentialsRejected'] as const)(
        'refreshes an already completed or superseded Reconnect quietly for %s',
        (reason): void => {
            const node = clusterNode();
            vi.mocked(ClustersClient.getLatchReason).mockReturnValue(reason);

            connectDisconnected(actionContext(), node);

            expect(refreshAuthenticationNode).toHaveBeenCalledExactlyOnceWith(node);
            expect(vscode.window.showErrorMessage).not.toHaveBeenCalled();
            expect(ClustersClient.unlatch).not.toHaveBeenCalled();
            expect(ext.state.notifyChildrenChanged).not.toHaveBeenCalled();
        },
    );

    it('disconnects the stable identity and delegates its single refresh to teardown', async (): Promise<void> => {
        const node = clusterNode();
        vi.mocked(teardownConnection).mockImplementationOnce(async (_clusterId, _reason, refresh): Promise<void> => {
            refresh?.();
        });

        await disconnect(actionContext(), node);

        expect(teardownConnection).toHaveBeenCalledExactlyOnceWith(
            'stable-cluster',
            'userDisconnected',
            expect.any(Function),
        );
        expect(refreshAuthenticationNode).toHaveBeenCalledExactlyOnceWith(node);
        expect(vscode.window.showErrorMessage).not.toHaveBeenCalled();
    });

    it('only clears the current user-disconnected latch when reconnecting', (): void => {
        const node = clusterNode();
        vi.mocked(ClustersClient.getLatchReason).mockReturnValue('userDisconnected');

        const context = actionContext();
        connectDisconnected(context, node);

        const requestedId = context.telemetry.properties.requestedStartupCorrelationId;
        expect(requestedId).toEqual(expect.any(String));
        expect(ClustersClient.unlatch).toHaveBeenCalledExactlyOnceWith('stable-cluster', requestedId);
        expect(ext.state.notifyChildrenChanged).toHaveBeenCalledExactlyOnceWith(node.id);
        expect(refreshAuthenticationNode).not.toHaveBeenCalled();
        expect(vscode.window.showErrorMessage).not.toHaveBeenCalled();
    });

    it.each([disconnect, connectDisconnected])(
        '%s leaves unsupported stale Workspace nodes untouched',
        async (command): Promise<void> => {
            vi.mocked(ClustersClient.getLatchReason).mockReturnValue('connectionRemoved');

            if (command === disconnect) {
                await expect(command(actionContext(), clusterNode(Views.AzureWorkspaceView))).rejects.toBeInstanceOf(
                    UserCancelledError,
                );
            } else {
                command(actionContext(), clusterNode(Views.AzureWorkspaceView));
            }

            expect(refreshAuthenticationNode).not.toHaveBeenCalled();
            expect(vscode.window.showErrorMessage).not.toHaveBeenCalled();
            expect(teardownConnection).not.toHaveBeenCalled();
            expect(ClustersClient.unlatch).not.toHaveBeenCalled();
        },
    );

    it('keeps an absent Disconnect selection cancelled without UI', async (): Promise<void> => {
        await expect(disconnect(actionContext())).rejects.toBeInstanceOf(UserCancelledError);
        expect(refreshAuthenticationNode).not.toHaveBeenCalled();
        expect(vscode.window.showErrorMessage).not.toHaveBeenCalled();
    });

    it.each(['surface', 'startup', 'evaluator', 'shell', 'heldClient'] as const)(
        'does not bypass ordinary Disconnect for a surviving %s on a rejected or absent client',
        async (survivor): Promise<void> => {
            vi.mocked(ClustersClient.exists).mockReturnValue(survivor === 'heldClient');
            vi.mocked(ClustersClient.getLatchReason).mockReturnValue('credentialsRejected');
            vi.mocked(ClustersClient.hasPendingStartup).mockReturnValue(survivor === 'startup');
            if (survivor === 'surface') {
                vi.mocked(getConnectionSurfaces).mockReturnValue([
                    { clusterId: 'stable-cluster', kind: 'documentView', disable: vi.fn(), dispose: vi.fn() },
                ]);
            }
            if (survivor === 'evaluator') {
                vi.mocked(getPlaygroundEvaluators).mockReturnValue(
                    new Map([['stable-cluster', {} as PlaygroundEvaluator]]),
                );
            }
            if (survivor === 'shell') {
                const terminal: vscode.Terminal = {
                    name: 'Test shell',
                    processId: Promise.resolve(undefined),
                    creationOptions: {},
                    exitStatus: undefined,
                    state: { isInteractedWith: false, shell: undefined },
                    shellIntegration: undefined,
                    sendText: vi.fn(),
                    show: vi.fn(),
                    hide: vi.fn(),
                    dispose: vi.fn(),
                };
                const shell: ReturnType<typeof getRegisteredShellTerminals>[number] = {
                    terminal,
                    info: {
                        clusterId: 'stable-cluster',
                        clusterDisplayName: 'Cluster',
                        activeDatabase: 'database',
                        isInitialized: true,
                        isEvaluating: false,
                        workerState: 'ready',
                        authMethod: 'NoAuth',
                        username: undefined,
                    },
                    disconnect: vi.fn(),
                };
                vi.mocked(getRegisteredShellTerminals).mockReturnValue([shell]);
            }
            const node = clusterNode();
            await disconnect(actionContext(), node);
            expect(teardownConnection).toHaveBeenCalledExactlyOnceWith(
                'stable-cluster',
                'userDisconnected',
                expect.any(Function),
            );
            expect(vscode.window.showErrorMessage).not.toHaveBeenCalled();
        },
    );

    it.each([undefined, 'userDisconnected'] as const)(
        'disconnects a connection that is only shared (latch: %s)',
        async (reason): Promise<void> => {
            vi.mocked(ClustersClient.exists).mockReturnValue(false);
            vi.mocked(ClustersClient.getLatchReason).mockReturnValue(reason);
            vi.spyOn(CliSharingService, 'isSharing').mockReturnValueOnce(true);

            await disconnect(actionContext(), clusterNode());

            expect(teardownConnection).toHaveBeenCalledOnce();
        },
    );

    it('leaves credentialsUpdating safely terminal even with surviving surfaces', async (): Promise<void> => {
        vi.mocked(ClustersClient.getLatchReason).mockReturnValue('credentialsUpdating');
        vi.mocked(ClustersClient.hasPendingStartup).mockReturnValue(true);
        const node = clusterNode();
        await disconnect(actionContext(), node);
        expect(refreshAuthenticationNode).toHaveBeenCalledExactlyOnceWith(node);
        expect(teardownConnection).not.toHaveBeenCalled();
        expect(vscode.window.showErrorMessage).not.toHaveBeenCalled();
    });
});

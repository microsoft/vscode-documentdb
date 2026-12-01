/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createTestActionContext, type IActionContext } from '@microsoft/vscode-azext-utils';
import { createTextDocument } from 'jest-mock-vscode';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import {
    newPlaygroundWithContent,
    type NewPlaygroundWithContentParams,
} from '../../../../commands/playground/newPlayground';
import { ClustersClient, type ConnectionBinding } from '../../../../documentdb/ClustersClient';
import { retireConnectionBindings } from '../../../../documentdb/connectionBindingRetirement';
import { PLAYGROUND_LANGUAGE_ID } from '../../../../documentdb/playground/constants';
import { PlaygroundService } from '../../../../documentdb/playground/PlaygroundService';
import { API } from '../../../../DocumentDBExperiences';
import { createCallerFactory } from '../../../_integration/trpc';
import { type RouterContext as CollectionRouterContext } from '../collectionViewRouter';
import { indexViewRouter } from './indexViewRouter';

const mocks = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock('../../../../documentdb/ClusterSession', () => ({ ClusterSession: { getSession: mocks.getSession } }));
vi.mock('../../../../extensionVariables', () => ({
    ext: { outputChannel: { trace: vi.fn() } },
}));
vi.mock('../../../_integration/trpc', async () => {
    const { initWebviewTrpc } = await import('@microsoft/vscode-ext-webview');
    const { createCallerFactory, publicProcedure, router, mergeRouters } = initWebviewTrpc();
    return {
        createCallerFactory,
        publicProcedure,
        publicProcedureWithTelemetry: publicProcedure,
        router,
        mergeRouters,
    };
});

const callIndexes = createCallerFactory(indexViewRouter);
const identity = {
    kind: 'entra',
    providerId: 'microsoft',
    accountId: 'original-account',
    accountLabel: 'Original account',
    tenantId: 'tenant',
} as const;
let sequence = 0;
let binding: ConnectionBinding;
let service: PlaygroundService;
let document: vscode.TextDocument;
let actionContext: IActionContext;

beforeEach(async (): Promise<void> => {
    actionContext = await createTestActionContext();
    binding = { clusterId: `index-playground-${++sequence}`, fingerprint: 'original', generation: 1 };
    const uri = vscode.Uri.parse(`untitled:index-handoff-${sequence}.documentdb.js`);
    document = createTextDocument(
        uri,
        "db.getCollection('records').createIndex({ active: 1 })",
        PLAYGROUND_LANGUAGE_ID,
    );
    vi.spyOn(vscode.Uri, 'file').mockReturnValue(uri);
    vi.spyOn(vscode.workspace, 'applyEdit').mockClear().mockResolvedValue(true);
    vi.spyOn(vscode.workspace, 'openTextDocument').mockClear().mockResolvedValue(document);
    vi.spyOn(vscode.window, 'showTextDocument')
        .mockClear()
        .mockResolvedValue({ document } as vscode.TextEditor);
    vi.spyOn(vscode.window, 'showWarningMessage').mockClear().mockResolvedValue(undefined);
    vi.spyOn(ClustersClient, 'getBinding').mockReturnValue(binding);
    vi.spyOn(ClustersClient, 'getLastVerifiedIdentity').mockReturnValue(identity);
    mocks.getSession.mockReturnValue({
        getBinding: () => binding,
        getEpoch: () => 1,
        getClient: vi.fn().mockResolvedValue(undefined),
        assertCurrent: vi.fn(),
    });
    service = PlaygroundService.getInstance();
    vi.spyOn(service, 'setConnectionFromHost');
    vi.spyOn(vscode.commands, 'executeCommand')
        .mockClear()
        .mockImplementation(async (_command, ...args) => {
            await newPlaygroundWithContent(actionContext, args[0] as NewPlaygroundWithContentParams);
            return undefined;
        });
});

afterEach((): void => {
    service.dispose();
    vi.restoreAllMocks();
});

it.each([
    ['open', 'different'],
    ['show', 'same'],
    ['show', 'disconnect'],
    ['show', 'live'],
] as const)(
    'fences the prepared index Playground binding when %s pauses across %s replacement',
    async (boundary, replacement): Promise<void> => {
        let release!: () => void;
        const pause = new Promise<void>((resolve): void => {
            release = resolve;
        });
        if (boundary === 'open') {
            vi.mocked(vscode.workspace.openTextDocument).mockImplementationOnce(async () => {
                await pause;
                return document;
            });
        } else {
            vi.mocked(vscode.window.showTextDocument).mockImplementationOnce(async () => {
                await pause;
                return { document } as vscode.TextEditor;
            });
        }
        const context: CollectionRouterContext & { actionContext: IActionContext } = {
            dbExperience: API.DocumentDB,
            webviewName: 'collectionView',
            sessionId: 'index-session',
            clusterId: binding.clusterId,
            clusterDisplayName: 'Cluster',
            viewId: 'connectionsView',
            databaseName: 'database',
            collectionName: 'records',
            describeUnavailable: vi.fn(),
            closeView: vi.fn(),
            actionContext,
        };
        const pending = callIndexes(context).openCreateInPlayground({ fields: [{ field: 'active', type: 'asc' }] });
        await vi.waitFor(() =>
            expect(
                boundary === 'open' ? vscode.workspace.openTextDocument : vscode.window.showTextDocument,
            ).toHaveBeenCalledOnce(),
        );
        if (replacement !== 'live') {
            retireConnectionBindings(binding.clusterId, binding.generation, 'userDisconnected');
        }
        vi.mocked(ClustersClient.getBinding).mockReturnValue(
            replacement === 'disconnect'
                ? undefined
                : {
                      ...binding,
                      fingerprint: replacement === 'different' ? 'replacement' : binding.fingerprint,
                      generation: 2,
                  },
        );
        release();
        await expect(pending).resolves.toEqual({ ok: true });

        if (replacement === 'live') {
            expect(service.setConnectionFromHost).toHaveBeenCalledOnce();
            expect(service.getConnection(document.uri)).toMatchObject({
                fingerprint: binding.fingerprint,
                entraIdentity: identity,
            });
        } else {
            expect(service.setConnectionFromHost).not.toHaveBeenCalled();
            expect(service.getConnection(document.uri)).toBeUndefined();
        }
        expect(vscode.window.showTextDocument).toHaveBeenCalledWith(document, { preview: true });
        expect(vscode.commands.executeCommand).toHaveBeenCalledExactlyOnceWith(
            'vscode-documentdb.command.playground.new.withContent',
            expect.objectContaining({ content: expect.stringContaining('createIndex') }),
        );
    },
);

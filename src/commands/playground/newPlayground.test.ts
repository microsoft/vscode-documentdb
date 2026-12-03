/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createTestActionContext, type IActionContext } from '@microsoft/vscode-azext-utils';
import { createTextDocument } from 'jest-mock-vscode';
import * as vscode from 'vscode';
import { modifierKey } from '../../constants';
import { ClustersClient, type ConnectionBinding, type DatabaseItemModel } from '../../documentdb/ClustersClient';
import { retireConnectionBindings } from '../../documentdb/connectionBindingRetirement';
import { PLAYGROUND_LANGUAGE_ID } from '../../documentdb/playground/constants';
import { PlaygroundService } from '../../documentdb/playground/PlaygroundService';
import { DocumentDBExperience } from '../../DocumentDBExperiences';
import { DatabaseItem } from '../../tree/documentdb/DatabaseItem';
import { type BaseClusterModel, type TreeCluster } from '../../tree/models/BaseClusterModel';
import {
    buildPlaygroundHeader,
    createPlaygroundFileName,
    newPlayground,
    newPlaygroundWithContent,
    type PlaygroundHandoffOrigin,
} from './newPlayground';

vi.mock('../../extensionVariables', () => ({
    ext: { outputChannel: { trace: vi.fn() } },
}));

function playgroundDocument(fileName: string): vscode.TextDocument {
    return {
        fileName,
        languageId: PLAYGROUND_LANGUAGE_ID,
        uri: {
            fsPath: fileName,
            path: fileName,
        },
    } as vscode.TextDocument;
}

function javascriptDocument(fileName: string): vscode.TextDocument {
    return {
        fileName,
        languageId: 'javascript',
        uri: {
            fsPath: fileName,
            path: fileName,
        },
    } as vscode.TextDocument;
}

describe('Playground origin handoffs', () => {
    let sequence = 0;
    let context: IActionContext;
    let binding: ConnectionBinding;
    let service: PlaygroundService;
    let doc: vscode.TextDocument;
    const identity = {
        kind: 'entra',
        providerId: 'microsoft',
        accountId: 'original-account',
        accountLabel: 'Original account',
        tenantId: 'tenant',
    } as const;

    beforeEach(async (): Promise<void> => {
        context = await createTestActionContext();
        binding = { clusterId: `playground-handoff-${++sequence}`, fingerprint: 'original', generation: 1 };
        const uri = vscode.Uri.parse(`untitled:handoff-${sequence}.documentdb.js`);
        doc = createTextDocument(uri, "db.getCollection('records').find({})", PLAYGROUND_LANGUAGE_ID);
        vi.spyOn(vscode.Uri, 'file').mockReturnValue(uri);
        vi.spyOn(vscode.workspace, 'applyEdit').mockClear().mockResolvedValue(true);
        vi.spyOn(vscode.workspace, 'openTextDocument').mockClear().mockResolvedValue(doc);
        vi.spyOn(vscode.window, 'showTextDocument')
            .mockClear()
            .mockResolvedValue({ document: doc } as vscode.TextEditor);
        vi.spyOn(vscode.window, 'showWarningMessage').mockClear().mockResolvedValue(undefined);
        vi.spyOn(ClustersClient, 'getBinding').mockReturnValue(binding);
        vi.spyOn(ClustersClient, 'getLastVerifiedIdentity').mockReturnValue(identity);
        vi.spyOn(ClustersClient, 'getExpectedFingerprint').mockReturnValue(binding.fingerprint);
        vi.spyOn(ClustersClient, 'getEpoch').mockReturnValue(1);
        vi.spyOn(ClustersClient, 'getLatchReason').mockReturnValue(undefined);
        service = PlaygroundService.getInstance();
        vi.spyOn(service, 'setConnectionFromHost');
        vi.spyOn(service, 'removeConnection');
    });

    afterEach((): void => {
        service.dispose();
        vi.restoreAllMocks();
    });

    function open(origin: PlaygroundHandoffOrigin): Promise<void> {
        return newPlaygroundWithContent(context, {
            clusterId: binding.clusterId,
            clusterDisplayName: 'Cluster',
            databaseName: 'database',
            content: "db.getCollection('records').find({})",
            origin,
        });
    }

    function treeNode(): DatabaseItem {
        return {
            cluster: { clusterId: binding.clusterId, name: 'Cluster', viewId: 'connectionsView' },
            databaseInfo: { name: 'database' },
            experience: { api: 'DocumentDB' },
        } as unknown as DatabaseItem;
    }

    it.each([
        ['binding', 'open', 'different'],
        ['binding', 'show', 'same'],
        ['tree', 'open', 'same'],
        ['tree', 'show', 'different'],
        ['shell', 'open', 'different'],
        ['shell', 'show', 'same'],
        ['binding', 'show', 'disconnect'],
        ['saved', 'open', 'same'],
    ] as const)(
        'leaves the %s draft unbound when %s pauses across %s explicit session end',
        async (source, boundary, replacement): Promise<void> => {
            let release!: () => void;
            const pause = new Promise<void>((resolve): void => {
                release = resolve;
            });
            if (boundary === 'open') {
                vi.mocked(vscode.workspace.openTextDocument).mockImplementationOnce(async () => {
                    await pause;
                    return doc;
                });
            } else {
                vi.mocked(vscode.window.showTextDocument).mockImplementationOnce(async () => {
                    await pause;
                    return { document: doc } as vscode.TextEditor;
                });
            }
            let shellCurrent = true;
            let origin: PlaygroundHandoffOrigin = { kind: 'binding', binding, entraIdentity: identity };
            if (source === 'shell') {
                origin = {
                    kind: 'shell',
                    fingerprint: binding.fingerprint,
                    entraIdentity: identity,
                    isCurrent: () => shellCurrent,
                };
            } else if (source === 'saved') {
                origin = { kind: 'saved', epoch: 1 };
            }
            const pending = source === 'tree' ? newPlayground(context, treeNode()) : open(origin);
            await vi.waitFor(() =>
                expect(
                    boundary === 'open' ? vscode.workspace.openTextDocument : vscode.window.showTextDocument,
                ).toHaveBeenCalledOnce(),
            );
            // Simulate the open-document listener restoring a remembered untitled binding.
            service.setConnection(doc.uri, {
                clusterId: binding.clusterId,
                clusterDisplayName: 'Cluster',
                databaseName: 'database',
            });
            retireConnectionBindings(binding.clusterId, binding.generation);
            shellCurrent = false;
            vi.mocked(ClustersClient.getEpoch).mockReturnValue(2);
            if (replacement === 'disconnect') {
                vi.mocked(ClustersClient.getBinding).mockReturnValue(undefined);
            } else {
                vi.mocked(ClustersClient.getBinding).mockReturnValue({
                    ...binding,
                    fingerprint: replacement === 'different' ? 'replacement' : binding.fingerprint,
                    generation: 2,
                });
            }
            release();
            await pending;

            expect(service.setConnectionFromHost).not.toHaveBeenCalled();
            expect(service.removeConnection).toHaveBeenCalledExactlyOnceWith(doc.uri);
            expect(service.getConnection(doc.uri)).toBeUndefined();
            expect(vscode.workspace.applyEdit).toHaveBeenCalledOnce();
            expect(vscode.window.showTextDocument).toHaveBeenCalledWith(doc, { preview: true });
            expect(vscode.window.showWarningMessage).toHaveBeenCalledOnce();
        },
    );

    it.each(['binding', 'shell'] as const)(
        'preserves the original %s pin across same-account repair during document display',
        async (source): Promise<void> => {
            let release!: () => void;
            const pause = new Promise<void>((resolve): void => {
                release = resolve;
            });
            vi.mocked(vscode.window.showTextDocument).mockImplementationOnce(async () => {
                await pause;
                return { document: doc } as vscode.TextEditor;
            });
            const pending = open(
                source === 'binding'
                    ? { kind: 'binding', binding, entraIdentity: identity }
                    : {
                          kind: 'shell',
                          fingerprint: binding.fingerprint,
                          entraIdentity: identity,
                          isCurrent: () => true,
                      },
            );
            await vi.waitFor(() => expect(vscode.window.showTextDocument).toHaveBeenCalledOnce());
            vi.mocked(ClustersClient.getEpoch).mockReturnValue(2);
            vi.mocked(ClustersClient.getBinding).mockReturnValue({ ...binding, generation: 2 });
            vi.mocked(ClustersClient.getLatchReason).mockReturnValue('signInRequired');
            release();
            await pending;

            expect(service.setConnectionFromHost).toHaveBeenCalledOnce();
            expect(service.getConnection(doc.uri)).toMatchObject({
                fingerprint: binding.fingerprint,
                entraIdentity: identity,
            });
            expect(service.removeConnection).not.toHaveBeenCalled();
        },
    );

    it('never binds an anonymous handoff or retains its restored authenticated binding', async (): Promise<void> => {
        service.setConnection(doc.uri, {
            clusterId: binding.clusterId,
            clusterDisplayName: 'Cluster',
            databaseName: 'database',
        });
        await open({ kind: 'none' });

        expect(service.setConnectionFromHost).not.toHaveBeenCalled();
        expect(service.getConnection(doc.uri)).toBeUndefined();
        expect(ClustersClient.getExpectedFingerprint).not.toHaveBeenCalled();
        expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();
    });

    it('binds a normal saved tree selection once through the existing host capture API', async (): Promise<void> => {
        vi.mocked(ClustersClient.getBinding).mockReturnValueOnce(undefined);
        await newPlayground(context, treeNode());

        expect(service.setConnectionFromHost).toHaveBeenCalledOnce();
        expect(service.getConnection(doc.uri)?.fingerprint).toBe(binding.fingerprint);
    });

    it('still permits an explicit connection re-pick after rejecting an old handoff', async (): Promise<void> => {
        retireConnectionBindings(binding.clusterId, binding.generation);
        vi.mocked(ClustersClient.getBinding).mockReturnValue({
            ...binding,
            fingerprint: 'replacement',
            generation: 2,
        });
        await open({ kind: 'binding', binding, entraIdentity: identity });
        expect(service.getConnection(doc.uri)).toBeUndefined();
        expect(service.setConnectionFromHost).not.toHaveBeenCalled();

        const replacementIdentity = { ...identity, accountId: 'replacement-account' };
        vi.mocked(ClustersClient.getLastVerifiedIdentity).mockReturnValue(replacementIdentity);
        service.setConnectionFromHost(doc.uri, {
            clusterId: binding.clusterId,
            clusterDisplayName: 'Cluster',
            databaseName: 'database',
        });

        expect(service.setConnectionFromHost).toHaveBeenCalledOnce();
        expect(service.getConnection(doc.uri)).toMatchObject({
            fingerprint: 'replacement',
            entraIdentity: replacementIdentity,
        });
    });
});

describe('createPlaygroundFileName', () => {
    it('uses cluster and collection context when provided', () => {
        const fileName = createPlaygroundFileName([], {
            clusterDisplayName: 'my-cluster',
            databaseOrCollectionName: 'users',
        });
        expect(fileName).toBe('my-cluster_users.documentdb.js');
    });

    it('sanitizes invalid filename characters and whitespace', () => {
        const fileName = createPlaygroundFileName([], {
            clusterDisplayName: 'prod/eu:1',
            databaseOrCollectionName: 'orders 2026?',
        });

        expect(fileName).toBe('prod-eu-1_orders-2026.documentdb.js');
    });

    it('adds a numeric suffix when the contextual filename is already open', () => {
        const fileName = createPlaygroundFileName(
            [
                playgroundDocument('C:\\workspace\\my-cluster_users.documentdb.js'),
                playgroundDocument('C:\\workspace\\my-cluster_users-2.documentdb.js'),
                javascriptDocument('C:\\workspace\\my-cluster_users-3.documentdb.js'),
            ],
            {
                clusterDisplayName: 'my-cluster',
                databaseOrCollectionName: 'users',
            },
        );

        // Dedup checks ALL open documents (including non-playground) because VS Code rejects
        // applyEdit on an untitled URI that already exists, regardless of language.
        expect(fileName).toBe('my-cluster_users-4.documentdb.js');
    });

    it('falls back to generic numbering when context is missing', () => {
        const fileName = createPlaygroundFileName([
            playgroundDocument('C:\\workspace\\playground-1.documentdb.js'),
            playgroundDocument('C:\\workspace\\my-cluster_users.documentdb.js'),
        ]);

        expect(fileName).toBe('playground-2.documentdb.js');
    });

    it('skips taken slots in the generic fallback (counter cannot collide)', () => {
        const fileName = createPlaygroundFileName([
            playgroundDocument('C:\\workspace\\playground-1.documentdb.js'),
            playgroundDocument('C:\\workspace\\playground-3.documentdb.js'),
        ]);

        // playground-2 is free even though two playgrounds are open — old logic would have
        // produced playground-3 (a collision).
        expect(fileName).toBe('playground-2.documentdb.js');
    });

    it('falls back to generic numbering when context sanitizes to empty', () => {
        const fileName = createPlaygroundFileName([playgroundDocument('C:\\workspace\\playground-1.documentdb.js')], {
            clusterDisplayName: '///',
            databaseOrCollectionName: '***',
        });

        expect(fileName).toBe('playground-2.documentdb.js');
    });
});

describe('buildPlaygroundHeader', () => {
    let service: PlaygroundService | undefined;

    afterEach(() => {
        service?.dispose();
        vi.restoreAllMocks();
    });

    it('preserves shortcut guidance and adds palette and context-menu discovery', () => {
        expect(buildPlaygroundHeader('my-cluster')).toEqual([
            '// Query Playground: my-cluster',
            '//',
            `// Use ${modifierKey}+Enter to run the current block or ${modifierKey}+Shift+Enter to run the entire file`,
            '// Use the Command Palette (Query Playground) or the editor context menu for all actions.',
            '// Note: when running multiple statements, only the last result is displayed',
            '',
        ]);
    });

    it('uses the shared header for tree-node and provided-content playgrounds', async () => {
        const insertedContent: string[] = [];
        vi.spyOn(vscode.WorkspaceEdit.prototype, 'insert').mockImplementation(
            (_uri: vscode.Uri, _position: vscode.Position, content: string): void => {
                insertedContent.push(content);
            },
        );
        vi.spyOn(vscode.workspace, 'applyEdit').mockResolvedValue(true);
        vi.spyOn(vscode.workspace, 'openTextDocument').mockResolvedValue({
            uri: vscode.Uri.file('playground.documentdb.js'),
        } as vscode.TextDocument);
        vi.spyOn(vscode.window, 'showTextDocument').mockResolvedValue({} as vscode.TextEditor);
        service = PlaygroundService.getInstance();
        const setConnection = vi.spyOn(service, 'setConnection').mockImplementation(() => undefined);

        const context = {
            telemetry: { properties: {}, measurements: {} },
        } as IActionContext;
        const cluster: TreeCluster<BaseClusterModel> = {
            clusterId: 'cluster-id',
            dbExperience: DocumentDBExperience,
            name: 'tree-cluster',
            treeId: 'cluster-id',
            viewId: 'connections',
        };
        const databaseInfo: DatabaseItemModel = { name: 'database' };
        const treeNode = new DatabaseItem(cluster, databaseInfo);

        await newPlayground(context, treeNode);
        await newPlaygroundWithContent(context, {
            clusterId: 'cluster-id',
            clusterDisplayName: 'content-cluster',
            databaseName: 'database',
            content: 'db.users.find({})',
            origin: { kind: 'saved', epoch: ClustersClient.getEpoch('cluster-id') },
        });

        expect(insertedContent).toHaveLength(2);
        expect(setConnection).toHaveBeenCalledTimes(2);
        expect(insertedContent[0]).toBe(
            [...buildPlaygroundHeader('tree-cluster'), "db.getCollection('collectionName').find({ })", ''].join('\n'),
        );
        expect(insertedContent[1]).toBe(
            [...buildPlaygroundHeader('content-cluster'), 'db.users.find({})', ''].join('\n'),
        );
    });
});

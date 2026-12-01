/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import { PlaygroundService } from './PlaygroundService';
import { type PlaygroundConnection } from './types';

// Access the vscode mock (aliased to test/vitest/vscode.ts)
import * as vscode from 'vscode';

import { ClustersClient } from '../ClustersClient';
import { CredentialCache } from '../CredentialCache';
import { PLAYGROUND_LANGUAGE_ID, PlaygroundCommandIds } from './constants';

vi.mock('../CredentialCache', () => ({
    CredentialCache: { hasCredentials: vi.fn() },
}));

const hasCredentialsMock = CredentialCache.hasCredentials as Mock;

describe('PlaygroundService', () => {
    let service: PlaygroundService;
    let latchTestSequence = 0;
    const latchedClusterIds = new Set<string>();

    const mockUri = { toString: () => 'untitled:playground-1.documentdb.js' } as vscode.Uri;

    function latch(clusterId: string, reason: Parameters<typeof ClustersClient.latch>[1]): void {
        latchedClusterIds.add(clusterId);
        ClustersClient.latch(clusterId, reason);
    }

    function uniqueLatchClusterId(prefix: string): string {
        return `${prefix}-${++latchTestSequence}`;
    }

    function getCloseDocHandler(): (doc: Partial<vscode.TextDocument>) => void {
        const calls = vi.mocked(vscode.workspace.onDidCloseTextDocument).mock.calls;
        return calls[calls.length - 1][0];
    }

    function getOpenDocHandler(): (doc: Partial<vscode.TextDocument>) => void {
        const calls = vi.mocked(vscode.workspace.onDidOpenTextDocument).mock.calls;
        return calls[calls.length - 1][0];
    }

    beforeEach(() => {
        // Reset singleton between tests
        service = PlaygroundService.getInstance();
    });

    afterEach(() => {
        for (const clusterId of latchedClusterIds) {
            ClustersClient.unlatch(clusterId);
        }
        latchedClusterIds.clear();
        service.dispose();
        Object.assign(vscode.window, { activeTextEditor: undefined });
        vi.restoreAllMocks();
    });

    describe('singleton', () => {
        it('returns the same instance on repeated calls', () => {
            const second = PlaygroundService.getInstance();
            expect(second).toBe(service);
        });

        it('creates a new instance after dispose', () => {
            service.dispose();
            const fresh = PlaygroundService.getInstance();
            expect(fresh).not.toBe(service);
            service = fresh; // reassign for afterEach cleanup
        });
    });

    describe('connection management', () => {
        const connection: PlaygroundConnection = {
            clusterId: 'cluster-123',
            clusterDisplayName: 'MyCluster',
            databaseName: 'orders',
        };

        it('starts disconnected', () => {
            expect(service.isConnected(mockUri)).toBe(false);
            expect(service.getConnection(mockUri)).toBeUndefined();
            expect(service.getDisplayName(mockUri)).toBeUndefined();
        });

        it('setConnection stores the connection for a specific URI', () => {
            service.setConnection(mockUri, connection);
            expect(service.isConnected(mockUri)).toBe(true);
            expect(service.getConnection(mockUri)).toBe(connection);
        });

        it('getDisplayName returns formatted string', () => {
            service.setConnection(mockUri, connection);
            expect(service.getDisplayName(mockUri)).toBe('MyCluster / orders');
        });

        it('removeConnection resets to disconnected', () => {
            service.setConnection(mockUri, connection);
            service.removeConnection(mockUri);
            expect(service.isConnected(mockUri)).toBe(false);
            expect(service.getConnection(mockUri)).toBeUndefined();
        });

        it('clears only removed-cluster selections and remembered bindings with one state change', () => {
            const matchingUri = { toString: () => 'untitled:playground-2.documentdb.js' } as vscode.Uri;
            const otherUri = { toString: () => 'untitled:playground-3.documentdb.js' } as vscode.Uri;
            const otherConnection: PlaygroundConnection = {
                clusterId: 'cluster-456',
                clusterDisplayName: 'OtherCluster',
                databaseName: 'products',
            };
            const doc = {
                uri: mockUri,
                languageId: PLAYGROUND_LANGUAGE_ID,
                getText: () => 'db.orders.find({})',
            } as vscode.TextDocument;
            Object.assign(vscode.window, { activeTextEditor: { document: doc } as vscode.TextEditor });
            service.setConnection(mockUri, connection);
            service.setConnection(matchingUri, connection);
            service.setConnection(otherUri, otherConnection);
            getCloseDocHandler()({ uri: matchingUri, languageId: PLAYGROUND_LANGUAGE_ID });
            const listener = vi.fn();
            service.onDidChangeState(listener);
            const statusBar = vi.mocked(vscode.window.createStatusBarItem).mock.results.at(-1)
                ?.value as vscode.StatusBarItem;
            hasCredentialsMock.mockReturnValue(true);
            hasCredentialsMock.mockClear();

            service.removeConnectionsForCluster(connection.clusterId);

            expect(service.getConnection(mockUri)).toBeUndefined();
            expect(service.getConnection(matchingUri)).toBeUndefined();
            expect(service.getConnection(otherUri)).toBe(otherConnection);
            expect(listener).toHaveBeenCalledTimes(1);
            expect(statusBar.command).toBe(PlaygroundCommandIds.connect);
            expect(statusBar.text).toBe('$(warning) Connect database');
            expect(statusBar.tooltip).toBe('This playground has no connection. Click to connect it to a database.');
            expect(doc.getText()).toBe('db.orders.find({})');

            getOpenDocHandler()({ uri: matchingUri, languageId: PLAYGROUND_LANGUAGE_ID });

            expect(service.getConnection(matchingUri)).toBeUndefined();
            expect(hasCredentialsMock).not.toHaveBeenCalled();
        });

        it('fires onDidChangeState on setConnection', () => {
            const listener = vi.fn();
            service.onDidChangeState(listener);
            service.setConnection(mockUri, connection);
            expect(listener).toHaveBeenCalledTimes(1);
        });

        it('fires onDidChangeState on removeConnection', () => {
            service.setConnection(mockUri, connection);
            const listener = vi.fn();
            service.onDidChangeState(listener);
            service.removeConnection(mockUri);
            expect(listener).toHaveBeenCalledTimes(1);
        });

        it('supports multiple documents with different connections', () => {
            const uri2 = { toString: () => 'untitled:playground-2.documentdb.js' } as vscode.Uri;
            const connection2: PlaygroundConnection = {
                clusterId: 'cluster-456',
                clusterDisplayName: 'OtherCluster',
                databaseName: 'products',
            };

            service.setConnection(mockUri, connection);
            service.setConnection(uri2, connection2);

            expect(service.getConnection(mockUri)).toBe(connection);
            expect(service.getConnection(uri2)).toBe(connection2);
            expect(service.getDisplayName(mockUri)).toBe('MyCluster / orders');
            expect(service.getDisplayName(uri2)).toBe('OtherCluster / products');
        });

        it('captures the host binding when a tree selection is bound', () => {
            const identity = {
                kind: 'entra',
                providerId: 'microsoft',
                accountId: 'account',
                accountLabel: 'Account',
                tenantId: 'tenant',
            } as const;
            vi.spyOn(ClustersClient, 'getBinding').mockReturnValue({
                clusterId: connection.clusterId,
                fingerprint: 'fingerprint',
                generation: 1,
            });
            vi.spyOn(ClustersClient, 'getLastVerifiedIdentity').mockReturnValue(identity);

            const bound = service.setConnectionFromHost(mockUri, connection);

            expect(bound).toEqual({
                ...connection,
                fingerprint: 'fingerprint',
                entraIdentity: identity,
            });
            expect(service.getConnection(mockUri)).toBe(bound);
        });

        it('marks only the explicitly re-picked document for one failed-worker replacement', () => {
            const uri2 = { toString: () => 'untitled:playground-2.documentdb.js' } as vscode.Uri;
            vi.spyOn(ClustersClient, 'getBinding').mockReturnValue({
                clusterId: connection.clusterId,
                fingerprint: 'new-fingerprint',
                generation: 2,
            });
            vi.spyOn(ClustersClient, 'getLastVerifiedIdentity').mockReturnValue(undefined);
            service.setConnection(mockUri, connection);
            service.setConnection(uri2, connection);

            const repicked = service.setConnectionFromHost(mockUri, {
                ...connection,
                databaseName: 'replacement',
            });

            expect(repicked.workerReplacement).toEqual({ fingerprint: 'new-fingerprint' });
            expect(service.getConnection(uri2)).toEqual({
                ...connection,
                fingerprint: 'new-fingerprint',
            });
            expect(service.getConnection(uri2)?.workerReplacement).toBeUndefined();
        });

        it('captures a worker binding only while the original document binding is current', () => {
            service.setConnection(mockUri, connection);
            const replacement = { ...connection, databaseName: 'replacement' };
            const captured = service.captureWorkerBinding(mockUri, connection, {
                fingerprint: 'worker-fingerprint',
            });
            expect(captured?.fingerprint).toBe('worker-fingerprint');

            service.setConnection(mockUri, replacement);
            expect(
                service.captureWorkerBinding(mockUri, connection, {
                    fingerprint: 'stale-fingerprint',
                }),
            ).toBeUndefined();
            expect(service.getConnection(mockUri)).toBe(replacement);
        });

        it('getActiveClusterIds returns all unique cluster IDs', () => {
            const uri2 = { toString: () => 'untitled:playground-2.documentdb.js' } as vscode.Uri;
            const connection2: PlaygroundConnection = {
                clusterId: 'cluster-456',
                clusterDisplayName: 'OtherCluster',
                databaseName: 'products',
            };

            service.setConnection(mockUri, connection);
            service.setConnection(uri2, connection2);

            const ids = service.getActiveClusterIds();
            expect(ids.size).toBe(2);
            expect(ids.has('cluster-123')).toBe(true);
            expect(ids.has('cluster-456')).toBe(true);
        });

        it('hasPlaygroundsForCluster checks for open playgrounds on a cluster', () => {
            service.setConnection(mockUri, connection);
            expect(service.hasPlaygroundsForCluster('cluster-123')).toBe(true);
            expect(service.hasPlaygroundsForCluster('cluster-other')).toBe(false);
        });
    });

    describe('execution state', () => {
        const connection: PlaygroundConnection = {
            clusterId: 'cluster-123',
            clusterDisplayName: 'MyCluster',
            databaseName: 'orders',
        };

        it('starts not executing', () => {
            expect(service.isExecuting()).toBe(false);
            expect(service.isExecuting('cluster-123')).toBe(false);
        });

        it('setExecuting tracks state per cluster and fires event', () => {
            const listener = vi.fn();
            service.onDidChangeState(listener);
            service.setExecuting('cluster-123', true);
            expect(service.isExecuting('cluster-123')).toBe(true);
            expect(service.isExecuting()).toBe(true);
            expect(listener).toHaveBeenCalledTimes(1);
        });

        it('setExecuting(false) clears state for a specific cluster', () => {
            service.setExecuting('cluster-123', true);
            service.setExecuting('cluster-456', true);
            service.setExecuting('cluster-123', false);
            expect(service.isExecuting('cluster-123')).toBe(false);
            expect(service.isExecuting('cluster-456')).toBe(true);
            expect(service.isExecuting()).toBe(true);
        });

        it('isExecutingForUri checks the document connection cluster', () => {
            service.setConnection(mockUri, connection);
            expect(service.isExecutingForUri(mockUri)).toBe(false);
            service.setExecuting('cluster-123', true);
            expect(service.isExecutingForUri(mockUri)).toBe(true);
        });

        it('isExecutingForUri returns false for disconnected documents', () => {
            service.setExecuting('cluster-123', true);
            expect(service.isExecutingForUri(mockUri)).toBe(false);
        });
    });

    describe('StatusBarItem', () => {
        it('creates a StatusBarItem with the showConnectionInfo command', () => {
            // The StatusBarItem is created in the constructor; verify it was configured
            expect(vscode.window.createStatusBarItem).toHaveBeenCalledWith(vscode.StatusBarAlignment.Left, 100);
        });

        it('immediately presents an explicit disconnect and restores the normal display on unlatch', () => {
            const clusterId = uniqueLatchClusterId('playground-status-disconnect');
            const connection: PlaygroundConnection = {
                clusterId,
                clusterDisplayName: 'MyCluster',
                databaseName: 'orders',
            };
            const doc = {
                uri: mockUri,
                languageId: PLAYGROUND_LANGUAGE_ID,
                getText: () => 'db.orders.find({})',
            } as vscode.TextDocument;
            Object.assign(vscode.window, { activeTextEditor: { document: doc } as vscode.TextEditor });
            const statusBar = vi.mocked(vscode.window.createStatusBarItem).mock.results.at(-1)
                ?.value as vscode.StatusBarItem;
            service.setConnection(mockUri, connection);
            const stateChanged = vi.fn();
            service.onDidChangeState(stateChanged);

            latch(clusterId, 'userDisconnected');

            expect(stateChanged).toHaveBeenCalledTimes(1);
            expect(statusBar.text).toBe('$(warning) Disconnected');
            expect(statusBar.tooltip).toBe(
                'This connection is disconnected. Reconnect from the tree, then run the script again.',
            );
            expect(statusBar.command).toBe(PlaygroundCommandIds.showConnectionInfo);
            expect(service.getConnection(mockUri)).toBe(connection);
            expect(service.isConnected(mockUri)).toBe(true);
            expect(service.isExecuting()).toBe(false);
            expect(doc.getText()).toBe('db.orders.find({})');

            ClustersClient.unlatch(clusterId);

            expect(stateChanged).toHaveBeenCalledTimes(2);
            expect(statusBar.text).toBe('$(plug) MyCluster / orders');
            expect(statusBar.tooltip).toBe('Query Playground connected to MyCluster / orders');
            expect(service.getConnection(mockUri)).toBe(connection);
            expect(service.isExecuting()).toBe(false);
        });

        it.each(['signInRequired', 'unreachable', 'identityChanged'] as const)(
            'does not label the %s hold as an explicit disconnect',
            (reason) => {
                const clusterId = uniqueLatchClusterId(`playground-status-${reason}`);
                const connection: PlaygroundConnection = {
                    clusterId,
                    clusterDisplayName: 'MyCluster',
                    databaseName: 'orders',
                };
                Object.assign(vscode.window, {
                    activeTextEditor: {
                        document: { uri: mockUri, languageId: PLAYGROUND_LANGUAGE_ID },
                    } as vscode.TextEditor,
                });
                const statusBar = vi.mocked(vscode.window.createStatusBarItem).mock.results.at(-1)
                    ?.value as vscode.StatusBarItem;
                service.setConnection(mockUri, connection);

                latch(clusterId, reason);

                expect(service.isUserDisconnected(mockUri)).toBe(false);
                expect(statusBar.text).toBe('$(plug) MyCluster / orders');
                expect(statusBar.tooltip).toBe('Query Playground connected to MyCluster / orders');
            },
        );
    });

    describe('onDidCloseTextDocument cleanup', () => {
        const connection: PlaygroundConnection = {
            clusterId: 'cluster-123',
            clusterDisplayName: 'MyCluster',
            databaseName: 'orders',
        };

        function getCloseDocHandler(): (doc: Partial<vscode.TextDocument>) => void {
            const calls = (vscode.workspace.onDidCloseTextDocument as Mock).mock.calls;
            // Find the callback registered by PlaygroundService
            const lastCall = calls[calls.length - 1];
            return lastCall[0] as (doc: Partial<vscode.TextDocument>) => void;
        }

        it('removes connection when a playground document is closed', () => {
            service.setConnection(mockUri, connection);
            expect(service.isConnected(mockUri)).toBe(true);

            const handler = getCloseDocHandler();
            handler({
                uri: mockUri,
                languageId: 'documentdb-playground',
            });

            expect(service.isConnected(mockUri)).toBe(false);
            expect(service.getConnection(mockUri)).toBeUndefined();
        });

        it('fires onDidChangeState when document is closed', () => {
            service.setConnection(mockUri, connection);
            const listener = vi.fn();
            service.onDidChangeState(listener);

            const handler = getCloseDocHandler();
            handler({
                uri: mockUri,
                languageId: 'documentdb-playground',
            });

            expect(listener).toHaveBeenCalledTimes(1);
        });

        it('ignores non-playground documents', () => {
            service.setConnection(mockUri, connection);

            const handler = getCloseDocHandler();
            handler({
                uri: mockUri,
                languageId: 'javascript',
            });

            expect(service.isConnected(mockUri)).toBe(true);
        });
    });

    describe('connection transfer on save (untitled→file and file→file Save As)', () => {
        const connection: PlaygroundConnection = {
            clusterId: 'cluster-123',
            clusterDisplayName: 'MyCluster',
            databaseName: 'orders',
        };
        const learnedBinding = {
            fingerprint: 'worker-fingerprint',
            entraIdentity: {
                kind: 'entra',
                providerId: 'microsoft',
                accountId: 'worker-account',
                accountLabel: 'Worker Account',
                tenantId: 'tenant',
            },
        } as const;

        function getSaveDocHandler(): (doc: Partial<vscode.TextDocument>) => void {
            const calls = (vscode.workspace.onDidSaveTextDocument as Mock).mock.calls;
            return calls[calls.length - 1][0] as (doc: Partial<vscode.TextDocument>) => void;
        }

        function setOpenDocuments(docs: Partial<vscode.TextDocument>[]): void {
            Object.defineProperty(vscode.workspace, 'textDocuments', {
                value: docs,
                configurable: true,
            });
        }

        function makeUntitledDoc(uriString: string, text: string): Partial<vscode.TextDocument> {
            return {
                uri: { toString: () => uriString, scheme: 'untitled' } as vscode.Uri,
                languageId: 'documentdb-playground',
                lineCount: text.split('\n').length,
                getText: () => text,
                offsetAt: () => text.length,
            };
        }

        function makeFileDoc(uriString: string, text: string): Partial<vscode.TextDocument> {
            return {
                uri: { toString: () => uriString, scheme: 'file' } as vscode.Uri,
                languageId: 'documentdb-playground',
                lineCount: text.split('\n').length,
                getText: () => text,
                offsetAt: () => text.length,
            };
        }

        afterEach(() => {
            // Reset to an empty document list for other suites
            setOpenDocuments([]);
        });

        it('re-keys the connection onto the saved file document (content match)', () => {
            const content = "// Query Playground: MyCluster\ndb.getCollection('orders').find({ })";
            const untitled = makeUntitledDoc('untitled:/tmp/orders.documentdb.js', content);
            service.setConnection(untitled.uri as vscode.Uri, connection);
            setOpenDocuments([untitled]);

            // The saved file gains a trailing newline (insertFinalNewline) — still matches.
            const fileDoc = makeFileDoc('file:///home/u/orders.documentdb.documentdb.js', content + '\n');
            getSaveDocHandler()(fileDoc);

            expect(service.isConnected(fileDoc.uri as vscode.Uri)).toBe(true);
            expect(service.getConnection(fileDoc.uri as vscode.Uri)).toEqual(connection);
            expect(service.isConnected(untitled.uri as vscode.Uri)).toBe(false);
        });

        it('re-keys the connection on a file→file Save As', () => {
            const content = "// Query Playground: MyCluster\ndb.getCollection('orders').find({ })";
            // The previously-saved file still holds the connection and is still open.
            const oldFile = makeFileDoc('file:///home/u/orders.documentdb.documentdb.js', content);
            service.setConnection(oldFile.uri as vscode.Uri, connection);

            // "Save As" opens the new file (no connection yet) with identical content.
            const newFile = makeFileDoc('file:///home/u/orders-copy.documentdb.documentdb.js', content);
            setOpenDocuments([oldFile, newFile]);
            getSaveDocHandler()(newFile);

            expect(service.isConnected(newFile.uri as vscode.Uri)).toBe(true);
            expect(service.getConnection(newFile.uri as vscode.Uri)).toEqual(connection);
            expect(service.isConnected(oldFile.uri as vscode.Uri)).toBe(false);
        });

        it('remembers the first worker binding at the new URI after Save As', () => {
            hasCredentialsMock.mockReturnValue(true);
            const content = 'db.orders.find({})';
            const source = makeFileDoc('file:///home/u/orders.documentdb.js', content);
            const saved = makeFileDoc('file:///home/u/orders-copy.documentdb.js', content);
            const sourceUri = source.uri as vscode.Uri;
            const savedUri = saved.uri as vscode.Uri;
            const original = service.setConnectionFromHost(sourceUri, connection);
            expect(original.fingerprint).toBeUndefined();
            setOpenDocuments([source, saved]);
            getSaveDocHandler()(saved);
            getCloseDocHandler()(source);
            expect(service.getConnection(savedUri)).toBe(original);

            const bound = service.captureWorkerBinding(sourceUri, original, learnedBinding);

            expect(bound).toEqual({ ...original, ...learnedBinding });
            expect(service.getConnection(savedUri)).toBe(bound);
            getCloseDocHandler()(saved);
            getOpenDocHandler()(saved);
            getOpenDocHandler()(source);
            expect(service.getConnection(savedUri)).toBe(bound);
            expect(service.getConnection(sourceUri)).toBeUndefined();
        });

        it('rejects a worker binding after re-picking the same unpinned target at the saved URI', () => {
            const content = 'db.orders.find({})';
            const source = makeFileDoc('file:///home/u/orders.documentdb.js', content);
            const saved = makeFileDoc('file:///home/u/orders-copy.documentdb.js', content);
            const sourceUri = source.uri as vscode.Uri;
            const savedUri = saved.uri as vscode.Uri;
            const original = service.setConnectionFromHost(sourceUri, connection);
            setOpenDocuments([source, saved]);
            getSaveDocHandler()(saved);
            const repicked = service.setConnectionFromHost(savedUri, original);

            expect(service.captureWorkerBinding(sourceUri, original, learnedBinding)).toBeUndefined();
            expect(repicked).not.toBe(original);
            expect(service.getConnection(savedUri)).toBe(repicked);
            expect(repicked.fingerprint).toBeUndefined();
        });

        it('is a no-op when saving a file that already has a connection (regular save)', () => {
            const content = 'db.orders.find({})';
            const fileDoc = makeFileDoc('file:///home/u/orders.documentdb.documentdb.js', content);
            service.setConnection(fileDoc.uri as vscode.Uri, connection);
            // A second, unconnected playground with identical content is also open.
            const sibling = makeFileDoc('file:///home/u/sibling.documentdb.documentdb.js', content);
            setOpenDocuments([fileDoc, sibling]);

            getSaveDocHandler()(fileDoc);

            // The saved file keeps its own connection; the sibling stays unconnected.
            expect(service.getConnection(fileDoc.uri as vscode.Uri)).toEqual(connection);
            expect(service.isConnected(sibling.uri as vscode.Uri)).toBe(false);
        });

        it('does not transfer when no untitled playground has matching content', () => {
            const untitled = makeUntitledDoc('untitled:/tmp/orders.documentdb.js', 'db.orders.find({})');
            service.setConnection(untitled.uri as vscode.Uri, connection);
            setOpenDocuments([untitled]);

            const fileDoc = makeFileDoc('file:///home/u/other.documentdb.documentdb.js', 'db.products.find({})');
            getSaveDocHandler()(fileDoc);

            expect(service.isConnected(fileDoc.uri as vscode.Uri)).toBe(false);
            expect(service.isConnected(untitled.uri as vscode.Uri)).toBe(true);
        });

        it('does not transfer when the content match is ambiguous (Save All of identical buffers)', () => {
            const content = 'db.orders.find({})';
            const untitledA = makeUntitledDoc('untitled:/tmp/a.documentdb.js', content);
            const untitledB = makeUntitledDoc('untitled:/tmp/b.documentdb.js', content);
            service.setConnection(untitledA.uri as vscode.Uri, connection);
            service.setConnection(untitledB.uri as vscode.Uri, {
                clusterId: 'cluster-999',
                clusterDisplayName: 'Other',
                databaseName: 'misc',
            });
            setOpenDocuments([untitledA, untitledB]);

            const fileDoc = makeFileDoc('file:///home/u/a.documentdb.documentdb.js', content);
            getSaveDocHandler()(fileDoc);

            // Ambiguous → leave everything untouched rather than bind the wrong connection.
            expect(service.isConnected(fileDoc.uri as vscode.Uri)).toBe(false);
            expect(service.isConnected(untitledA.uri as vscode.Uri)).toBe(true);
            expect(service.isConnected(untitledB.uri as vscode.Uri)).toBe(true);
        });

        it('does not transfer when the document exceeds the size cap', () => {
            const huge = 'x'.repeat(1_000_001);
            const untitled = makeUntitledDoc('untitled:/tmp/big.documentdb.js', huge);
            service.setConnection(untitled.uri as vscode.Uri, connection);
            setOpenDocuments([untitled]);

            const fileDoc = makeFileDoc('file:///home/u/big.documentdb.documentdb.js', huge);
            getSaveDocHandler()(fileDoc);

            expect(service.isConnected(fileDoc.uri as vscode.Uri)).toBe(false);
            expect(service.isConnected(untitled.uri as vscode.Uri)).toBe(true);
        });
    });

    describe('in-session binding restore on reopen', () => {
        const connection: PlaygroundConnection = {
            clusterId: 'cluster-123',
            clusterDisplayName: 'MyCluster',
            databaseName: 'orders',
        };

        const reopenDoc: Partial<vscode.TextDocument> = { uri: mockUri, languageId: 'documentdb-playground' };

        beforeEach(() => {
            hasCredentialsMock.mockReset();
        });

        it('restores a remembered binding when the cluster still has credentials', () => {
            hasCredentialsMock.mockReturnValue(true);
            service.setConnection(mockUri, connection);
            getCloseDocHandler()(reopenDoc);
            expect(service.isConnected(mockUri)).toBe(false);

            getOpenDocHandler()(reopenDoc);

            expect(service.isConnected(mockUri)).toBe(true);
            expect(service.getConnection(mockUri)).toEqual(connection);
            expect(hasCredentialsMock).toHaveBeenCalledWith('cluster-123');
        });

        it('does not restore when the cluster has no credentials this session', () => {
            hasCredentialsMock.mockReturnValue(false);
            service.setConnection(mockUri, connection);
            getCloseDocHandler()(reopenDoc);

            getOpenDocHandler()(reopenDoc);

            expect(service.isConnected(mockUri)).toBe(false);
        });

        it('does not restore a binding the user explicitly removed', () => {
            hasCredentialsMock.mockReturnValue(true);
            service.setConnection(mockUri, connection);
            service.removeConnection(mockUri);

            getOpenDocHandler()(reopenDoc);

            expect(service.isConnected(mockUri)).toBe(false);
        });

        it('does nothing when there is no remembered binding', () => {
            hasCredentialsMock.mockReturnValue(true);

            getOpenDocHandler()(reopenDoc);

            expect(service.isConnected(mockUri)).toBe(false);
            expect(hasCredentialsMock).not.toHaveBeenCalled();
        });
    });
});

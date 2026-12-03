/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { beforeEach, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import { getConnectionSurfaces } from '../../../documentdb/connectionSurfaces';
import {
    type AppWebviewController,
    openAppWebview,
    type OpenAppWebviewOptions,
} from '../../_integration/openAppWebview';
import { type DocumentsViewWebviewConfigurationType, openDocumentWebview } from './documentsViewController';
import { type RouterContext } from './documentsViewRouter';

const mocks = vi.hoisted(() => ({
    getBinding: vi.fn(),
    getEpoch: vi.fn(() => 1),
    getLatchReason: vi.fn(),
    resolveBoundClient: vi.fn(),
    assertBindingActive: vi.fn(),
    unlatch: vi.fn(),
    getCredentials: vi.fn(),
    executeCommand: vi.fn(),
    postMessage: vi.fn(),
}));

vi.mock('../../../documentdb/ClustersClient', () => ({ ClustersClient: mocks }));
vi.mock('../../../documentdb/CredentialCache', () => ({ CredentialCache: { getCredentials: mocks.getCredentials } }));
vi.mock('../../_integration/openAppWebview', () => ({ openAppWebview: vi.fn() }));
vi.mock('../../../extensionVariables', async () => {
    const vscodeMock = await import('vscode');
    return { ext: { context: { extensionUri: vscodeMock.Uri.file('/fixture/extension') } } };
});

const clusterId = 'cluster';
const originalBinding = { clusterId, fingerprint: 'identity-a', generation: 1 };
const opened: { readonly dispose: () => void; readonly context: RouterContext }[] = [];

function openPanel(binding = originalBinding, mode: 'add' | 'edit' | 'view' = 'edit'): RouterContext {
    const config: DocumentsViewWebviewConfigurationType = {
        id: 'document',
        clusterId,
        viewId: 'connectionsView',
        databaseName: 'database',
        collectionName: 'collection',
        documentId: '{"$oid":"000000000000000000000001"}',
        mode,
    };
    openDocumentWebview(config, binding);
    return opened.at(-1)?.context as RouterContext;
}

beforeEach((): void => {
    vi.clearAllMocks();
    for (const openedPanel of opened.splice(0)) {
        openedPanel.dispose();
    }
    mocks.getBinding.mockReturnValue(originalBinding);
    mocks.getLatchReason.mockReturnValue(undefined);
    vi.spyOn(vscode.commands, 'executeCommand').mockImplementation(mocks.executeCommand);
    vi.mocked(openAppWebview).mockImplementation(<T>(options: OpenAppWebviewOptions<T>): AppWebviewController<T> => {
        const disposeListeners = new Set<() => void>();
        let disposed = false;
        const dispose = (): void => {
            if (disposed) {
                return;
            }
            disposed = true;
            for (const listener of disposeListeners) {
                listener();
            }
        };
        const context = options.context as RouterContext;
        opened.push({ dispose, context });
        return {
            panel: {
                title: options.title,
                webview: { postMessage: mocks.postMessage },
            },
            isDisposed: false,
            onDisposed: (listener: () => void) => {
                disposeListeners.add(listener);
                return { dispose: () => disposeListeners.delete(listener) } as vscode.Disposable;
            },
            dispose,
        } as unknown as AppWebviewController<T>;
    });
});

it('treats a new document as dirty before reports, and tracks edits per panel', (): void => {
    const first = openPanel(originalBinding, 'add');
    const second = openPanel();
    const [draft, existing] = getConnectionSurfaces(clusterId);
    expect(draft.isDirty?.()).toBe(true);
    expect(existing.isDirty?.()).toBe(false);
    first.setDirty(false);
    second.setDirty(true);
    expect(draft.isDirty?.()).toBe(false);
    expect(existing.isDirty?.()).toBe(true);
});

it.each([
    ['add', true],
    ['edit', true],
    ['view', false],
] as const)('registers %s mode with editable=%s independently of dirty reports', (mode, editable): void => {
    const context = openPanel(originalBinding, mode);
    const [surface] = getConnectionSurfaces(clusterId);

    context.setDirty(false);
    expect(surface.editable).toBe(editable);
    expect(surface.isDirty?.()).toBe(false);
    context.setDirty(true);
    expect(surface.editable).toBe(editable);
    expect(surface.isDirty?.()).toBe(true);
});

it('registers the panel, sends typed disable payloads and unregisters on dispose', (): void => {
    const context = openPanel();
    const [surface] = getConnectionSurfaces(clusterId);

    expect(surface).toMatchObject({ kind: 'documentView' });
    surface.disable('sessionEnded');
    expect(mocks.postMessage).toHaveBeenCalledWith({
        type: 'documentView.connectionUnavailable',
        unavailable: {
            reason: 'sessionEnded',
            title: expect.any(String),
            detail: expect.any(String),
        },
    });

    opened[0].dispose();
    expect(getConnectionSurfaces(clusterId)).toEqual([]);
    expect(context.binding).toBe(originalBinding);
});

it('detaches a kept dirty Document snapshot without discarding its panel or the next registration', (): void => {
    const oldContext = openPanel(originalBinding, 'add');
    const [snapshot] = getConnectionSurfaces(clusterId);
    const oldDispose = vi.spyOn(opened[0], 'dispose');
    snapshot.disable('sessionEnded');
    expect(snapshot.isDirty?.()).toBe(true);
    expect(oldDispose).not.toHaveBeenCalled();
    expect(getConnectionSurfaces(clusterId)).toEqual([]);
    openPanel({ ...originalBinding, generation: 2 });
    const [fresh] = getConnectionSurfaces(clusterId);
    expect(fresh).not.toBe(snapshot);
    opened[0].dispose();
    expect(getConnectionSurfaces(clusterId)).toEqual([fresh]);
    expect(oldContext.binding).toBe(originalBinding);
});

it('closes a retained view without resolving its binding', (): void => {
    const context = openPanel();
    context.describeUnavailable('sessionEnded');

    context.closeView();

    expect(getConnectionSurfaces(clusterId)).toEqual([]);
    expect(mocks.resolveBoundClient).not.toHaveBeenCalled();
    expect(context.binding).toBe(originalBinding);
});

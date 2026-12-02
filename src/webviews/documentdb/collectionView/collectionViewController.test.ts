/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import { DocumentViewMode } from '../../../documentdb/DocumentViewMode';
import { LiveConfigService } from '../../../services/LiveConfigService';
import { settingsKeys } from '../../../settingsKeys';
import { openAppWebview } from '../../_integration/openAppWebview';
import {
    openCollectionWebview,
    registerCollectionViewColumnContextMenuCommands,
    validateCollectionViewColumnWidth,
} from './collectionViewController';
import {
    COLLECTION_VIEW_COLUMN_CONTEXT_MENU_COMMANDS,
    MAX_COLUMN_WIDTH,
} from './components/resultsTab/collectionViewColumnContextMenu';

const state = vi.hoisted(() => new Map<string, unknown>());

vi.mock('vscode', () => ({
    ViewColumn: { One: 1 },
    Uri: { joinPath: vi.fn() },
    commands: { registerCommand: vi.fn() },
    window: { showInputBox: vi.fn() },
}));
vi.mock('../../../extensionVariables', () => ({
    ext: {
        context: {
            globalState: {
                get: (key: string) => state.get(key),
                update: async (key: string, value: unknown) => {
                    state.set(key, value);
                },
            },
        },
    },
}));
vi.mock('../../../services/SettingsService', () => ({
    SettingsService: { getSetting: vi.fn((key: string) => state.get(key)) },
}));
vi.mock('../../_integration/openAppWebview', () => ({ openAppWebview: vi.fn() }));

interface FakeController {
    readonly isDisposed: boolean;
    readonly onDisposed: (handler: () => void) => void;
    readonly panel: { readonly webview: { readonly postMessage: ReturnType<typeof vi.fn> } };
}

function createFakeController(): FakeController {
    return {
        isDisposed: false,
        onDisposed: vi.fn(),
        panel: { webview: { postMessage: vi.fn().mockResolvedValue(true) } },
    };
}

function open(collectionName: string, sessionId = 'session'): FakeController {
    const controller = createFakeController();
    vi.mocked(openAppWebview).mockReturnValueOnce(controller as never);
    openCollectionWebview({
        sessionId,
        clusterId: 'cluster',
        clusterDisplayName: 'Cluster',
        viewId: 'connectionsView',
        databaseName: 'test',
        collectionName,
    });
    return controller;
}

describe('remembered Collection View layout', () => {
    beforeEach(() => {
        state.clear();
        vi.clearAllMocks();
    });

    it('defaults to Table and uses the latest choice when opening or reopening a collection', async () => {
        open('first');
        await LiveConfigService.setCollectionDocumentView(DocumentViewMode.TREE);
        open('second');
        await LiveConfigService.setCollectionDocumentView(DocumentViewMode.JSON);
        open('first');
        await LiveConfigService.setCollectionDocumentView(DocumentViewMode.TABLE);
        open('second');

        expect(vi.mocked(openAppWebview).mock.calls.map(([options]) => options.config)).toEqual([
            expect.objectContaining({ collectionName: 'first', initialDocumentView: DocumentViewMode.TABLE }),
            expect.objectContaining({ collectionName: 'second', initialDocumentView: DocumentViewMode.TREE }),
            expect.objectContaining({ collectionName: 'first', initialDocumentView: DocumentViewMode.JSON }),
            expect.objectContaining({ collectionName: 'second', initialDocumentView: DocumentViewMode.TABLE }),
        ]);
    });

    it('enables the hover highlight opt-out in the webview configuration', () => {
        state.set(settingsKeys.disableHighlightOnHover, true);

        open('hover-disabled');

        expect(vi.mocked(openAppWebview).mock.calls[0]?.[0].config).toEqual(
            expect.objectContaining({ disableHighlightOnHover: true }),
        );
    });

    it('defaults the hover highlight opt-out to false when the setting is unset', () => {
        open('hover-enabled');

        expect(vi.mocked(openAppWebview).mock.calls[0]?.[0].config).toEqual(
            expect.objectContaining({ disableHighlightOnHover: false }),
        );
    });
});

describe('Collection View column header commands', () => {
    beforeEach(() => {
        state.clear();
        vi.clearAllMocks();
    });

    it('prompts on the host with the rendered width and posts an exact explicit width', async () => {
        const handlers = new Map<string, (context: unknown) => Promise<void>>();
        vi.mocked(vscode.commands.registerCommand).mockImplementation((commandId, handler) => {
            handlers.set(commandId, handler as (context: unknown) => Promise<void>);
            return { dispose: vi.fn() };
        });
        registerCollectionViewColumnContextMenuCommands({ subscriptions: [] } as unknown as vscode.ExtensionContext);
        const controller = open('orders');
        vi.mocked(vscode.window.showInputBox).mockResolvedValue('275');

        await handlers.get(COLLECTION_VIEW_COLUMN_CONTEXT_MENU_COMMANDS.resize)?.({
            collectionViewColumnHeader: true,
            collectionViewSessionId: 'session',
            collectionViewColumnView: 'table',
            collectionViewColumnKey: 'details',
            collectionViewColumnLabel: 'details',
            collectionViewColumnWidth: 184.6,
        });

        expect(vscode.window.showInputBox).toHaveBeenCalledWith(
            expect.objectContaining({
                value: '185',
                title: 'Set Column Width',
                prompt: 'Enter a width in pixels for details.',
                validateInput: expect.any(Function),
            }),
        );
        expect(controller.panel.webview.postMessage).toHaveBeenCalledWith({
            type: 'collectionView.columnResize',
            action: 'resize',
            view: 'table',
            columnKey: 'details',
            width: 275,
        });
    });

    it('posts a focus-only resize message on cancellation and fits content without prompting', async () => {
        const handlers = new Map<string, (context: unknown) => Promise<void>>();
        vi.mocked(vscode.commands.registerCommand).mockImplementation((commandId, handler) => {
            handlers.set(commandId, handler as (context: unknown) => Promise<void>);
            return { dispose: vi.fn() };
        });
        registerCollectionViewColumnContextMenuCommands({ subscriptions: [] } as unknown as vscode.ExtensionContext);
        const controller = open('orders', 'cancel-and-fit');
        vi.mocked(vscode.window.showInputBox).mockResolvedValue(undefined);
        const menuContext = {
            collectionViewColumnHeader: true,
            collectionViewSessionId: 'cancel-and-fit',
            collectionViewColumnView: 'tree',
            collectionViewColumnKey: 'value',
            collectionViewColumnLabel: 'Value',
            collectionViewColumnWidth: 120,
        };

        await handlers.get(COLLECTION_VIEW_COLUMN_CONTEXT_MENU_COMMANDS.resize)?.(menuContext);
        await handlers.get(COLLECTION_VIEW_COLUMN_CONTEXT_MENU_COMMANDS.resizeByContent)?.(menuContext);

        expect(controller.panel.webview.postMessage).toHaveBeenNthCalledWith(1, {
            type: 'collectionView.columnResize',
            action: 'resize',
            view: 'tree',
            columnKey: 'value',
            width: undefined,
        });
        expect(controller.panel.webview.postMessage).toHaveBeenNthCalledWith(2, {
            type: 'collectionView.columnResize',
            action: 'resizeByContent',
            view: 'tree',
            columnKey: 'value',
        });
        expect(vscode.window.showInputBox).toHaveBeenCalledOnce();
    });

    it('rejects non-integer and out-of-range widths', () => {
        expect(validateCollectionViewColumnWidth('12.5', 50)).toBe('Enter a whole number of pixels.');
        expect(validateCollectionViewColumnWidth('49', 50)).toBe('Enter a width between 50 and 2000 pixels.');
        expect(validateCollectionViewColumnWidth('50', 50)).toBeUndefined();
        expect(validateCollectionViewColumnWidth(String(MAX_COLUMN_WIDTH), 50)).toBeUndefined();
        expect(validateCollectionViewColumnWidth(String(MAX_COLUMN_WIDTH + 1), 50)).toBe(
            'Enter a width between 50 and 2000 pixels.',
        );
    });

    it('clamps the prefilled width into the allowed range', async () => {
        const handlers = new Map<string, (context: unknown) => Promise<void>>();
        vi.mocked(vscode.commands.registerCommand).mockImplementation((commandId, handler) => {
            handlers.set(commandId, handler as (context: unknown) => Promise<void>);
            return { dispose: vi.fn() };
        });
        registerCollectionViewColumnContextMenuCommands({ subscriptions: [] } as unknown as vscode.ExtensionContext);
        open('orders', 'clamp');
        vi.mocked(vscode.window.showInputBox).mockResolvedValue(undefined);
        const menuContext = {
            collectionViewColumnHeader: true,
            collectionViewSessionId: 'clamp',
            collectionViewColumnView: 'tree',
            collectionViewColumnKey: 'value',
            collectionViewColumnLabel: 'Value',
        };

        await handlers.get(COLLECTION_VIEW_COLUMN_CONTEXT_MENU_COMMANDS.resize)?.({
            ...menuContext,
            collectionViewColumnWidth: 4000,
        });
        await handlers.get(COLLECTION_VIEW_COLUMN_CONTEXT_MENU_COMMANDS.resize)?.({
            ...menuContext,
            collectionViewColumnWidth: 20,
        });

        expect(vscode.window.showInputBox).toHaveBeenNthCalledWith(
            1,
            expect.objectContaining({ value: String(MAX_COLUMN_WIDTH) }),
        );
        expect(vscode.window.showInputBox).toHaveBeenNthCalledWith(2, expect.objectContaining({ value: '100' }));
    });
});

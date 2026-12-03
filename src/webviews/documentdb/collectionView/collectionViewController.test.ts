/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { callWithTelemetryAndErrorHandling } from '@microsoft/vscode-azext-utils';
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
const telemetryProperties = vi.hoisted(() => [] as Record<string, string>[]);

vi.mock('@microsoft/vscode-azext-utils', () => ({
    callWithTelemetryAndErrorHandling: vi.fn(
        async (_eventId: string, callback: (context: unknown) => Promise<void>) => {
            const properties: Record<string, string> = {};
            telemetryProperties.push(properties);
            await callback({ telemetry: { properties, measurements: {} }, errorHandling: {} });
        },
    ),
}));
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
        telemetryProperties.length = 0;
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
        expect(callWithTelemetryAndErrorHandling).toHaveBeenCalledOnce();
        expect(vi.mocked(callWithTelemetryAndErrorHandling).mock.calls[0]?.[0]).toBe(
            'collectionView.columnContextMenuAction',
        );
        expect(telemetryProperties).toEqual([
            { contextMenuCommand: COLLECTION_VIEW_COLUMN_CONTEXT_MENU_COMMANDS.resize, columnView: 'table' },
        ]);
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
        expect(vi.mocked(callWithTelemetryAndErrorHandling).mock.calls.map(([eventId]) => eventId)).toEqual([
            'collectionView.columnContextMenuAction',
            'collectionView.columnContextMenuAction',
        ]);
        expect(telemetryProperties).toEqual([
            { contextMenuCommand: COLLECTION_VIEW_COLUMN_CONTEXT_MENU_COMMANDS.resize, columnView: 'tree' },
            { contextMenuCommand: COLLECTION_VIEW_COLUMN_CONTEXT_MENU_COMMANDS.resizeByContent, columnView: 'tree' },
        ]);
    });

    it.each(['275', undefined])('ignores width input %s when the view is disposed while prompting', async (value) => {
        const handlers = new Map<string, (context: unknown) => Promise<void>>();
        vi.mocked(vscode.commands.registerCommand).mockImplementation((commandId, handler) => {
            handlers.set(commandId, handler as (context: unknown) => Promise<void>);
            return { dispose: vi.fn() };
        });
        registerCollectionViewColumnContextMenuCommands({ subscriptions: [] } as unknown as vscode.ExtensionContext);
        const controller = open('orders', 'disposed-during-prompt');
        const postMessage = controller.panel.webview.postMessage;
        let resolveInput!: (value: string | undefined) => void;
        vi.mocked(vscode.window.showInputBox).mockReturnValue(
            new Promise<string | undefined>((resolve) => {
                resolveInput = resolve;
            }),
        );

        const command = handlers.get(COLLECTION_VIEW_COLUMN_CONTEXT_MENU_COMMANDS.resize)?.({
            collectionViewColumnHeader: true,
            collectionViewSessionId: 'disposed-during-prompt',
            collectionViewColumnView: 'table',
            collectionViewColumnKey: 'details',
            collectionViewColumnLabel: 'Details',
            collectionViewColumnWidth: 120,
        });
        expect(vscode.window.showInputBox).toHaveBeenCalledOnce();
        Object.defineProperty(controller, 'isDisposed', { value: true });
        const getWebview = vi.fn(() => {
            throw new Error('Disposed panel webview accessed');
        });
        Object.defineProperty(controller.panel, 'webview', { get: getWebview });
        resolveInput(value);

        await expect(command).resolves.toBeUndefined();
        expect(getWebview).not.toHaveBeenCalled();
        expect(postMessage).not.toHaveBeenCalled();
        expect(telemetryProperties).toEqual([
            { contextMenuCommand: COLLECTION_VIEW_COLUMN_CONTEXT_MENU_COMMANDS.resize, columnView: 'table' },
        ]);
    });

    it('records a table fit without user data', async () => {
        const handlers = new Map<string, (context: unknown) => Promise<void>>();
        vi.mocked(vscode.commands.registerCommand).mockImplementation((commandId, handler) => {
            handlers.set(commandId, handler as (context: unknown) => Promise<void>);
            return { dispose: vi.fn() };
        });
        registerCollectionViewColumnContextMenuCommands({ subscriptions: [] } as unknown as vscode.ExtensionContext);
        const controller = open('orders', 'table-fit');

        await handlers.get(COLLECTION_VIEW_COLUMN_CONTEXT_MENU_COMMANDS.resizeByContent)?.({
            collectionViewColumnHeader: true,
            collectionViewSessionId: 'table-fit',
            collectionViewColumnView: 'table',
            collectionViewColumnKey: 'details',
            collectionViewColumnLabel: 'Details',
            collectionViewColumnWidth: 120,
        });

        expect(controller.panel.webview.postMessage).toHaveBeenCalledExactlyOnceWith({
            type: 'collectionView.columnResize',
            action: 'resizeByContent',
            view: 'table',
            columnKey: 'details',
        });
        expect(vscode.window.showInputBox).not.toHaveBeenCalled();
        expect(callWithTelemetryAndErrorHandling).toHaveBeenCalledOnce();
        expect(vi.mocked(callWithTelemetryAndErrorHandling).mock.calls[0]?.[0]).toBe(
            'collectionView.columnContextMenuAction',
        );
        expect(telemetryProperties).toEqual([
            { contextMenuCommand: COLLECTION_VIEW_COLUMN_CONTEXT_MENU_COMMANDS.resizeByContent, columnView: 'table' },
        ]);
    });

    it('does not record telemetry for invalid contexts or unavailable panels', async () => {
        const handlers = new Map<string, (context: unknown) => Promise<void>>();
        vi.mocked(vscode.commands.registerCommand).mockImplementation((commandId, handler) => {
            handlers.set(commandId, handler as (context: unknown) => Promise<void>);
            return { dispose: vi.fn() };
        });
        registerCollectionViewColumnContextMenuCommands({ subscriptions: [] } as unknown as vscode.ExtensionContext);
        const controller = open('orders', 'live-panel');
        const disposedController = open('orders', 'disposed-panel');
        Object.defineProperty(disposedController, 'isDisposed', { value: true });
        const menuContext = {
            collectionViewColumnHeader: true,
            collectionViewSessionId: 'live-panel',
            collectionViewColumnView: 'table',
            collectionViewColumnKey: 'details',
            collectionViewColumnLabel: 'Details',
            collectionViewColumnWidth: 120,
        };

        for (const command of Object.values(COLLECTION_VIEW_COLUMN_CONTEXT_MENU_COMMANDS)) {
            expect(handlers.has(command)).toBe(true);
            await handlers.get(command)?.({ ...menuContext, collectionViewColumnView: 'invalid' });
            await handlers.get(command)?.({ ...menuContext, collectionViewSessionId: 'missing-panel' });
            await handlers.get(command)?.({ ...menuContext, collectionViewSessionId: 'disposed-panel' });
        }

        expect(callWithTelemetryAndErrorHandling).not.toHaveBeenCalled();
        expect(vscode.window.showInputBox).not.toHaveBeenCalled();
        expect(controller.panel.webview.postMessage).not.toHaveBeenCalled();
        expect(disposedController.panel.webview.postMessage).not.toHaveBeenCalled();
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

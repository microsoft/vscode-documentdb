/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import { act, useEffect, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client'; // eslint-disable-line import/no-internal-modules
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useJsonFolding, type JsonFoldingControls, type JsonFoldingReportEvent } from './useJsonFolding';

// eslint-disable-next-line import/no-internal-modules
import type * as monacoEditor from 'monaco-editor/esm/vs/editor/editor.api';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type ReportInput = Parameters<JsonFoldingReportEvent['mutate']>[0];
type MouseDownListener = (event: { target: { element: HTMLElement | null } }) => void;

const text = ['{', '"nested": {', '"value": 1', '}', '}'].join('\n');
const reportEvent = vi.fn<(input: ReportInput) => Promise<unknown>>();
const unfoldRun = vi.fn<() => Promise<void>>();
const foldRun = vi.fn<(args: unknown) => Promise<void>>();
let mouseDown: MouseDownListener | undefined;
let modelText: string;

const editor = {
    getModel: () => ({
        getVersionId: () => 1,
        getLineCount: () => modelText.split('\n').length,
        getValue: () => modelText,
    }),
    getAction: (id: string) => ({ run: id === 'editor.unfoldAll' ? unfoldRun : foldRun }),
    onMouseDown: (listener: MouseDownListener) => {
        mouseDown = listener;
        return { dispose: (): void => undefined };
    },
} as unknown as monacoEditor.editor.IStandaloneCodeEditor;

let folding: JsonFoldingControls;
let host: HTMLDivElement;
let root: Root;

function TestView(): null {
    const editorRef = useRef<monacoEditor.editor.IStandaloneCodeEditor | null>(editor);
    const controls = useJsonFolding(editorRef, { mutate: reportEvent });
    useEffect(() => {
        folding = controls;
    }, [controls]);
    return null;
}

beforeEach(async (): Promise<void> => {
    vi.resetAllMocks();
    reportEvent.mockResolvedValue(undefined);
    unfoldRun.mockResolvedValue(undefined);
    foldRun.mockResolvedValue(undefined);
    mouseDown = undefined;
    modelText = text;
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => root.render(<TestView />));
});

afterEach((): void => {
    act(() => root.unmount());
    host.remove();
});

it('reports toolbar folding but not automatic resets', async (): Promise<void> => {
    folding.apply('nestedFields');

    await vi.waitFor((): void => {
        expect(reportEvent).toHaveBeenCalledExactlyOnceWith({
            eventName: 'jsonFolding',
            properties: { action: 'collapseNestedFields', ui: 'button', outcome: 'applied' },
            measurements: { lineCount: 5, foldTargetCount: 1, omittedFoldTargetCount: 0 },
        });
    });
    expect(foldRun).toHaveBeenCalledWith({ levels: 1, selectionLines: [1] });

    reportEvent.mockClear();
    folding.expandAll();

    await vi.waitFor((): void => expect(unfoldRun).toHaveBeenCalledTimes(2));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(reportEvent).not.toHaveBeenCalled();
});

it('reports real omissions and never asks Monaco to fold an omitted child', async (): Promise<void> => {
    const children = Array.from({ length: 20_000 }, () => '  [\n    1\n  ]').join(',\n');
    modelText = `[\n${children}\n]`;

    folding.apply('nestedFields');

    await vi.waitFor((): void => {
        expect(reportEvent).toHaveBeenCalledExactlyOnceWith({
            eventName: 'jsonFolding',
            properties: { action: 'collapseNestedFields', ui: 'button', outcome: 'applied' },
            measurements: { lineCount: 60_002, foldTargetCount: 19_999, omittedFoldTargetCount: 1 },
        });
    });
    expect(foldRun).toHaveBeenCalledExactlyOnceWith({
        levels: 1,
        selectionLines: Array.from({ length: 19_999 }, (_, index) => index * 3 + 1),
    });
});

it('reports margin arrow clicks by the state the arrow showed', (): void => {
    folding.trackGutterFolding(editor);
    const icon = document.createElement('div');

    icon.className = 'codicon codicon-folding-expanded';
    mouseDown?.({ target: { element: icon } });
    icon.className = 'codicon codicon-folding-collapsed';
    mouseDown?.({ target: { element: icon } });
    mouseDown?.({ target: { element: document.createElement('div') } });

    expect(reportEvent.mock.calls).toEqual([
        [
            {
                eventName: 'jsonFolding',
                properties: { action: 'collapse', ui: 'gutter' },
                measurements: { lineCount: 5 },
            },
        ],
        [{ eventName: 'jsonFolding', properties: { action: 'expand', ui: 'gutter' }, measurements: { lineCount: 5 } }],
    ]);
});

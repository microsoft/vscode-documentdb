/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useFocusFinders } from '@fluentui/react-components';
import * as l10n from '@vscode/l10n';
import { debounce } from 'es-toolkit';
import * as React from 'react';
import { MonacoEditor } from '../../../../components/MonacoEditor';

// eslint-disable-next-line import/no-internal-modules
import type * as monacoEditor from 'monaco-editor/esm/vs/editor/editor.api';

interface Props {
    value?: string[];
    foldingRef: React.Ref<JsonResultsFolding | null>;
}

export type JsonResultsFoldMode = 'documents' | 'nestedFields' | 'expanded';

export interface JsonResultsFolding {
    apply: (mode: JsonResultsFoldMode) => void;
}

const emptyResults: string[] = [];

const monacoOptions = {
    ariaLabel: l10n.t('JSON results view: Read-only display of query results in JSON format'),
    minimap: {
        enabled: true,
    },
    scrollBeyondLastLine: false,
    // Bypass the JSON worker: a failed startup can leave Monaco's folding request pending.
    // This relies on ClusterSession.getCurrentPageAsJson emitting each document with consistent indentation.
    // Unlike structural folding, this is only reliable when we control the formatting.
    foldingStrategy: 'indentation',
    showFoldingControls: 'always',
    guides: {
        bracketPairs: 'active',
    },
    readOnly: true,
    automaticLayout: false,
} satisfies monacoEditor.editor.IStandaloneEditorConstructionOptions;

function getFoldStartLines(lines: readonly string[], mode: 'documents' | 'nestedFields'): number[] {
    const startLines: number[] = [];
    let fieldIndent = -1;
    for (const [index, line] of lines.entries()) {
        // The host emits a bare opening brace and one field per line. The first field sets
        // the indent used to distinguish top-level containers from deeper fields.
        if (line === '{') {
            fieldIndent = lines[index + 1]?.search(/\S/) ?? -1;
            if (mode === 'documents') {
                startLines.push(index);
            }
        } else if (
            mode === 'nestedFields' &&
            fieldIndent > 0 &&
            line.search(/\S/) === fieldIndent &&
            line[fieldIndent] === '"' &&
            (line.endsWith('{') || line.endsWith('['))
        ) {
            startLines.push(index);
        }
    }
    return startLines;
}

export const DataViewPanelJSON = ({ value = emptyResults, foldingRef }: Props): React.JSX.Element => {
    const editorRef = React.useRef<monacoEditor.editor.IStandaloneCodeEditor | null>(null);
    const [editorReady, setEditorReady] = React.useState(false);
    const foldingRequestRef = React.useRef(0);
    const { findNextFocusable } = useFocusFinders();

    const applyFolding = React.useCallback(async (mode: JsonResultsFoldMode): Promise<void> => {
        const editor = editorRef.current;
        const model = editor?.getModel();
        if (!editor || !model) {
            return;
        }
        const request = ++foldingRequestRef.current;
        const version = model.getVersionId();
        const unfold = editor.getAction('editor.unfoldAll');
        const fold = editor.getAction('editor.fold');
        if (!unfold || (mode !== 'expanded' && !fold)) {
            throw new Error('Monaco JSON results folding actions are unavailable.');
        }

        await unfold.run();
        if (
            mode === 'expanded' ||
            !fold ||
            request !== foldingRequestRef.current ||
            model.isDisposed() ||
            model.getVersionId() !== version
        ) {
            return;
        }
        const selectionLines = getFoldStartLines(model.getLinesContent(), mode);
        if (selectionLines.length > 0) {
            // Fold exactly these ranges, independent of where the caret happens to be.
            await fold.run({ levels: 1, selectionLines });
        }
    }, []);

    const runFolding = React.useCallback(
        (mode: JsonResultsFoldMode): void => {
            void applyFolding(mode).catch((error: unknown) => {
                console.error('Could not change JSON results folding.', error);
            });
        },
        [applyFolding],
    );

    React.useImperativeHandle<JsonResultsFolding | null, JsonResultsFolding | null>(
        foldingRef,
        () => (editorReady ? { apply: runFolding } : null),
        [editorReady, runFolding],
    );

    React.useEffect(() => {
        runFolding('expanded');
    }, [value, runFolding]);

    const handleResize = () => {
        if (editorRef.current) {
            editorRef.current.layout();
        }
    };

    React.useEffect(() => {
        // Add ResizeObserver to watch parent container size changes
        // This detects all resize events: window resize, QueryEditor Collapse animation, etc.
        // Debouncing prevents "ResizeObserver loop completed with undelivered notifications" warning
        const container = document.querySelector('.resultsDisplayArea');
        let resizeObserver: ResizeObserver | null = null;

        if (container) {
            const debouncedResizeHandler = debounce(handleResize, 100);
            resizeObserver = new ResizeObserver(debouncedResizeHandler);
            resizeObserver.observe(container);
        }

        // Initial layout adjustment
        handleResize();

        // Clean up on component unmount
        return () => {
            foldingRequestRef.current++;
            if (editorRef.current) {
                editorRef.current.dispose();
                editorRef.current = null;
            }
            if (resizeObserver) {
                resizeObserver.disconnect();
            }
        };
    }, []);

    // Handle Escape key: move focus to next focusable element
    const handleEscapeEditor = React.useCallback(() => {
        const editorDomNode = editorRef.current?.getDomNode();
        if (!editorDomNode) {
            return;
        }

        const activeElement = document.activeElement as HTMLElement | null;
        const startElement = activeElement ?? (editorDomNode as HTMLElement);
        const nextElement = findNextFocusable(startElement);

        if (nextElement) {
            nextElement.focus();
        } else {
            activeElement?.blur();
        }
    }, [findNextFocusable]);

    return (
        <MonacoEditor
            height={'100%'}
            width={'100%'}
            language="json"
            options={monacoOptions}
            onMount={(editor) => {
                // Store the editor instance in ref
                editorRef.current = editor;
                setEditorReady(true);
                handleResize();
            }}
            onEscapeEditor={handleEscapeEditor}
            value={value.join('\n\n')}
        />
    );
};

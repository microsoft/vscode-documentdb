/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useFocusFinders } from '@fluentui/react-components';
import * as l10n from '@vscode/l10n';
import { debounce } from 'es-toolkit';
import * as React from 'react';
import { useTrpcClient } from '../../../../_integration/useTrpcClient';
import { JSON_FOLDING_MAXIMUM_REGIONS, registerJsonFolding } from '../../../../components/jsonFolding';
import { MonacoEditor } from '../../../../components/MonacoEditor';
import { useJsonFolding, type JsonFolding } from '../../../../components/useJsonFolding';

// eslint-disable-next-line import/no-internal-modules
import type * as monacoEditor from 'monaco-editor/esm/vs/editor/editor.api';

interface Props {
    value?: string[];
    foldingRef: React.Ref<JsonFolding | null>;
}

const emptyResults: string[] = [];

const monacoOptions = {
    ariaLabel: l10n.t('JSON results view: Read-only display of query results in JSON format'),
    minimap: {
        enabled: true,
    },
    scrollBeyondLastLine: false,
    showFoldingControls: 'always',
    foldingMaximumRegions: JSON_FOLDING_MAXIMUM_REGIONS,
    guides: {
        bracketPairs: 'active',
    },
    readOnly: true,
    automaticLayout: false,
} satisfies monacoEditor.editor.IStandaloneEditorConstructionOptions;

export const DataViewPanelJSON = ({ value = emptyResults, foldingRef }: Props): React.JSX.Element => {
    const editorRef = React.useRef<monacoEditor.editor.IStandaloneCodeEditor | null>(null);
    const [editorReady, setEditorReady] = React.useState(false);
    const trpcClient = useTrpcClient();
    const folding = useJsonFolding(editorRef, trpcClient.common.reportEvent);
    const { findNextFocusable } = useFocusFinders();

    React.useImperativeHandle<JsonFolding | null, JsonFolding | null>(
        foldingRef,
        () => (editorReady ? { apply: folding.apply } : null),
        [editorReady, folding],
    );

    React.useEffect(() => {
        // setValue clears folds when the text changes; this also expands a refresh with identical JSON.
        folding.expandAll();
    }, [value, folding]);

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
            beforeMount={registerJsonFolding}
            onMount={(editor) => {
                // Store the editor instance in ref
                editorRef.current = editor;
                folding.trackGutterFolding(editor);
                setEditorReady(true);
                handleResize();
            }}
            onEscapeEditor={handleEscapeEditor}
            value={value.join('\n\n')}
        />
    );
};

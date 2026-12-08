/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useRef, type RefObject } from 'react';
import { getJsonFoldStartLines, type JsonFoldMode } from './jsonFolding';

// eslint-disable-next-line import/no-internal-modules
import type * as monacoEditor from 'monaco-editor/esm/vs/editor/editor.api';

export interface JsonFolding {
    apply: (mode: JsonFoldMode) => void;
}

export interface JsonFoldingControls extends JsonFolding {
    /** Expands every fold for a reset the user did not request. Not reported to telemetry. */
    expandAll: () => void;
    /** Reports clicks on the editor's margin folding arrows. The listener lives as long as the editor. */
    trackGutterFolding: (editor: monacoEditor.editor.IStandaloneCodeEditor) => void;
}

export interface JsonFoldingReportEvent {
    mutate(input: {
        eventName: string;
        properties?: Record<string, string>;
        measurements?: Record<string, number>;
    }): Promise<unknown>;
}

const buttonActions: Record<JsonFoldMode, string> = {
    documents: 'collapseAll',
    nestedFields: 'collapseNestedFields',
    expanded: 'expandAll',
};

export function useJsonFolding(
    editorRef: RefObject<monacoEditor.editor.IStandaloneCodeEditor | null>,
    reportEvent: JsonFoldingReportEvent,
): JsonFoldingControls {
    const requestRef = useRef(0);
    // The tRPC client can return a new procedure proxy on each render, so keep it out of dependencies.
    const reportEventRef = useRef(reportEvent);
    useEffect(() => {
        reportEventRef.current = reportEvent;
    }, [reportEvent]);

    const report = useCallback((properties: Record<string, string>, measurements: Record<string, number>): void => {
        void reportEventRef.current.mutate({ eventName: 'jsonFolding', properties, measurements }).catch(() => {
            console.debug('Failed to report a JSON folding event');
        });
    }, []);

    // Resolves to the number of fold targets, or undefined when a newer request, an unmount, or an edit
    // superseded this one.
    const applyFolding = useCallback(
        async (mode: JsonFoldMode): Promise<number | undefined> => {
            const editor = editorRef.current;
            const model = editor?.getModel();
            if (!editor || !model) {
                return undefined;
            }
            const request = ++requestRef.current;
            const version = model.getVersionId();
            const unfold = editor.getAction('editor.unfoldAll');
            if (!unfold) {
                throw new Error('Monaco unfold action is unavailable.');
            }

            await unfold.run();
            if (mode === 'expanded') {
                return 0;
            }
            if (request !== requestRef.current || editorRef.current !== editor || model.getVersionId() !== version) {
                return undefined;
            }
            const fold = editor.getAction('editor.fold');
            if (!fold) {
                throw new Error('Monaco fold action is unavailable.');
            }
            const selectionLines = getJsonFoldStartLines(model.getValue(), mode);
            if (selectionLines.length > 0) {
                // Fold exactly these ranges, independent of where the caret happens to be.
                await fold.run({ levels: 1, selectionLines });
            }
            return selectionLines.length;
        },
        [editorRef],
    );

    const run = useCallback(
        (mode: JsonFoldMode, reported: boolean): void => {
            const lineCount = editorRef.current?.getModel()?.getLineCount() ?? 0;
            const properties = { action: buttonActions[mode], ui: 'button' };
            void applyFolding(mode).then(
                (foldTargetCount) => {
                    if (reported && foldTargetCount !== undefined) {
                        report(
                            { ...properties, outcome: 'applied' },
                            mode === 'expanded' ? { lineCount } : { lineCount, foldTargetCount },
                        );
                    }
                },
                (error: unknown) => {
                    console.error('Could not change JSON folding.', error);
                    if (reported) {
                        report({ ...properties, outcome: 'failed' }, { lineCount });
                    }
                },
            );
        },
        [applyFolding, editorRef, report],
    );

    const trackGutterFolding = useCallback(
        (editor: monacoEditor.editor.IStandaloneCodeEditor): void => {
            editor.onMouseDown((event) => {
                // The icon still shows the state before Monaco toggles it on mouse up.
                const icon = event.target.element?.classList;
                const action = icon?.contains('codicon-folding-expanded')
                    ? 'collapse'
                    : icon?.contains('codicon-folding-collapsed')
                      ? 'expand'
                      : undefined;
                if (action) {
                    report({ action, ui: 'gutter' }, { lineCount: editor.getModel()?.getLineCount() ?? 0 });
                }
            });
        },
        [report],
    );

    return useMemo(
        () => ({
            apply: (mode: JsonFoldMode): void => run(mode, true),
            expandAll: (): void => run('expanded', false),
            trackGutterFolding,
        }),
        [run, trackGutterFolding],
    );
}

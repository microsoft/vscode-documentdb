/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useRef, type RefObject } from 'react';

// eslint-disable-next-line import/no-internal-modules
import type * as monacoEditor from 'monaco-editor/esm/vs/editor/editor.api';

export type JsonFoldMode = 'documents' | 'nestedFields' | 'expanded';
export type JsonCollapseMode = Exclude<JsonFoldMode, 'expanded'>;

export interface JsonFolding {
    apply: (mode: JsonFoldMode) => void;
}

export function useJsonFolding(
    editorRef: RefObject<monacoEditor.editor.IStandaloneCodeEditor | null>,
    getFoldStartLines: (model: monacoEditor.editor.ITextModel, mode: JsonCollapseMode) => number[],
): JsonFolding['apply'] {
    const requestRef = useRef(0);

    const applyFolding = useCallback(
        async (mode: JsonFoldMode): Promise<void> => {
            const editor = editorRef.current;
            const model = editor?.getModel();
            if (!editor || !model) {
                return;
            }
            const request = ++requestRef.current;
            const version = model.getVersionId();
            const unfold = editor.getAction('editor.unfoldAll');
            if (!unfold) {
                throw new Error('Monaco unfold action is unavailable.');
            }

            await unfold.run();
            if (
                mode === 'expanded' ||
                request !== requestRef.current ||
                editorRef.current !== editor ||
                model.isDisposed() ||
                editor.getModel() !== model ||
                model.getVersionId() !== version
            ) {
                return;
            }
            const fold = editor.getAction('editor.fold');
            if (!fold) {
                throw new Error('Monaco fold action is unavailable.');
            }
            const selectionLines = getFoldStartLines(model, mode);
            if (selectionLines.length > 0) {
                // Fold exactly these ranges, independent of where the caret happens to be.
                await fold.run({ levels: 1, selectionLines });
            }
        },
        [editorRef, getFoldStartLines],
    );

    return useCallback(
        (mode: JsonFoldMode): void => {
            void applyFolding(mode).catch((error: unknown) => {
                console.error('Could not change JSON folding.', error);
            });
        },
        [applyFolding],
    );
}

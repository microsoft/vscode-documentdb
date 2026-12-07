/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type FoldingRange, FoldingRangeKind, getLanguageService, TextDocument } from 'vscode-json-languageservice';
import { type JsonCollapseMode } from '../../components/useJsonFolding';

// eslint-disable-next-line import/no-internal-modules
import type * as monacoEditor from 'monaco-editor/esm/vs/editor/editor.api';

// Local folding keeps JSON structure independent of indentation and worker startup.
// The trade-off is extra webview code and a full-document scan on the UI thread when
// Monaco recomputes folds. Leave diagnostics, hover, completion, and formatting on the worker.
const jsonLanguageService = getLanguageService({});

function getFoldingRanges(model: monacoEditor.editor.ITextModel): FoldingRange[] {
    const document = TextDocument.create(model.uri.toString(), 'json', model.getVersionId(), model.getValue());
    return jsonLanguageService.getFoldingRanges(document);
}

export function getDocumentFoldStartLines(model: monacoEditor.editor.ITextModel, mode: JsonCollapseMode): number[] {
    const depth = mode === 'documents' ? 0 : 1;
    const startLines: number[] = [];
    const enclosingEnds: number[] = [];
    // The scanner emits ranges as they close. Visit parents before children to identify the requested depth.
    const containers = getFoldingRanges(model)
        .filter((range) => range.kind === 'object' || range.kind === 'array')
        .sort((left, right) => left.startLine - right.startLine);

    for (const range of containers) {
        let end = enclosingEnds.at(-1);
        while (end !== undefined && range.startLine > end) {
            enclosingEnds.pop();
            end = enclosingEnds.at(-1);
        }
        if (enclosingEnds.length === depth) {
            startLines.push(range.startLine);
        }
        enclosingEnds.push(range.endLine);
    }
    return startLines;
}

export function registerDocumentJsonFolding(monaco: typeof monacoEditor): monacoEditor.IDisposable {
    const { jsonDefaults } = monaco.languages.json;
    const workerMode = jsonDefaults.modeConfiguration;
    // Monaco waits for every folding provider. Replace its worker-backed folding provider
    // rather than adding a second provider that would still wait on a failed worker startup.
    jsonDefaults.setModeConfiguration({ ...workerMode, foldingRanges: false });

    const kind = monaco.languages.FoldingRangeKind;
    const registration = monaco.languages.registerFoldingRangeProvider('json', {
        provideFoldingRanges(model, _context, token): monacoEditor.languages.FoldingRange[] {
            if (token.isCancellationRequested) {
                return [];
            }
            return getFoldingRanges(model).map((range) => ({
                start: range.startLine + 1,
                end: range.endLine + 1,
                kind:
                    range.kind === FoldingRangeKind.Comment
                        ? kind.Comment
                        : range.kind === FoldingRangeKind.Region
                          ? kind.Region
                          : undefined,
            }));
        },
    });

    return {
        dispose(): void {
            registration.dispose();
            jsonDefaults.setModeConfiguration(workerMode);
        },
    };
}

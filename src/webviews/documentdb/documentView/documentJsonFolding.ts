/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { FoldingRangeKind, getLanguageService, TextDocument } from 'vscode-json-languageservice';

// eslint-disable-next-line import/no-internal-modules
import type * as monacoEditor from 'monaco-editor/esm/vs/editor/editor.api';

// Local folding keeps JSON structure independent of indentation and worker startup.
// The trade-off is extra webview code and a full-document scan on the UI thread when
// Monaco recomputes folds. Leave diagnostics, hover, completion, and formatting on the worker.
const jsonLanguageService = getLanguageService({});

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
            const document = TextDocument.create(model.uri.toString(), 'json', model.getVersionId(), model.getValue());
            return jsonLanguageService.getFoldingRanges(document).map((range) => ({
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

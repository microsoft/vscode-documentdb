/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createScanner, SyntaxKind } from 'jsonc-parser';

// eslint-disable-next-line import/no-internal-modules
import type * as monacoEditor from 'monaco-editor/esm/vs/editor/editor.api';

export type JsonFoldMode = 'documents' | 'nestedFields' | 'expanded';
export type JsonCollapseMode = Exclude<JsonFoldMode, 'expanded'>;

export interface JsonFoldingRange {
    readonly startLine: number;
    readonly endLine: number;
    readonly depth: number;
}

type JsonContainerKind = 'object' | 'array';

interface OpenJsonContainer {
    readonly startLine: number;
    readonly kind: JsonContainerKind;
}

const registeredMonacoInstances = new WeakSet<typeof monacoEditor>();

export function getJsonFoldingRanges(text: string): JsonFoldingRange[] {
    const ranges: JsonFoldingRange[] = [];
    const stack: OpenJsonContainer[] = [];
    const scanner = createScanner(text, false);
    // Monaco keeps one folding region per start line. Keep the innermost range, which closes first
    // and is the one VS Code's JSON folding keeps, so bulk-fold targets always match the margin.
    const emittedStartLines = new Set<number>();
    let token = scanner.scan();

    while (token !== SyntaxKind.EOF) {
        switch (token) {
            case SyntaxKind.OpenBraceToken:
            case SyntaxKind.OpenBracketToken:
                stack.push({
                    startLine: scanner.getTokenStartLine(),
                    kind: token === SyntaxKind.OpenBraceToken ? 'object' : 'array',
                });
                break;
            case SyntaxKind.CloseBraceToken:
            case SyntaxKind.CloseBracketToken: {
                const kind: JsonContainerKind = token === SyntaxKind.CloseBraceToken ? 'object' : 'array';
                const range = stack.at(-1);
                if (!range || range.kind !== kind) {
                    break;
                }

                stack.pop();
                const closeLine = scanner.getTokenStartLine();
                if (closeLine > range.startLine + 1 && !emittedStartLines.has(range.startLine)) {
                    ranges.push({
                        startLine: range.startLine,
                        endLine: closeLine - 1,
                        depth: stack.length,
                    });
                    emittedStartLines.add(range.startLine);
                }
                break;
            }
        }
        token = scanner.scan();
    }

    return ranges;
}

export function getJsonFoldStartLines(text: string, mode: JsonCollapseMode): number[] {
    const depth = mode === 'documents' ? 0 : 1;
    return getJsonFoldingRanges(text)
        .filter((range) => range.depth === depth)
        .map((range) => range.startLine)
        .sort((left, right) => left - right);
}

export function registerJsonFolding(monaco: typeof monacoEditor): void {
    if (registeredMonacoInstances.has(monaco)) {
        return;
    }

    const { jsonDefaults } = monaco.languages.json;
    // Monaco waits for every folding provider, so replacing the worker provider prevents a
    // failed worker startup from leaving folding pending (issue #1180). This shared scan runs
    // on the webview thread when folds are recomputed; hover, completion, diagnostics, and
    // formatting remain on the worker.
    jsonDefaults.setModeConfiguration({ ...jsonDefaults.modeConfiguration, foldingRanges: false });
    monaco.languages.registerFoldingRangeProvider('json', {
        provideFoldingRanges(model, _context, token): monacoEditor.languages.FoldingRange[] {
            if (token.isCancellationRequested) {
                return [];
            }
            return getJsonFoldingRanges(model.getValue()).map(({ startLine, endLine }) => ({
                start: startLine + 1,
                end: endLine + 1,
            }));
        },
    });
    registeredMonacoInstances.add(monaco);
}

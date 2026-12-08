/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as monacoEditor from 'monaco-editor/esm/vs/editor/editor.api'; // eslint-disable-line import/no-internal-modules
import { describe, expect, it, vi } from 'vitest';
import { getJsonFoldingRanges, getJsonFoldTargets, registerJsonFolding } from './jsonFolding';

const registerFoldingRangeProvider = vi.hoisted(() =>
    vi.fn<
        (
            language: string,
            provider: {
                provideFoldingRanges(
                    model: Pick<monacoEditor.editor.ITextModel, 'getValue'>,
                    context: monacoEditor.languages.FoldingContext,
                    token: Pick<monacoEditor.CancellationToken, 'isCancellationRequested'>,
                ): monacoEditor.languages.FoldingRange[];
            },
        ) => void
    >(),
);

vi.mock('monaco-editor/esm/vs/editor/editor.api', () => ({
    languages: {
        json: { jsonDefaults: { modeConfiguration: {}, setModeConfiguration: vi.fn() } },
        registerFoldingRangeProvider,
    },
}));

const collectionDocuments = [
    {
        _id: 'first',
        details: {
            tags: ['one', 'two'],
        },
    },
    {
        _id: 'second',
        items: ['three'],
    },
];

function stringifyCollectionDocuments(space: string | number): string {
    return collectionDocuments.map((document) => JSON.stringify(document, null, space)).join('\n\n');
}

describe('JSON folding', () => {
    it('finds collection documents and their depth-one containers', () => {
        const text = stringifyCollectionDocuments(4);

        expect(getJsonFoldTargets(text, 'documents')).toEqual({ lines: [0, 10], omittedTargetCount: 0 });
        expect(getJsonFoldTargets(text, 'nestedFields')).toEqual({ lines: [2, 12], omittedTargetCount: 0 });
        expect(getJsonFoldingRanges(text).find((range) => range.startLine === 0)).toEqual({
            startLine: 0,
            endLine: 7,
            depth: 0,
            minDepth: 0,
        });
    });

    it('finds the same collection ranges regardless of indentation', () => {
        const fourSpaces = stringifyCollectionDocuments(4);
        const twoSpaces = stringifyCollectionDocuments(2);
        const tabs = stringifyCollectionDocuments('\t');

        for (const text of [twoSpaces, tabs]) {
            expect(getJsonFoldTargets(text, 'documents')).toEqual(getJsonFoldTargets(fourSpaces, 'documents'));
            expect(getJsonFoldTargets(text, 'nestedFields')).toEqual(getJsonFoldTargets(fourSpaces, 'nestedFields'));
        }
    });

    it('folds unindented multi-line JSON by structure', () => {
        const text = ['{', '"nested": {', '"deeper": {', '"value": "x"', '}', '},', '"items": [', '"a"', ']', '}'].join(
            '\n',
        );

        expect(getJsonFoldTargets(text, 'documents').lines).toEqual([0]);
        expect(getJsonFoldTargets(text, 'nestedFields').lines).toEqual([1, 6]);
    });

    it('ignores braces and brackets inside string values', () => {
        const text = ['{', '"literal": "{[ ]}",', '"nested": {', '"value": "}]}"', '}', '}'].join('\n');

        expect(getJsonFoldingRanges(text)).toEqual([
            { startLine: 2, endLine: 3, depth: 1, minDepth: 1 },
            { startLine: 0, endLine: 4, depth: 0, minDepth: 0 },
        ]);
    });

    it('does not emit ranges for containers without an interior line', () => {
        expect(getJsonFoldingRanges('{"same": {"array": []}}')).toEqual([]);

        const adjacentLines = ['{', '"nested": {', '}', '}'].join('\n');
        expect(getJsonFoldingRanges(adjacentLines)).toEqual([
            { startLine: 0, endLine: 2, depth: 0, minDepth: 0 },
        ]);
    });

    it('keeps the innermost range while targeting every depth on a shared start line', () => {
        const withoutSibling = ['{"a": {', '"x": 1', '}', '}'].join('\n');
        expect(getJsonFoldingRanges(withoutSibling)).toEqual([
            { startLine: 0, endLine: 1, depth: 1, minDepth: 0 },
        ]);
        expect(getJsonFoldTargets(withoutSibling, 'documents').lines).toEqual([0]);
        expect(getJsonFoldTargets(withoutSibling, 'nestedFields').lines).toEqual([0]);

        const withSibling = ['{"a": {', '"x": 1', '},', '"b": {', '"y": 2', '}', '}'].join('\n');
        expect(getJsonFoldingRanges(withSibling)).toEqual([
            { startLine: 0, endLine: 1, depth: 1, minDepth: 0 },
            { startLine: 3, endLine: 4, depth: 1, minDepth: 1 },
        ]);
        expect(getJsonFoldTargets(withSibling, 'nestedFields').lines).toEqual([0, 3]);
        expect(getJsonFoldTargets(withSibling, 'documents').lines).toEqual([0]);
    });

    it('leaves the provider unchanged at 20,000 ranges and agrees with toolbar targets above the cap', () => {
        registerJsonFolding(monacoEditor);
        const [, provider] = registerFoldingRangeProvider.mock.calls[0];
        const provide = (text: string): monacoEditor.languages.FoldingRange[] =>
            provider.provideFoldingRanges({ getValue: () => text }, {}, { isCancellationRequested: false });
        const toMonacoRange = ({
            startLine,
            endLine,
        }: {
            startLine: number;
            endLine: number;
        }): monacoEditor.languages.FoldingRange => ({ start: startLine + 1, end: endLine + 1 });
        const makeDocument = (childCount: number): string =>
            JSON.stringify(
                Object.fromEntries(
                    Array.from({ length: childCount }, (_, index) => [`field${index}`, { value: index }] as const),
                ),
                null,
                2,
            );
        const commonDocument = makeDocument(39);
        const prefix = Array.from({ length: 498 }, () => commonDocument).join('\n\n');
        const atLimit = `${prefix}\n\n${makeDocument(79)}`;
        const atLimitRanges = provide(atLimit);
        expect(atLimitRanges).toHaveLength(20_000);
        expect(atLimitRanges).toEqual(getJsonFoldingRanges(atLimit).map(toMonacoRange));
        expect(getJsonFoldTargets(atLimit, 'nestedFields').omittedTargetCount).toBe(0);

        const penultimate = makeDocument(80);
        const penultimateStart = prefix.split('\n').length + 1;
        const sharedStart = penultimateStart + penultimate.split('\n').length + 1;
        const text = `${prefix}\n\n${penultimate}\n\n{"shared": {\n  "value": 1\n  }\n}`;
        // Each indented child here occupies three lines; the last two lose the depth-one tie.
        const omittedLines = new Set([penultimateStart + 1 + 78 * 3, penultimateStart + 1 + 79 * 3]);
        const allRanges = getJsonFoldingRanges(text);
        expect(allRanges).toHaveLength(20_002);
        const byStart = (left: monacoEditor.languages.FoldingRange, right: monacoEditor.languages.FoldingRange): number =>
            left.start - right.start;
        const providerRanges = provide(text).sort(byStart);
        expect(providerRanges).toHaveLength(20_000);
        expect(providerRanges).toEqual(
            allRanges
                .filter(({ startLine }) => !omittedLines.has(startLine))
                .map(toMonacoRange)
                .sort(byStart),
        );

        const commonDocumentStride = commonDocument.split('\n').length + 1;
        const documentOnlyLines = Array.from({ length: 498 }, (_, index) => index * commonDocumentStride);
        documentOnlyLines.push(penultimateStart);
        expect(getJsonFoldTargets(text, 'documents')).toEqual({
            lines: [...documentOnlyLines, sharedStart],
            omittedTargetCount: 0,
        });
        const documentOnlyLineSet = new Set(documentOnlyLines);
        expect(getJsonFoldTargets(text, 'nestedFields')).toEqual({
            lines: providerRanges.map(({ start }) => start - 1).filter((line) => !documentOnlyLineSet.has(line)),
            omittedTargetCount: 2,
        });
    });
});

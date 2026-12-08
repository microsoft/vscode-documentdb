/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from 'vitest';
import { getJsonFoldingRanges, getJsonFoldStartLines } from './jsonFolding';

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

        expect(getJsonFoldStartLines(text, 'documents')).toEqual([0, 10]);
        expect(getJsonFoldStartLines(text, 'nestedFields')).toEqual([2, 12]);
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
            expect(getJsonFoldStartLines(text, 'documents')).toEqual(getJsonFoldStartLines(fourSpaces, 'documents'));
            expect(getJsonFoldStartLines(text, 'nestedFields')).toEqual(
                getJsonFoldStartLines(fourSpaces, 'nestedFields'),
            );
        }
    });

    it('folds unindented multi-line JSON by structure', () => {
        const text = ['{', '"nested": {', '"deeper": {', '"value": "x"', '}', '},', '"items": [', '"a"', ']', '}'].join(
            '\n',
        );

        expect(getJsonFoldStartLines(text, 'documents')).toEqual([0]);
        expect(getJsonFoldStartLines(text, 'nestedFields')).toEqual([1, 6]);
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
        expect(getJsonFoldStartLines(withoutSibling, 'documents')).toEqual([0]);
        expect(getJsonFoldStartLines(withoutSibling, 'nestedFields')).toEqual([0]);

        const withSibling = ['{"a": {', '"x": 1', '},', '"b": {', '"y": 2', '}', '}'].join('\n');
        expect(getJsonFoldingRanges(withSibling)).toEqual([
            { startLine: 0, endLine: 1, depth: 1, minDepth: 0 },
            { startLine: 3, endLine: 4, depth: 1, minDepth: 1 },
        ]);
        expect(getJsonFoldStartLines(withSibling, 'nestedFields')).toEqual([0, 3]);
        expect(getJsonFoldStartLines(withSibling, 'documents')).toEqual([0]);
    });
});

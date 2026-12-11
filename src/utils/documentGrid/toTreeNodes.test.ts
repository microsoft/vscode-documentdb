/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from 'vitest';

import { ObjectId, type Document, type WithId } from 'mongodb';
import { toTreeNodes } from './toTreeNodes';

const jsonDocuments = [
    {
        name: 'Document 1',
        nestedDocument: {
            key: 'value',
            anotherKey: 'anotherValue',
        },
        array: [
            'value1',
            'value2',
            {
                key: 'value',
            },
        ],
    },
    {
        title: 'The Favourite',
        genres: ['Drama', 'History'],
        runtime: 121,
        rated: 'R',
        year: 2018,
        directors: ['Yorgos Lanthimos'],
        cast: ['Olivia Colman', 'Emma Stone', 'Rachel Weisz'],
        type: 'movie',
    },
    {
        songName: 'There goes my baby',
        firstName: 'Murray',
        genre: 'Hip Hop',
        recent: '2024-08-20T21:29:34.957Z',
    },
    {
        songName: 'With Or Without You',
        firstName: 'Anastacio',
        genre: 'Non Music',
        recent: '2024-08-21T02:49:29.160Z',
    },
];

const documents: WithId<Document>[] = jsonDocuments.map((doc) => {
    return {
        _id: new ObjectId(),
        ...doc,
    };
});

describe('toTreeNodes', () => {
    it('1 doc -> tree data', () => {
        const tree = toTreeNodes([documents[0]]);

        // 1 root node for 1 document
        expect(tree.filter((node) => node.parentKey === null)).toHaveLength(1);
        expect(tree).toHaveLength(11);
    });

    it('n docs -> tree data', () => {
        const tree = toTreeNodes(documents);

        // 4 root nodes for 4 documents
        expect(tree.filter((node) => node.parentKey === null)).toHaveLength(4);
        expect(tree).toHaveLength(39);
    });

    it('preserves root labels and retains _id fields in the tree', () => {
        const objectId = new ObjectId('000000000000000000000001');
        const tree = toTreeNodes([{ _id: null }, {}, { _id: objectId }, { _id: false, nested: { _id: 'child' } }]);
        expect(tree.filter((node) => node.parentKey === null).map((node) => node.field)).toEqual([
            'null',
            '',
            objectId.toHexString(),
            'false',
        ]);
        expect(tree.filter((node) => node.field === '_id')).toHaveLength(4);
        expect(tree.find((node) => node.field === '_id' && node.depth === 2)?.value.display).toBe('child');
        expect(tree.find((node) => node.value.type === 'null')?.value.display).toBe('null');
    });

    it('preserves descending document order while sorting root and nested object fields with _id first', () => {
        const tree = toTreeNodes([
            {
                zulu: true,
                nested: { zulu: 1, _id: 'nested', alpha: 2 },
                alpha: true,
                _id: 20,
            },
            { _id: 10, value: true },
        ]);
        const roots = tree.filter((node) => node.parentKey === null);
        expect(roots.map((node) => node.field)).toEqual(['20', '10']);

        const rootChildren = tree.filter((node) => node.parentKey === roots[0].key);
        expect(rootChildren.map((node) => node.field)).toEqual(['_id', 'alpha', 'nested', 'zulu']);
        const nested = rootChildren.find((node) => node.field === 'nested');
        expect(tree.filter((node) => node.parentKey === nested?.key).map((node) => node.field)).toEqual([
            '_id',
            'alpha',
            'zulu',
        ]);
    });

    it('emits unambiguous positional path keys in preorder', () => {
        const document = { _id: 'stable', 'a.b': { '': null }, a: { b: false }, values: [{ x: 0 }] };
        const tree = toTreeNodes([document]);
        expect(new Set(tree.map((node) => node.key)).size).toBe(tree.length);
        expect(tree.find((node) => node.depth === 2 && node.field === '')?.key).toBe(JSON.stringify([0, 'a.b', '']));
        expect(tree.find((node) => node.field === 'x')?.key).toBe(JSON.stringify([0, 'values', 0, 'x']));
        tree.forEach((node, index) => {
            if (node.parentKey !== null) {
                const parentIndex = tree.findIndex((parent) => parent.key === node.parentKey);
                expect(parentIndex).toBeLessThan(index);
                expect(tree[parentIndex].depth + 1).toBe(node.depth);
            }
        });
        const reordered = toTreeNodes([{ _id: 'other' }, document]);
        const shiftedSubtree = reordered
            .filter((node) => (JSON.parse(node.key) as readonly unknown[])[0] === 1)
            .map((node) => ({
                ...node,
                key: JSON.stringify([0, ...(JSON.parse(node.key) as readonly unknown[]).slice(1)]),
                parentKey:
                    node.parentKey === null
                        ? null
                        : JSON.stringify([0, ...(JSON.parse(node.parentKey) as readonly unknown[]).slice(1)]),
            }));
        expect(shiftedSubtree).toEqual(tree);
        expect(JSON.parse(JSON.stringify(tree))).toEqual(tree);
    });

    it('expands arrays only at the existing bound, with typed index segments and current labels', () => {
        const tree = toTreeNodes([
            {
                _id: 'root',
                empty: [],
                ten: Array.from({ length: 10 }, (_, i) => i),
                eleven: Array(11).fill(null),
            },
        ]);
        const empty = tree.find((node) => node.field === 'empty');
        const ten = tree.find((node) => node.field === 'ten');
        const eleven = tree.find((node) => node.field === 'eleven');
        expect(empty).toMatchObject({ expandable: false, value: { display: '[]', type: 'array' } });
        expect(ten).toMatchObject({ expandable: true, value: { display: '[ 10 elements ]', type: 'array' } });
        expect(eleven).toMatchObject({ expandable: false, value: { display: '[ 11 elements ]', type: 'array' } });
        expect(tree.filter((node) => node.parentKey === ten?.key)).toHaveLength(10);
        expect(tree.find((node) => node.field === 'ten[0]')?.key).toBe(JSON.stringify([0, 'ten', 0]));
        expect(tree.filter((node) => node.parentKey === eleven?.key)).toHaveLength(0);
        expect(tree.filter((node) => node.parentKey === ten?.key).map((node) => node.field)).toEqual(
            Array.from({ length: 10 }, (_, index) => `ten[${index}]`),
        );
    });

    it('shows localized direct field and element counts for zero, one and many', () => {
        const tree = toTreeNodes([
            {
                _id: 'root',
                empty: {},
                oneField: { value: 1 },
                twoFields: { first: 1, second: 2 },
                oneElement: [1],
            },
        ]);
        const root = tree.find((node) => node.parentKey === null);

        expect(root?.value.display).toBe('{ 5 fields }');
        expect(tree.find((node) => node.field === 'empty')?.value.display).toBe('{}');
        expect(tree.find((node) => node.field === 'oneField')?.value.display).toBe('{ 1 field }');
        expect(tree.find((node) => node.field === 'twoFields')?.value.display).toBe('{ 2 fields }');
        expect(tree.find((node) => node.field === 'oneElement')?.value.display).toBe('[ 1 element ]');
    });

    it('keeps all roots distinct for missing and duplicate identities', () => {
        const tree = toTreeNodes([{ _id: 'same' }, { _id: 'same' }, {}]);
        const roots = tree.filter((node) => node.parentKey === null);
        expect(roots.map((node) => node.key)).toEqual([JSON.stringify([0]), JSON.stringify([1]), JSON.stringify([2])]);
        expect(roots[2].expandable).toBe(false);
        expect(new Set(tree.map((node) => node.key)).size).toBe(tree.length);
    });
});

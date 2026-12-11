/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from 'vitest';
import { type TreeNode } from '../../../../../utils/documentGrid/types';
import { buildTreeIndex, getVisibleTreeRows, setTreeNodeExpanded } from './useTreeRows';

const root: TreeNode = {
    key: '["id:\\"z-root\\""]',
    parentKey: null,
    depth: 0,
    field: '"z-root"',
    value: { display: '{...}', type: 'object' },
    expandable: true,
};
const object: TreeNode = {
    key: '["id:\\"z-root\\"","a.b"]',
    parentKey: root.key,
    depth: 1,
    field: 'a.b',
    value: { display: '{...}', type: 'object' },
    expandable: true,
};
const leaf: TreeNode = {
    key: '["id:\\"z-root\\"","a.b",""]',
    parentKey: object.key,
    depth: 2,
    field: '',
    value: { display: '42', type: 'int32' },
    expandable: false,
};
const sibling: TreeNode = {
    key: '["id:\\"z-root\\"","z"]',
    parentKey: root.key,
    depth: 1,
    field: 'z',
    value: { display: 'text', type: 'string' },
    expandable: false,
};
const otherRoot: TreeNode = {
    ...root,
    key: '["id:\\"a-root\\""]',
    field: '"a-root"',
    expandable: false,
};
const nodes: readonly TreeNode[] = [root, sibling, object, leaf, otherRoot];

describe('tree expansion and visible rows', () => {
    it('starts with document roots in incoming order', () => {
        const index = buildTreeIndex(nodes);
        expect(getVisibleTreeRows(index, new Set())).toEqual([root, otherRoot]);
    });

    it('preserves incoming sibling order and parent associations', () => {
        const index = buildTreeIndex(nodes);
        const expanded = new Set([root.key, object.key]);
        expect(getVisibleTreeRows(index, expanded)).toEqual([root, sibling, object, leaf, otherRoot]);
        expect(index.get(root.key)).toEqual([sibling, object]);
        expect(index.get(object.key)).toEqual([leaf]);
        expect(nodes).toEqual([root, sibling, object, leaf, otherRoot]);
    });

    it('hides collapsed descendants while preserving their expansion on reopening', () => {
        const index = buildTreeIndex(nodes);
        const expanded = new Set([root.key, object.key]);
        const collapsed = setTreeNodeExpanded(root, expanded, false);
        expect(getVisibleTreeRows(index, collapsed)).toEqual([root, otherRoot]);
        expect(expanded.has(root.key)).toBe(true);
        expect(collapsed.has(object.key)).toBe(true);
        expect(getVisibleTreeRows(index, setTreeNodeExpanded(root, collapsed, true))).toEqual([
            root,
            sibling,
            object,
            leaf,
            otherRoot,
        ]);
    });

    it('preserves synthetic numeric sibling order without lexical sorting', () => {
        const second: TreeNode = {
            ...sibling,
            key: `${root.key}:2`,
            field: 'items[2]',
        };
        const tenth: TreeNode = {
            ...sibling,
            key: `${root.key}:10`,
            field: 'items[10]',
        };
        const index = buildTreeIndex([root, second, tenth]);

        expect(getVisibleTreeRows(index, new Set([root.key]))).toEqual([root, second, tenth]);
    });

    it('traverses arbitrary depth without recursive calls', () => {
        const deepNodes: TreeNode[] = [root];
        const expanded = new Set([root.key]);
        let parent = root;
        for (let depth = 1; depth <= 3000; depth++) {
            const child: TreeNode = {
                key: `deep:${depth}`,
                parentKey: parent.key,
                depth,
                field: 'nested',
                value: { display: '{...}', type: 'object' },
                expandable: depth < 3000,
            };
            deepNodes.push(child);
            expanded.add(child.key);
            parent = child;
        }
        const index = buildTreeIndex(deepNodes);
        expect(getVisibleTreeRows(index, expanded)).toEqual(deepNodes);
        expect(getVisibleTreeRows(index, setTreeNodeExpanded(root, expanded, false))).toEqual([root]);
    });

    it('respects host array expansion eligibility and never fabricates capped children', () => {
        const empty: TreeNode = {
            ...sibling,
            key: 'empty',
            field: 'empty',
            value: { display: '(elements: 0)', type: 'array' },
        };
        const ten: TreeNode = {
            ...object,
            key: 'ten',
            field: 'ten',
            value: { display: '(elements: 10)', type: 'array' },
        };
        const eleven: TreeNode = {
            ...sibling,
            key: 'eleven',
            field: 'eleven',
            value: { display: '(elements: 11)', type: 'array' },
        };
        const elements: TreeNode[] = Array.from(
            { length: 10 },
            (_, index): TreeNode => ({
                ...leaf,
                key: `ten:${index}`,
                parentKey: ten.key,
                field: `ten[${index}]`,
            }),
        );
        const arrayNodes = [root, empty, ten, ...elements, eleven];
        const index = buildTreeIndex(arrayNodes);
        let expanded: ReadonlySet<string> = new Set([root.key]);
        expanded = setTreeNodeExpanded(eleven, expanded, true);
        expanded = setTreeNodeExpanded(empty, expanded, true);
        expect([...expanded]).toEqual([root.key]);
        expect(getVisibleTreeRows(index, expanded)).toEqual([root, empty, ten, eleven]);
        expanded = setTreeNodeExpanded(ten, expanded, true);
        expect(getVisibleTreeRows(index, expanded)).toEqual([root, empty, ten, ...elements, eleven]);
    });
});

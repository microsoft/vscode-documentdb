/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { BSONTypes } from '@documentdb-js/schema-analyzer';
import * as l10n from '@vscode/l10n';
import { type Document, type ObjectId } from 'mongodb';
import { assignRowIdentities } from './documentIdentity';
import { toGridCellValue } from './toTablePage';
import { type GridCellValue, type TreeNode } from './types';

const ARRAY_EXPANSION_LIMIT = 10;

function toObjectDisplay(fieldCount: number): string {
    if (fieldCount === 0) {
        return '{}';
    }
    const count = fieldCount === 1 ? l10n.t('1 field') : l10n.t('{0} fields', fieldCount);
    return `{ ${count} }`;
}

function toArrayDisplay(elementCount: number): string {
    if (elementCount === 0) {
        return '[]';
    }
    const count = elementCount === 1 ? l10n.t('1 element') : l10n.t('{0} elements', elementCount);
    return `[ ${count} ]`;
}

export function toTreeNodes(documents: readonly Document[], identityTrusted: boolean): TreeNode[] {
    const nodes: TreeNode[] = [];
    const identities = assignRowIdentities(documents, identityTrusted);
    documents.forEach((document, index) => {
        const rowKey = identities[index].rowKey;
        const rootKey = JSON.stringify([rowKey]);
        const id: unknown = Object.prototype.hasOwnProperty.call(document, '_id') ? document._id : undefined;
        let field: string;
        if (id === null) {
            field = 'null';
        } else if (BSONTypes.inferType(id) === BSONTypes.ObjectId) {
            field = (id as ObjectId).toHexString();
        } else {
            field = JSON.stringify(id) ?? '';
        }
        const rootEntries = Object.entries(document);
        nodes.push({
            key: rootKey,
            parentKey: null,
            depth: 0,
            field,
            value: { display: toObjectDisplay(rootEntries.length), type: BSONTypes.Object },
            expandable: rootEntries.length > 0,
        });

        const stack = rootEntries
            .reverse()
            .map(([key, value]) => ({
                segments: [key] as (string | number)[],
                field: key,
                value: value as unknown,
                parentKey: rootKey,
            }));

        while (stack.length > 0) {
            const entry = stack.pop();
            if (!entry) {
                continue;
            }
            const key = JSON.stringify([rowKey, ...entry.segments]);
            const type = BSONTypes.inferType(entry.value);
            const children: { segment: string | number; field: string; value: unknown }[] = [];
            let value: GridCellValue;
            if (type === BSONTypes.Object) {
                for (const [field, child] of Object.entries(entry.value as object)) {
                    children.push({ segment: field, field, value: child });
                }
                value = { display: toObjectDisplay(children.length), type };
            } else if (Array.isArray(entry.value)) {
                value = { display: toArrayDisplay(entry.value.length), type };
                if (entry.value.length <= ARRAY_EXPANSION_LIMIT) {
                    entry.value.forEach((child, childIndex) => {
                        children.push({
                            segment: childIndex,
                            field: `${entry.field}[${childIndex}]`,
                            value: child as unknown,
                        });
                    });
                }
            } else {
                value = toGridCellValue(entry.value);
            }
            nodes.push({
                key,
                parentKey: entry.parentKey,
                depth: entry.segments.length,
                field: entry.field,
                value,
                expandable: children.length > 0,
            });
            for (const child of children.reverse()) {
                stack.push({
                    segments: [...entry.segments, child.segment],
                    field: child.field,
                    value: child.value,
                    parentKey: key,
                });
            }
        }
    });
    return nodes;
}

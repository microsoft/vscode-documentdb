/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { BSONTypes, valueToDisplayString } from '@documentdb-js/schema-analyzer';
import { type Document } from 'mongodb';
import { ext } from '../../extensionVariables';
import { assignRowIdentities } from './documentIdentity';
import { fieldColumnKey, ROOT_ID_COLUMN_KEY, type ColumnKey, type GridCellValue, type TablePage } from './types';

const OBJECT_PREVIEW_FIELD_LIMIT = 2;
const OBJECT_PREVIEW_KEY_LENGTH = 24;
const OBJECT_PREVIEW_VALUE_LENGTH = 40;

function toObjectPreview(value: object, maxLength = 120): string {
    const fields: string[] = [];
    let omitted = false;
    for (const key in value) {
        if (!Object.prototype.hasOwnProperty.call(value, key)) {
            continue;
        }
        if (fields.length === OBJECT_PREVIEW_FIELD_LIMIT) {
            omitted = true;
            break;
        }

        const fieldKey = key.length > OBJECT_PREVIEW_KEY_LENGTH ? `${key.slice(0, OBJECT_PREVIEW_KEY_LENGTH)}…` : key;
        const displayKey = /^[A-Za-z_$][\w$]*$/.test(fieldKey) ? fieldKey : JSON.stringify(fieldKey);
        const fieldValue = (value as Record<string, unknown>)[key];
        const fieldType = BSONTypes.inferType(fieldValue);
        let displayValue: string;
        if (Array.isArray(fieldValue)) {
            displayValue = '[...]';
        } else if (typeof fieldValue === 'string') {
            const boundedValue =
                fieldValue.length > OBJECT_PREVIEW_VALUE_LENGTH
                    ? `${fieldValue.slice(0, OBJECT_PREVIEW_VALUE_LENGTH)}…`
                    : fieldValue;
            displayValue = JSON.stringify(boundedValue);
        } else if (fieldType === BSONTypes.Undefined) {
            displayValue = 'undefined';
        } else if (
            fieldType === BSONTypes.Number ||
            fieldType === BSONTypes.Int32 ||
            fieldType === BSONTypes.Double ||
            fieldType === BSONTypes.Decimal128 ||
            fieldType === BSONTypes.Long ||
            fieldType === BSONTypes.Boolean ||
            fieldType === BSONTypes.Date ||
            fieldType === BSONTypes.ObjectId ||
            fieldType === BSONTypes.Null ||
            fieldType === BSONTypes.RegExp ||
            fieldType === BSONTypes.Binary ||
            fieldType === BSONTypes.Symbol ||
            fieldType === BSONTypes.Timestamp ||
            fieldType === BSONTypes.MinKey ||
            fieldType === BSONTypes.MaxKey ||
            fieldType === BSONTypes.UUID ||
            fieldType === BSONTypes.UUID_LEGACY
        ) {
            const scalarDisplay = toGridCellValue(fieldValue).display;
            displayValue =
                scalarDisplay.length > OBJECT_PREVIEW_VALUE_LENGTH
                    ? `${scalarDisplay.slice(0, OBJECT_PREVIEW_VALUE_LENGTH)}…`
                    : scalarDisplay;
        } else {
            displayValue = '{...}';
        }
        fields.push(`${displayKey}: ${displayValue}`);
    }

    const preview = fields.length === 0 ? '{}' : `{ ${fields.join(', ')}${omitted ? ', ...' : ''} }`;
    return preview.length > maxLength ? `${preview.slice(0, maxLength - 1)}…` : preview;
}

export function toGridCellValue(value: unknown): GridCellValue {
    const type = BSONTypes.inferType(value);
    try {
        return {
            display: Array.isArray(value)
                ? `array[${value.length}]`
                : type === BSONTypes.Object
                  ? toObjectPreview(value as object)
                  : (valueToDisplayString(value, type) ?? ''),
            type,
        };
    } catch {
        ext.outputChannel.warn('[DocumentGrid] Failed to format a cell value');
        return { display: '', type };
    }
}

export function toTablePage(
    documents: readonly Document[],
    path: readonly string[],
    schemaHeaders: readonly string[] | undefined,
    identityTrusted: boolean,
): TablePage {
    const identities = assignRowIdentities(documents, identityTrusted);
    // A projected page has no schema headers; discover fields from all returned rows instead.
    const projectedFields = new Set<string>();
    let hasRootId = schemaHeaders !== undefined;
    const rows = documents.map((document, index) => {
        const cells: Partial<Record<ColumnKey, GridCellValue>> = {};
        if (Object.prototype.hasOwnProperty.call(document, '_id')) {
            hasRootId = true;
            cells[ROOT_ID_COLUMN_KEY] = toGridCellValue(document._id);
        }

        let subdocument: unknown = document;
        for (const field of path) {
            if (
                subdocument !== null &&
                typeof subdocument === 'object' &&
                Object.prototype.hasOwnProperty.call(subdocument, field)
            ) {
                subdocument = (subdocument as Document)[field] as unknown;
            } else {
                subdocument = undefined;
                break;
            }
        }

        if (
            subdocument !== null &&
            typeof subdocument === 'object' &&
            (BSONTypes.inferType(subdocument) === BSONTypes.Object || Array.isArray(subdocument))
        ) {
            for (const [field, value] of Object.entries(subdocument)) {
                if (field !== '_id' || (schemaHeaders === undefined && path.length > 0)) {
                    cells[fieldColumnKey(field)] = toGridCellValue(value);
                    if (schemaHeaders === undefined) {
                        projectedFields.add(field);
                    }
                }
            }
        }
        return { ...identities[index], cells };
    });
    const fields = schemaHeaders?.filter((field) => field !== '_id') ?? [...projectedFields];
    return {
        path: [...path],
        columns: [
            ...(hasRootId ? [{ key: ROOT_ID_COLUMN_KEY, label: '_id' } as const] : []),
            ...fields.map((field) => ({ key: fieldColumnKey(field), label: field })),
        ],
        rows,
    };
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as l10n from '@vscode/l10n';
import { Double, EJSON, Int32, Long, type Code, type DBRef, type Document } from 'bson';

// Discriminators consumed by the BSON EJSON reader, including its legacy forms.
const ejsonTypeKeys = new Set([
    '$binary',
    '$code',
    '$date',
    '$dbPointer',
    '$maxKey',
    '$minKey',
    '$numberDecimal',
    '$numberDouble',
    '$numberInt',
    '$numberLong',
    '$oid',
    '$regex',
    '$regularExpression',
    '$symbol',
    '$timestamp',
    '$undefined',
    '$uuid',
]);
const companionKeys = new Map([
    ['$code', '$scope'],
    ['$regex', '$options'],
    ['$binary', '$type'],
]);

function isTypeKey(key: string, value: unknown): boolean {
    return ejsonTypeKeys.has(key) && (key === '$undefined' ? Boolean(value) : value != null);
}

function assertNoOwnTypeTag(value: object): void {
    if (Object.hasOwn(value, '_bsontype')) {
        throw new Error(l10n.t('Document View cannot safely edit a document with a literal "_bsontype" field.'));
    }
}

function isBsonLong(value: unknown): value is Long {
    return (
        value instanceof Long ||
        (typeof value === 'object' && value !== null && '_bsontype' in value && value._bsontype === 'Long')
    );
}

function isBsonDouble(value: unknown): value is Double {
    return (
        value instanceof Double ||
        (typeof value === 'object' && value !== null && '_bsontype' in value && value._bsontype === 'Double')
    );
}

function isBsonType(value: unknown, bsonType: string): boolean {
    return typeof value === 'object' && value !== null && '_bsontype' in value && value._bsontype === bsonType;
}

function preserveNumericTypesForEjson(value: unknown): unknown {
    if (value !== null && typeof value === 'object') {
        assertNoOwnTypeTag(value);
    }
    if (isBsonLong(value)) {
        return EJSON.serialize(value, { relaxed: false });
    }

    if (isBsonDouble(value)) {
        const numericValue = value.valueOf();
        // Integral doubles (including -0) would serialize as plain integers in relaxed EJSON
        // and be parsed back as Int32 or Long instead of Double.
        if (Number.isInteger(numericValue)) {
            return EJSON.serialize(value, { relaxed: false });
        }
        return value;
    }

    if (Array.isArray(value)) {
        return value.map(preserveNumericTypesForEjson);
    }

    if (isBsonType(value, 'DBRef')) {
        const dbRef = value as DBRef;
        // Rewritten in its EJSON shape so numerics in $id and extra fields keep their types.
        const result: Record<string, unknown> = {
            $ref: dbRef.collection,
            $id: preserveNumericTypesForEjson(dbRef.oid),
        };
        if (dbRef.db) {
            result.$db = dbRef.db;
        }
        return copyEntries(dbRef.fields, result);
    }

    if (isBsonType(value, 'Code')) {
        const code = value as Code;
        if (code.scope === null || code.scope === undefined) {
            return value;
        }
        return { $code: code.code, $scope: preserveNumericTypesForEjson(code.scope) };
    }

    if (
        value !== null &&
        typeof value === 'object' &&
        !('_bsontype' in value) &&
        !(value instanceof Date) &&
        !(value instanceof RegExp)
    ) {
        if (
            Object.entries(value).some(([key, child]) => isTypeKey(key, child)) ||
            (Object.hasOwn(value, '$ref') && Object.hasOwn(value, '$id'))
        ) {
            throw new Error(
                l10n.t('Document View cannot safely edit a literal document that resembles an Extended JSON type.'),
            );
        }
        return copyEntries(value, {});
    }

    return value;
}

function copyEntries(source: object, target: Record<string, unknown>): Record<string, unknown> {
    for (const [key, entryValue] of Object.entries(source)) {
        // defineProperty keeps an own "__proto__" field as data instead of replacing the prototype.
        Object.defineProperty(target, key, {
            value: preserveNumericTypesForEjson(entryValue),
            enumerable: true,
            writable: true,
            configurable: true,
        });
    }
    return target;
}

/**
 * Serializes a BSON document to pretty-printed Extended JSON for the Document View editor.
 * Keeps relaxed formatting for readability while preserving explicit `$numberLong` and
 * integral `$numberDouble` wrappers where relaxed EJSON would lose precision or BSON types.
 */
export function stringifyDocumentForEditor(document: Document | null): string {
    return EJSON.stringify(preserveNumericTypesForEjson(document), undefined, 4);
}

function validateEditorValue(_key: string, value: unknown): unknown {
    if (
        typeof value === 'number' &&
        (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value)))
    ) {
        throw new Error(
            l10n.t('This number is outside the safe range for a plain JSON number. Use a quoted $numberLong, $numberDouble, or $numberDecimal value.'),
        );
    }
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        return value;
    }
    assertNoOwnTypeTag(value);
    const entries = Object.entries(value);
    for (const [key, child] of entries) {
        if (!isTypeKey(key, child)) {
            continue;
        }
        const companion = companionKeys.get(key);
        if (entries.some(([name]) => name !== key && name !== companion)) {
            throw new Error(
                l10n.t('The {0} wrapper contains extra fields that would be discarded. Remove them before saving.', key),
            );
        }
        if (key === '$numberLong' || key === '$numberInt' || key === '$numberDouble') {
            if (typeof child !== 'string') {
                throw new Error(l10n.t('The value of {0} must be a quoted number.', key));
            }
            if (key === '$numberInt') {
                Int32.fromString(child);
            } else if (key === '$numberDouble') {
                Double.fromString(child);
            } else if (!/^-?\d{1,19}$/.test(child) || BigInt.asIntN(64, BigInt(child)) !== BigInt(child)) {
                throw new Error(l10n.t('The value of $numberLong must be a signed 64-bit integer.'));
            }
        }
    }
    return value;
}

/**
 * Parses Extended JSON from the Document View editor back into a BSON document
 * without relaxing explicit `$numberLong`, `$numberDouble`, or `$numberInt` wrappers.
 */
export function parseDocumentFromEditor(documentContent: string): Document {
    // Validate before the canonical EJSON reviver can clamp, wrap or discard input.
    JSON.parse(documentContent, validateEditorValue);
    const document: unknown = EJSON.parse(documentContent, { relaxed: false });
    if (document === null || typeof document !== 'object' || Object.getPrototypeOf(document) !== Object.prototype) {
        throw new Error(l10n.t('The editor content must be a document, not a single BSON value or an array.'));
    }
    return document as Document;
}

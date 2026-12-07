/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as l10n from '@vscode/l10n';
import { Double, EJSON, Int32, Long, type Code, type DBRef, type Document } from 'bson';
import { isDeepStrictEqual } from 'node:util';
import { DocumentEditRefusedError } from '../../../documentdb/DocumentEditRefusedError';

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
    return (
        ejsonTypeKeys.has(key) &&
        (key === '$undefined' ? Boolean(value) : value !== null && value !== undefined)
    );
}

function assertNoOwnTypeTag(value: object): void {
    if (Object.hasOwn(value, '_bsontype')) {
        throw new DocumentEditRefusedError(
            'literalBsonTypeField',
            l10n.t('Document View cannot safely edit a document with a literal "_bsontype" field.'),
        );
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
        if (dbRef.db !== null && dbRef.db !== undefined) {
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
            throw new DocumentEditRefusedError(
                'literalExtendedJsonShape',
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

// Compare decimal spellings without converting their significant digits to a JS number.
function normalizedDecimal(token: string): string {
    const [mantissa, exponent = '0'] = token.toLowerCase().split('e');
    const [whole, fraction = ''] = mantissa.replace(/^[+-]/, '').split('.');
    const digits = (whole + fraction).replace(/^0+/, '');
    let end = digits.length;
    while (end > 0 && digits[end - 1] === '0') {
        end--;
    }
    const scale = Number(exponent) - fraction.length + digits.length - end;
    return end ? `${token.startsWith('-') ? '-' : ''}${digits.slice(0, end)}e${scale}` : '0';
}

function assertWrapperRoundTrip(value: object, key: string, child: unknown): void {
    const parsed: unknown = EJSON.deserialize(value, { relaxed: false });
    // Both forms are produced by Document View or canonical EJSON. Do not silently drop
    // payload fields, wrap timestamp components, or accept a DBRef-shaped literal we cannot reopen.
    if (key !== '$ref' || isBsonType(parsed, 'DBRef')) {
        if (
            isDeepStrictEqual(value, EJSON.serialize(preserveNumericTypesForEjson(parsed))) ||
            isDeepStrictEqual(value, EJSON.serialize(parsed, { relaxed: false })) ||
            (parsed instanceof Date && Number.isFinite(parsed.getTime()) && parsed.toISOString() === child)
        ) {
            return;
        }
    }
    throw new DocumentEditRefusedError(
        'wrapperNotRoundTrippable',
        l10n.t(
            'Document View cannot save this {0} value without changing it. Use its standard Extended JSON form.',
            key,
        ),
    );
}

function validateEditorValue(_key: string, value: unknown, context?: { source?: string }): unknown {
    if (typeof value === 'number') {
        const source = context?.source;
        if (
            !Number.isFinite(value) ||
            (Number.isInteger(value) && !Number.isSafeInteger(value)) ||
            !source ||
            (source !== String(value) && normalizedDecimal(source) !== normalizedDecimal(String(value)))
        ) {
            throw new DocumentEditRefusedError(
                'unsafePlainNumber',
                l10n.t(
                    'This number cannot be saved unchanged as a plain JSON number. Use a quoted $numberLong, $numberDouble, or $numberDecimal value.',
                ),
            );
        }
        return value;
    }
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        return value;
    }
    assertNoOwnTypeTag(value);
    if (Object.hasOwn(value, '$ref') && Object.hasOwn(value, '$id')) {
        assertWrapperRoundTrip(value, '$ref', undefined);
    }
    const entries = Object.entries(value);
    for (const [key, child] of entries) {
        if (!isTypeKey(key, child)) {
            continue;
        }
        if (key === '$undefined' || key === '$dbPointer') {
            throw new DocumentEditRefusedError(
                'legacyBsonType',
                l10n.t('Document View cannot save the legacy {0} BSON type without changing it.', key),
            );
        }
        const companion = companionKeys.get(key);
        if (entries.some(([name]) => name !== key && name !== companion)) {
            throw new DocumentEditRefusedError(
                'wrapperExtraFields',
                l10n.t(
                    'The {0} wrapper contains extra fields that would be discarded. Remove them before saving.',
                    key,
                ),
            );
        }
        if (key === '$numberLong' || key === '$numberInt' || key === '$numberDouble') {
            if (typeof child !== 'string') {
                throw new DocumentEditRefusedError(
                    'numericWrapperNotQuoted',
                    l10n.t('The value of {0} must be a quoted number.', key),
                );
            }
            if (key === '$numberInt') {
                Int32.fromString(child);
            } else if (key === '$numberDouble') {
                if (Double.fromString(child).valueOf() === 0 && normalizedDecimal(child) !== '0') {
                    throw new DocumentEditRefusedError(
                        'numberDoubleUnderflow',
                        l10n.t('This $numberDouble value is too small to represent without changing it to zero.'),
                    );
                }
            } else if (!/^-?\d{1,19}$/.test(child) || BigInt.asIntN(64, BigInt(child)) !== BigInt(child)) {
                throw new DocumentEditRefusedError(
                    'numberLongOutOfRange',
                    l10n.t('The value of $numberLong must be a signed 64-bit integer.'),
                );
            }
        } else if (key === '$date' || key === '$timestamp' || key === '$regularExpression' || key === '$binary') {
            assertWrapperRoundTrip(value, key, child);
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
        throw new DocumentEditRefusedError(
            'notADocument',
            l10n.t('The editor content must be a document, not a single BSON value or an array.'),
        );
    }
    // JS enumerates array-index keys before _id, even when the server stores _id first.
    if (Object.keys(document).some((key) => /^(0|[1-9]\d*)$/.test(key) && Number(key) < 0xffffffff)) {
        throw new DocumentEditRefusedError(
            'topLevelArrayIndexKey',
            l10n.t('Document View cannot safely save a document with a top-level array-index field name.'),
        );
    }
    return document as Document;
}

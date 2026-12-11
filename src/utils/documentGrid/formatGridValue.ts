/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    Binary,
    BSONRegExp,
    BSONSymbol,
    Code,
    DBRef,
    Decimal128,
    Double,
    EJSON,
    Int32,
    Long,
    MaxKey,
    MinKey,
    ObjectId,
    Timestamp,
} from 'bson';
import { type GridValueCopyFormat } from './types';

function quote(text: string): string {
    return JSON.stringify(text)
        .replace(/\u2028/g, '\\u2028')
        .replace(/\u2029/g, '\\u2029');
}

function numberText(value: number): string {
    return Object.is(value, -0) ? '-0' : String(value);
}

function isPlainDocument(value: unknown): value is Record<string, unknown> {
    if (value === null || typeof value !== 'object') {
        return false;
    }
    const prototype: unknown = Object.getPrototypeOf(value);
    return prototype === null || prototype === Object.prototype;
}

export class GridValueNotCopyableError extends Error {
    constructor() {
        super('Grid value contains an invalid date');
        this.name = 'GridValueNotCopyableError';
    }
}

function containsInvalidDate(value: unknown): boolean {
    if (value instanceof Date) {
        return Number.isNaN(value.getTime());
    }
    if (Array.isArray(value)) {
        return value.some(containsInvalidDate);
    }
    if (value instanceof Code) {
        return value.scope !== null && containsInvalidDate(value.scope);
    }
    if (value instanceof DBRef) {
        return containsInvalidDate(value.oid) || containsInvalidDate(value.fields);
    }
    return isPlainDocument(value) && Object.values(value).some(containsInvalidDate);
}

function toShellLiteral(value: unknown): string {
    if (typeof value === 'string') {
        return quote(value);
    }
    if (typeof value === 'number') {
        return numberText(value);
    }
    if (typeof value === 'bigint') {
        return `NumberLong(${quote(String(value))})`;
    }
    if (value === null || value === undefined || typeof value === 'boolean') {
        return String(value);
    }
    if (Array.isArray(value)) {
        return `[${Array.from(value, toShellLiteral).join(', ')}]`;
    }
    if (value instanceof ObjectId) {
        return `ObjectId(${quote(value.toHexString())})`;
    }
    if (value instanceof Date) {
        return `new Date(${numberText(value.getTime())})`;
    }
    if (value instanceof Int32) {
        return `NumberInt(${value.value})`;
    }
    if (value instanceof Double) {
        return `Double(${numberText(value.value)})`;
    }
    if (value instanceof Decimal128) {
        return `NumberDecimal(${quote(value.toString())})`;
    }
    if (value instanceof Timestamp) {
        return `Timestamp(${value.getHighBitsUnsigned()}, ${value.getLowBitsUnsigned()})`;
    }
    if (value instanceof Long) {
        return `NumberLong(${quote(value.toString())})`;
    }
    if (value instanceof Binary) {
        return `BinData(${value.sub_type}, ${quote(value.toString('base64'))})`;
    }
    if (value instanceof BSONRegExp) {
        return `BSONRegExp(${quote(value.pattern)}, ${quote(value.options)})`;
    }
    if (value instanceof RegExp) {
        return `RegExp(${quote(value.source)}, ${quote(value.flags)})`;
    }
    if (value instanceof BSONSymbol) {
        return `BSONSymbol(${quote(value.value)})`;
    }
    if (value instanceof Code) {
        return `Code(${quote(value.code)}${value.scope ? `, ${toShellLiteral(value.scope)}` : ''})`;
    }
    if (value instanceof DBRef) {
        return `DBRef(${quote(value.collection)}, ${toShellLiteral(value.oid)}, ${toShellLiteral(value.db)}, ${toShellLiteral(value.fields)})`;
    }
    if (value instanceof MinKey || value instanceof MaxKey) {
        return `${value._bsontype}()`;
    }
    if (isPlainDocument(value)) {
        const fields = Object.entries(value).map(([key, child]) => {
            // A plain "__proto__" property in a JavaScript literal sets the prototype instead.
            const name = key === '__proto__' ? `[${quote(key)}]` : quote(key);
            return `${name}: ${toShellLiteral(child)}`;
        });
        return `{${fields.join(', ')}}`;
    }
    throw new TypeError('Unsupported grid value');
}

function toCanonicalExtendedJson(value: unknown): string {
    if (Array.isArray(value)) {
        return `[${Array.from(value, toCanonicalExtendedJson).join(',')}]`;
    }
    if (isPlainDocument(value)) {
        // A stored field named "_bsontype" is data, but EJSON treats it as an internal tag
        // when handed the whole object. Serialize the document fields and delegate BSON leaves.
        const fields = Object.entries(value).map(
            ([key, child]) => `${JSON.stringify(key)}:${toCanonicalExtendedJson(child)}`,
        );
        return `{${fields.join(',')}}`;
    }
    return EJSON.stringify(value, { relaxed: false });
}

export function formatGridValue(value: unknown, display: string, format: GridValueCopyFormat): string {
    if (containsInvalidDate(value)) {
        throw new GridValueNotCopyableError();
    }

    switch (format) {
        case 'display':
            return display;
        case 'canonical':
            return toCanonicalExtendedJson(value);
        case 'shell':
            return toShellLiteral(value);
    }
}

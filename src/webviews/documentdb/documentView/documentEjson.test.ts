/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { BSON, BSONRegExp, Code, DBRef, Decimal128, Double, EJSON, Int32, Long, ObjectId, Timestamp } from 'bson';
import { describe, expect, it } from 'vitest';
import { parseDocumentFromEditor, stringifyDocumentForEditor } from './documentEjson';

describe('documentEjson', () => {
    it.each([
        { _bsontype: 'Code', code: 'x', scope: { n: 1 }, keep: 'valuable' },
        { _bsontype: 'DBRef', collection: 'items', oid: 1, fields: {}, keep: 'valuable' },
        { $numberLong: '5', unit: 'kg' },
        { $numberLong: '5' },
    ])('refuses to render a literal object as a BSON wrapper', (literal) => {
        expect(() => stringifyDocumentForEditor({ nested: [literal] })).toThrow(/cannot safely edit/);
    });

    it('preserves BSON regex options and unrelated literal dollar fields on save', () => {
        const bytes = BSON.serialize({ regex: new BSONRegExp('a b', 'ix'), nested: { $unit: 'kg' } });
        const original = BSON.deserialize(bytes, { promoteValues: false, bsonRegExp: true });
        expect(BSON.serialize(parseDocumentFromEditor(stringifyDocumentForEditor(original)))).toEqual(bytes);
    });

    it('accepts explicit integer boundaries and a large explicit Double without changing their BSON bytes', () => {
        const doc = { min: Long.MIN_VALUE, max: Long.MAX_VALUE, int: new Int32(-2147483648), big: new Double(2 ** 63) };
        expect(BSON.serialize(parseDocumentFromEditor(stringifyDocumentForEditor(doc)))).toEqual(BSON.serialize(doc));
    });

    it('accepts equivalent decimal spellings and exact standard date and timestamp forms', () => {
        const document = {
            n: new Double(0.125),
            zero: new Double(-0),
            date: new Date(0),
            timestamp: new Timestamp({ t: 0xffffffff, i: 1 }),
        };
        const text =
            '{"n":1.2500E-1,"zero":-0.0,"date":{"$date":"1970-01-01T00:00:00.000Z"},"timestamp":{"$timestamp":{"t":4294967295,"i":1}}}';
        for (const input of [
            text,
            stringifyDocumentForEditor(document),
            EJSON.stringify(document, { relaxed: false }),
        ]) {
            expect(BSON.serialize(parseDocumentFromEditor(input))).toEqual(BSON.serialize(document));
        }
    });

    it('preserves Long, integral Double, and Int32 across read -> editor -> save round-trips', () => {
        const id = new ObjectId('65f1a2b3c4d5e6f708192a3b');
        const original = {
            _id: id,
            smallLong: Long.fromNumber(5),
            bigLong: Long.fromString('9007199254740993'),
            integralDouble: new Double(1),
            largeIntegralDouble: new Double(3000000000),
            negativeZeroDouble: new Double(-0),
            fractionalDouble: new Double(1.5),
            int32: new Int32(7),
            decimal: Decimal128.fromString('12.34'),
            nested: {
                arr: [Long.fromNumber(42), new Double(2), new Double(2.5), new Int32(3)],
            },
        };

        // Simulate reading from MongoDB with promoteValues: false
        const readFromDb = BSON.deserialize(BSON.serialize(original), { promoteValues: false });
        const editorText = stringifyDocumentForEditor(readFromDb);

        // Ordinary Int32 and fractional Double stay readable as plain JSON numbers
        expect(editorText).toContain('"int32": 7');
        expect(editorText).toContain('"fractionalDouble": 1.5');

        // Long and integral Double keep explicit wrappers so precision and BSON types survive
        expect(editorText).toContain('"$numberLong": "5"');
        expect(editorText).toContain('"$numberLong": "9007199254740993"');
        expect(editorText).toContain('"$numberDouble": "1.0"');
        expect(editorText).toContain('"$numberDouble": "3000000000.0"');
        expect(editorText).toContain('"$numberDouble": "-0.0"');

        // Simulate parsing on save and persisting back to BSON
        const parsedForSave = parseDocumentFromEditor(editorText);
        const savedInDb = BSON.deserialize(BSON.serialize(parsedForSave), { promoteValues: false });

        expect(savedInDb._id).toBeInstanceOf(ObjectId);
        expect((savedInDb._id as ObjectId).toHexString()).toBe(id.toHexString());

        expect(savedInDb.smallLong).toBeInstanceOf(Long);
        expect((savedInDb.smallLong as Long).toString()).toBe('5');

        expect(savedInDb.bigLong).toBeInstanceOf(Long);
        expect((savedInDb.bigLong as Long).toString()).toBe('9007199254740993');

        expect(savedInDb.integralDouble).toBeInstanceOf(Double);
        expect((savedInDb.integralDouble as Double).valueOf()).toBe(1);

        expect(savedInDb.largeIntegralDouble).toBeInstanceOf(Double);
        expect((savedInDb.largeIntegralDouble as Double).valueOf()).toBe(3000000000);

        expect(savedInDb.negativeZeroDouble).toBeInstanceOf(Double);
        expect(Object.is((savedInDb.negativeZeroDouble as Double).valueOf(), -0)).toBe(true);

        expect(savedInDb.fractionalDouble).toBeInstanceOf(Double);
        expect((savedInDb.fractionalDouble as Double).valueOf()).toBe(1.5);

        expect(savedInDb.int32).toBeInstanceOf(Int32);
        expect((savedInDb.int32 as Int32).valueOf()).toBe(7);

        expect(savedInDb.decimal).toBeInstanceOf(Decimal128);
        expect((savedInDb.decimal as Decimal128).toString()).toBe('12.34');

        const nestedArr = (savedInDb.nested as { arr: unknown[] }).arr;
        expect(nestedArr[0]).toBeInstanceOf(Long);
        expect((nestedArr[0] as Long).toString()).toBe('42');
        expect(nestedArr[1]).toBeInstanceOf(Double);
        expect((nestedArr[1] as Double).valueOf()).toBe(2);
        expect(nestedArr[2]).toBeInstanceOf(Double);
        expect((nestedArr[2] as Double).valueOf()).toBe(2.5);
        expect(nestedArr[3]).toBeInstanceOf(Int32);
        expect((nestedArr[3] as Int32).valueOf()).toBe(3);
    });

    it('keeps an own __proto__ field as data instead of dropping it', () => {
        const readFromDb = BSON.deserialize(
            BSON.serialize(EJSON.parse('{"a":1,"__proto__":{"n":{"$numberLong":"5"}}}', { relaxed: false })),
            { promoteValues: false },
        );

        const editorText = stringifyDocumentForEditor(readFromDb);
        expect(editorText).toContain('"__proto__"');

        const saved = BSON.deserialize(BSON.serialize(parseDocumentFromEditor(editorText)), {
            promoteValues: false,
        });
        expect(Object.keys(saved)).toEqual(['a', '__proto__']);
        expect(Object.getPrototypeOf(saved)).toBe(Object.prototype);
        const protoField = Object.getOwnPropertyDescriptor(saved, '__proto__')?.value as { n: unknown };
        expect(protoField.n).toBeInstanceOf(Long);
    });

    it('preserves numeric types inside DBRef and Code with scope', () => {
        const original = {
            ref: new DBRef('items', Long.fromString('9007199254740993') as unknown as ObjectId, 'shop', {
                weight: new Double(1),
            }),
            fn: new Code('function () { return n; }', { n: new Double(2), m: Long.fromNumber(3) }),
        };
        const readFromDb = BSON.deserialize(BSON.serialize(original), { promoteValues: false });

        const saved = BSON.deserialize(
            BSON.serialize(parseDocumentFromEditor(stringifyDocumentForEditor(readFromDb))),
            { promoteValues: false },
        );

        const ref = saved.ref as DBRef;
        expect(ref).toBeInstanceOf(DBRef);
        expect(ref.collection).toBe('items');
        expect(ref.db).toBe('shop');
        expect((ref.oid as unknown as Long).toString()).toBe('9007199254740993');
        expect(ref.fields.weight).toBeInstanceOf(Double);

        const fn = saved.fn as Code;
        expect(fn).toBeInstanceOf(Code);
        expect(fn.scope?.n).toBeInstanceOf(Double);
        expect(fn.scope?.m).toBeInstanceOf(Long);
    });

    it('handles null documents and non-finite doubles', () => {
        expect(stringifyDocumentForEditor(null)).toBe('null');

        const doc = BSON.deserialize(BSON.serialize({ nanVal: new Double(NaN), infVal: new Double(Infinity) }), {
            promoteValues: false,
        });
        const editorText = stringifyDocumentForEditor(doc);
        const saved = BSON.deserialize(BSON.serialize(parseDocumentFromEditor(editorText)), {
            promoteValues: false,
        });

        expect(saved.nanVal).toBeInstanceOf(Double);
        expect(Number.isNaN((saved.nanVal as Double).valueOf())).toBe(true);
        expect(saved.infVal).toBeInstanceOf(Double);
        expect((saved.infVal as Double).valueOf()).toBe(Infinity);
    });
});

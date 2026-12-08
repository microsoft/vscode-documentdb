/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Code, DBRef, ObjectId } from 'bson';
import { describe, expect, it } from 'vitest';

import { formatGridValue, GridValueNotCopyableError } from './formatGridValue';
import { type GridValueCopyFormat } from './types';

const formats = ['display', 'canonical', 'shell'] as const satisfies readonly GridValueCopyFormat[];
const invalidDate = new Date(Number.NaN);

describe('formatGridValue', () => {
    it.each(formats)('refuses a direct invalid date in %s format', (format) => {
        expect(() => formatGridValue(invalidDate, 'Invalid Date', format)).toThrow(GridValueNotCopyableError);
    });

    it.each(formats)('refuses nested invalid dates in %s format before serializing', (format) => {
        const invalidValues = [
            { valid: 1, invalid: invalidDate },
            ['valid', { invalid: invalidDate }],
            new Code('return value;', { invalid: invalidDate }),
            new DBRef('items', new ObjectId(), undefined, { invalid: invalidDate }),
            new DBRef('items', invalidDate as unknown as ObjectId),
        ];

        for (const value of invalidValues) {
            expect(() => formatGridValue(value, 'parent display', format)).toThrow(GridValueNotCopyableError);
        }
    });

    it('copies a valid sibling with unchanged exact output', () => {
        const value = { validDate: new Date(0), sibling: 'kept' };

        expect(formatGridValue(value, '{ validDate: Jan 1, 1970, sibling: "kept" }', 'display')).toBe(
            '{ validDate: Jan 1, 1970, sibling: "kept" }',
        );
        expect(formatGridValue(value, '', 'canonical')).toBe(
            '{"validDate":{"$date":{"$numberLong":"0"}},"sibling":"kept"}',
        );
        expect(formatGridValue(value, '', 'shell')).toBe('{"validDate": new Date(0), "sibling": "kept"}');
    });
});

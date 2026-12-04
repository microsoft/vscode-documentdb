/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ParseMode, parse as parseShellBSON } from '@mongodb-js/shell-bson-parser';
import { parseExpressionAt } from 'acorn';
import { simple } from 'acorn-walk';
import { BSONRegExp, BSONSymbol, Code, DBRef } from 'bson';
import { type Document, type Filter } from 'mongodb';
import { randomUUID } from 'node:crypto';
import * as vscode from 'vscode';
import { QueryError } from '../errors/QueryError';

/**
 * Parses a user-provided filter query string into a DocumentDB filter object.
 *
 * Uses `@mongodb-js/shell-bson-parser` in Loose mode, which supports:
 * - Unquoted keys: `{ name: 1 }`
 * - Single-quoted strings: `{ name: 'Alice' }`
 * - BSON constructors: `ObjectId("...")`, `UUID("...")`, `ISODate("...")`, etc.
 * - JS expressions: `Math.min(1.7, 2)`, `Date.now()`, arithmetic
 * - MongoDB Extended JSON: `{ "$oid": "..." }`
 *
 * Replaces the previous hand-rolled regex-based converter + EJSON.parse pipeline.
 */
export function toFilterQueryObj(queryString: string): Filter<Document> {
    try {
        if (queryString.trim().length === 0) {
            return {} as Filter<Document>;
        }
        return parseFilterWithShellLiterals(queryString) as Filter<Document>;
    } catch (error) {
        const cause = error instanceof Error ? error : new Error(String(error));
        throw new QueryError(
            'INVALID_FILTER',
            vscode.l10n.t(
                'Invalid filter syntax: {0}. Please use valid JSON or a DocumentDB API expression, for example: { name: "value" }',
                cause.message,
            ),
            cause,
        );
    }

    function parseFilterWithShellLiterals(source: string): unknown {
        const parse = (input: string): unknown => parseShellBSON(input, { mode: ParseMode.Loose });
        if (!/\b(?:BSONRegExp|BSONSymbol|__proto__)\b/.test(source)) {
            return parse(source);
        }

        // The filter parser does not expose these two shell constructors or accept computed keys.
        // Rewrite only literal syntax by AST range, then let its existing allowlist parse the filter.
        const replacements: { start: number; end: number; text: string }[] = [];
        const values = new Map<string, BSONRegExp | BSONSymbol>();
        simple(parseExpressionAt(source, 0, { ecmaVersion: 2020 }), {
            Property(node) {
                if (node.computed && node.key.type === 'Literal' && node.key.value === '__proto__') {
                    const key = /^\[\s*(['"])__proto__\1\s*\]/.exec(source.slice(node.start));
                    if (key) {
                        replacements.push({ start: node.start, end: node.start + key[0].length, text: '"__proto__"' });
                    }
                }
            },
            CallExpression(node) {
                if (node.callee.type !== 'Identifier') {
                    return;
                }
                const name = node.callee.name;
                const [first, second] = node.arguments;
                if (
                    (name !== 'BSONRegExp' && name !== 'BSONSymbol') ||
                    first?.type !== 'Literal' ||
                    typeof first.value !== 'string' ||
                    node.arguments.length > (name === 'BSONRegExp' ? 2 : 1) ||
                    (second && (second.type !== 'Literal' || typeof second.value !== 'string'))
                ) {
                    return;
                }
                const value =
                    name === 'BSONRegExp'
                        ? new BSONRegExp(first.value, typeof second?.value === 'string' ? second.value : undefined)
                        : new BSONSymbol(first.value);
                const key = randomUUID();
                values.set(key, value);
                replacements.push({ start: node.start, end: node.end, text: `Symbol("${key}")` });
            },
        });

        let rewritten = source;
        for (const { start, end, text } of replacements.sort((a, b) => b.start - a.start)) {
            rewritten = rewritten.slice(0, start) + text + rewritten.slice(end);
        }
        const result = parse(rewritten);
        return values.size === 0 ? result : restoreShellLiterals(result, values);
    }

    function restoreShellLiterals(value: unknown, literals: ReadonlyMap<string, BSONRegExp | BSONSymbol>): unknown {
        if (value instanceof BSONSymbol) {
            return literals.get(value.value) ?? value;
        }
        if (Array.isArray(value)) {
            return value.map((item) => restoreShellLiterals(item, literals));
        }
        if (value instanceof Map) {
            for (const [key, child] of value) {
                value.set(key, restoreShellLiterals(child, literals));
            }
        } else if (
            value !== null &&
            typeof value === 'object' &&
            (value instanceof Code || value instanceof DBRef || Object.getPrototypeOf(value) === Object.prototype)
        ) {
            const document = value as Record<string, unknown>;
            for (const key of Object.keys(document)) {
                document[key] = restoreShellLiterals(document[key], literals);
            }
        }
        return value;
    }
}

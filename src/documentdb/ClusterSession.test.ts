/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { BSON, BSONRegExp, BSONSymbol, Double, EJSON, Int32, Long, ObjectId } from 'bson';
import { type Document } from 'mongodb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import { fieldColumnKey, getCell, ROOT_ID_COLUMN_KEY, type TreeColumnKey } from '../utils/documentGrid/types';
import { copyGridCell, registerGridClipboardCommands } from '../webviews/documentdb/collectionView/tableCellClipboard';
import { ClustersClient } from './ClustersClient';
import { ClusterSession } from './ClusterSession';
import { toFilterQueryObj } from './utils/toFilterQuery';

const { binding, runFindQuery, writeText } = vi.hoisted(() => ({
    binding: { clusterId: 'table-test', fingerprint: 'table-test', generation: 1 },
    runFindQuery: vi.fn(),
    writeText: vi.fn(),
}));
vi.mock('vscode', async (importOriginal) => {
    const original = await importOriginal<typeof vscode>();
    return { ...original, env: { ...original.env, clipboard: { writeText } } };
});

vi.mock('./ClustersClient', () => {
    const client = { binding, runFindQuery, deleteDocuments: () => Promise.resolve(true) };
    return {
        ClustersClient: {
            getClient: () => Promise.resolve(client),
            resolveBoundClient: () => Promise.resolve(client),
            getEpoch: () => 0,
            getLatchReason: () => undefined,
            getBinding: () => binding,
            assertBindingActive: vi.fn(),
            reportFailure: vi.fn(),
        },
    };
});
vi.mock('../extensionVariables', () => ({ ext: { outputChannel: { trace: vi.fn() } } }));

describe('ClusterSession Table pages', () => {
    let sessionId: string;
    let session: ClusterSession;

    beforeEach(async () => {
        runFindQuery.mockReset();
        sessionId = await ClusterSession.initNewSession('table-test');
        session = ClusterSession.getSession(sessionId);
    });

    afterEach(() => {
        ClusterSession.closeSession(sessionId);
        vi.restoreAllMocks();
        writeText.mockClear();
    });

    it('uses only executed projection fields without clearing the shared schema', async () => {
        runFindQuery
            .mockResolvedValueOnce([{ _id: 1, title: 'a', rating: 5, secret: 'wide' }])
            .mockResolvedValueOnce([{ title: 'a' }, { rating: 0 }])
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([{ _id: 2, title: 'b' }]);

        await session.runFindQueryWithCache('db', 'projection', {}, 1, 50);
        const headers = (): readonly string[] => session.getCurrentPageAsTable([]).columns.map(({ label }) => label);
        expect(headers()).toEqual(expect.arrayContaining(['_id', 'title', 'rating', 'secret']));

        const project = '{ title: 1, rating: 1, _id: 0 }';
        await session.runFindQueryWithCache('db', 'projection', { project }, 1, 50);
        const projected = session.getCurrentPageAsTable([]);
        expect(projected.columns.map(({ label }) => label)).toEqual(['title', 'rating']);
        expect(getCell(projected.rows[0], fieldColumnKey('rating'))).toBeUndefined();
        expect(getCell(projected.rows[1], fieldColumnKey('rating'))?.display).toBe('0');
        expect(session.getKnownFields()).toEqual(expect.arrayContaining([expect.objectContaining({ path: 'secret' })]));

        await session.runFindQueryWithCache('db', 'projection', { filter: '{ rating: 99 }', project }, 1, 50);
        expect(headers()).toEqual(['title', 'rating']);

        await session.runFindQueryWithCache('db', 'projection', { project: '{ }' }, 1, 50);
        expect(headers()).toEqual(expect.arrayContaining(['_id', 'title', 'rating', 'secret']));
    });

    it.each([
        {
            name: 'explicit root ID and missing field',
            project: '{ _id: 1, address: 1 }',
            path: [],
            keys: [ROOT_ID_COLUMN_KEY, fieldColumnKey('address')],
        },
        {
            name: 'implicit root ID',
            project: '{ address: 1 }',
            path: [],
            keys: [ROOT_ID_COLUMN_KEY, fieldColumnKey('address')],
        },
        {
            name: 'boolean inclusion and ID exclusion',
            project: '{ address: true, _id: false }',
            path: [],
            keys: [fieldColumnKey('address')],
        },
        {
            name: 'computed outputs without expression-argument columns',
            project: '{ alias: "$name", address: { $literal: { city: "Paris" } }, _id: 0 }',
            path: [],
            keys: [fieldColumnKey('alias'), fieldColumnKey('address')],
        },
        {
            name: 'root of dotted selections',
            project: '{ "address.city": 1, "address.zip": 1, _id: 0 }',
            path: [],
            keys: [fieldColumnKey('address')],
        },
        {
            name: 'nested dotted selections',
            project: '{ "address.city": 1, "address.zip": 1, _id: 0 }',
            path: ['address'],
            keys: [fieldColumnKey('city'), fieldColumnKey('zip')],
        },
        {
            name: 'nested projection syntax',
            project: '{ address: { city: 1, zip: true }, _id: 0 }',
            path: ['address'],
            keys: [fieldColumnKey('city'), fieldColumnKey('zip')],
        },
        {
            name: 'distinct root and nested ID columns',
            project: '{ "address._id": 1, "address.city": 1 }',
            path: ['address'],
            keys: [ROOT_ID_COLUMN_KEY, fieldColumnKey('_id'), fieldColumnKey('city')],
        },
        {
            name: 'exclusion-only projection',
            project: '{ secret: 0 }',
            path: [],
            keys: [],
        },
        {
            name: 'nested exclusions',
            project: '{ address: { city: 0 }, _id: 0 }',
            path: [],
            keys: [],
        },
        {
            name: 'unknown children of a selected whole object',
            project: '{ address: 1, _id: 0 }',
            path: ['address'],
            keys: [],
        },
        {
            name: 'computed object children are not projection paths',
            project: '{ address: { $literal: { city: "Paris" } }, _id: 0 }',
            path: ['address'],
            keys: [],
        },
    ])('retains the correct empty-page hints for $name', async ({ project, path, keys }): Promise<void> => {
        runFindQuery.mockResolvedValueOnce([]);

        await session.runFindQueryWithCache('db', 'hints', { project }, 1, 50);
        const page = session.getCurrentPageAsTable(path);

        expect(page.columns.map(({ key }) => key)).toEqual(keys);
        expect(page.rows).toEqual([]);
    });

    it('keeps hints out of shared schema and copying while retaining additional returned fields', async (): Promise<void> => {
        runFindQuery.mockResolvedValueOnce([{ _id: 'root', extra: 'returned' }]);
        await session.runFindQueryWithCache('db', 'hint-isolation', { project: '{ _id: 1, address: 1 }' }, 1, 50);
        const page = session.getCurrentPageAsTable([]);

        expect(page.columns.map(({ label }) => label)).toEqual(['_id', 'address', 'extra']);
        expect(session.getKnownFields().some(({ path }) => path === 'address')).toBe(false);
        const address = { view: 'table', pageId: page.copyPageId, rowIndex: 0 } as const;
        expect(session.getGridCellCopyText({ ...address, columnIndex: 1 })).toBeUndefined();
        expect(session.getGridCellCopyText({ ...address, columnIndex: 2 })).toBe('"returned"');
    });

    it('updates hints for a page beyond the query limit without querying the database', async (): Promise<void> => {
        runFindQuery.mockResolvedValueOnce([{ old: 'previous' }]);
        await session.runFindQueryWithCache('db', 'hint-limit', { project: '{ old: 1, _id: 0 }' }, 1, 1);
        await session.runFindQueryWithCache('db', 'hint-limit', { project: '{ address: 1, _id: 0 }', limit: 1 }, 2, 1);

        expect(session.getCurrentPageAsTable([]).columns.map(({ label }) => label)).toEqual(['address']);
        expect(runFindQuery).toHaveBeenCalledTimes(1);
    });

    it('resolves full values from the same projected page, including its nested path', async () => {
        const longText = 'a'.repeat(500);
        runFindQuery.mockResolvedValueOnce([
            { nested: { 'field.with.dots': { first: longText, second: false, third: new BSONRegExp('a.b', 's') } } },
            { nested: { 'field.with.dots': [longText, Long.fromString('9007199254740993')], extra: null } },
        ]);
        await session.runFindQueryWithCache('db', 'copy', { project: '{ nested: 1, _id: 0 }' }, 1, 50);
        const root = session.getCurrentPageAsTable([]);
        const nested = session.getCurrentPageAsTable(['nested']);
        const address = { view: 'table', pageId: nested.copyPageId, rowIndex: 0, columnIndex: 0 } as const;
        expect(nested.rows[0].documentId).toBeUndefined();
        expect(session.getGridCellCopyText(address, 'canonical')).toBe(
            JSON.stringify({
                first: longText,
                second: false,
                third: { $regularExpression: { pattern: 'a.b', options: 's' } },
            }),
        );
        expect(session.getGridCellCopyText({ ...address, rowIndex: 1 }, 'canonical')).toBe(
            JSON.stringify([longText, { $numberLong: '9007199254740993' }]),
        );
        expect(session.getGridCellCopyText(address)).toBe(
            `{"first": "${longText}", "second": false, "third": BSONRegExp("a.b", "s")}`,
        );
        expect(session.getGridCellCopyText({ ...address, rowIndex: 1 })).toBe(
            `["${longText}", NumberLong("9007199254740993")]`,
        );
        expect(session.getGridCellCopyText({ ...address, columnIndex: 1 })).toBeUndefined();
        expect(session.getGridCellCopyText({ ...address, rowIndex: 1, columnIndex: 1 })).toBe('null');
        expect(session.getGridCellCopyText({ ...address, pageId: root.copyPageId })).toBeUndefined();
        expect(runFindQuery).toHaveBeenCalledTimes(1);

        runFindQuery.mockResolvedValueOnce([{ nested: { 'field.with.dots': 'replacement' } }]);
        await session.runFindQueryWithCache('db', 'copy', { project: '{ nested: 1, _id: 0 }' }, 2, 50);
        const replacement = session.getCurrentPageAsTable(['nested']);
        expect(session.getGridCellCopyText(address)).toBeUndefined();
        expect(session.getGridCellCopyText({ ...address, pageId: replacement.copyPageId })).toBe('"replacement"');
    });

    it('restores only the matching nested copy page after the database rejects a Find', async () => {
        runFindQuery.mockResolvedValueOnce([{ nested: { field: 'previous value' } }]);
        await session.runFindQueryWithCache('db', 'copy', { project: '{ nested: 1, _id: 0 }' }, 1, 50);
        const page = session.getCurrentPageAsTable(['nested']);
        const address = { view: 'table', pageId: page.copyPageId, rowIndex: 0, columnIndex: 0 } as const;
        expect(session.getGridCellCopyText(address)).toBe('"previous value"');

        runFindQuery.mockRejectedValueOnce(new Error('invalid filter'));
        await expect(
            session.runFindQueryWithCache('db', 'copy', { filter: '{ invalid: true }' }, 1, 50, 'initial'),
        ).rejects.toThrow('invalid filter');
        expect(session.getGridCellCopyText(address)).toBeUndefined();
        expect(session.restoreFailedFindPage('another-tab')).toBe(false);
        expect(session.restoreFailedFindPage(page.copyPageId)).toBe(true);
        expect(session.getGridCellCopyText(address)).toBe('"previous value"');
        expect(session.restoreFailedFindPage(page.copyPageId)).toBe(false);

        runFindQuery.mockRejectedValueOnce(new Error('page failed'));
        await expect(session.runFindQueryWithCache('db', 'copy', {}, 2, 50, 'pagination')).rejects.toThrow(
            'page failed',
        );
        expect(session.restoreFailedFindPage(page.copyPageId)).toBe(false);
        expect(session.getGridCellCopyText(address)).toBeUndefined();
    });

    it('refuses to restore a page after reconnecting or from another tab', async () => {
        runFindQuery.mockResolvedValueOnce([{ nested: { field: 'previous value' } }]);
        await session.runFindQueryWithCache('db', 'copy', {}, 1, 50);
        const page = session.getCurrentPageAsTable(['nested']);
        runFindQuery.mockRejectedValueOnce(new Error('invalid filter'));
        await expect(session.runFindQueryWithCache('db', 'copy', {}, 1, 50, 'initial')).rejects.toThrow(
            'invalid filter',
        );
        const otherId = await ClusterSession.initNewSession('table-test');
        try {
            expect(ClusterSession.getSession(otherId).restoreFailedFindPage(page.copyPageId)).toBe(false);
        } finally {
            ClusterSession.closeSession(otherId);
        }
        vi.spyOn(ClustersClient, 'getEpoch').mockReturnValue(1);
        expect(session.restoreFailedFindPage(page.copyPageId)).toBe(false);
    });

    function registerCopyMenu(): (command: string, context: object) => Promise<void> {
        const registerCommand = vi.spyOn(vscode.commands, 'registerCommand');
        registerGridClipboardCommands({ subscriptions: [] } as unknown as vscode.ExtensionContext);
        return async (command, context) => {
            const handler = registerCommand.mock.calls.find(
                ([id]) => id === `vscode-documentdb.command.collectionView.context.${command}`,
            )?.[1];
            if (!handler) {
                throw new Error(`Missing context-menu command ${command}`);
            }
            await handler({ collectionViewSessionId: sessionId, ...context });
        };
    }

    it('writes the clicked value in each native menu format and skips stale or invalid addresses', async () => {
        runFindQuery.mockResolvedValue([{ item: ['a', 'b'] }, { item: [new Int32(7), { _bsontype: 'data' }] }]);
        await session.runFindQueryWithCache('db', 'copy', { project: '{ item: 1, _id: 0 }' }, 1, 50);
        const page = session.getCurrentPageAsTable([]);
        const run = registerCopyMenu();
        const context = {
            view: 'table',
            pageId: page.copyPageId,
            rowIndex: 1,
            columnIndex: 0,
        };
        await run('copyCellValue', { ...context, rowIndex: -1 });
        await run('copyFieldName', context);
        expect(writeText).not.toHaveBeenCalled();
        await run('copyCellValue', context);
        await run('copyShellLiteral', context);
        await run('copyDisplayText', context);
        await run('copyCanonicalExtendedJson', context);
        expect(writeText.mock.calls).toEqual([
            ['[NumberInt(7), {"_bsontype": "data"}]'],
            ['[NumberInt(7), {"_bsontype": "data"}]'],
            ['array[2]'],
            ['[{"$numberInt":"7"},{"_bsontype":"data"}]'],
        ]);
        await session.runFindQueryWithCache('db', 'copy', { project: '{ item: 1, _id: 0 }' }, 2, 50);
        await run('copyCellValue', context);
        expect(writeText).toHaveBeenCalledTimes(4);
    });

    it('writes distinct strings for ObjectId, a look-alike, null and empty, but leaves missing alone', async () => {
        const hex = '507f1f77bcf86cd799439011';
        runFindQuery.mockResolvedValueOnce([
            { item: new ObjectId(hex) },
            { item: hex },
            { item: null },
            {},
            { item: '' },
        ]);
        await session.runFindQueryWithCache('db', 'copy', { project: '{ item: 1, _id: 0 }' }, 1, 50);
        const page = session.getCurrentPageAsTable([]);
        const { copyPageId: pageId } = page;
        expect(
            page.rows.map((_, rowIndex) =>
                session.getGridCellCopyText({ view: 'table', pageId, rowIndex, columnIndex: 0 }),
            ),
        ).toEqual([`ObjectId("${hex}")`, `"${hex}"`, 'null', undefined, '""']);
        for (const rowIndex of [0, 1, 2, 3, 4]) {
            await copyGridCell(sessionId, { view: 'table', pageId, rowIndex, columnIndex: 0 });
        }
        expect(writeText.mock.calls).toEqual([[`ObjectId("${hex}")`], [`"${hex}"`], ['null'], ['""']]);
    });

    it('copies native Tree names, types, and full projected values at literal paths without fetching again', async () => {
        runFindQuery.mockResolvedValueOnce([{ _id: 'root', 'a.b': [new Int32(7), 'item'], a: { b: 'nested' } }]);
        await session.runFindQueryWithCache('db', 'copy', { project: '{ a: 1 }' }, 1, 50);
        const page = session.getCurrentPageAsTree();
        expect(
            session.getGridCellCopyText({
                view: 'tree',
                pageId: page.copyPageId,
                nodeIndex: page.nodes.findIndex((node) => node.key === '[0]'),
                column: 'value',
            }),
        ).toBe('{"_id": "root", "a.b": [NumberInt(7), "item"], "a": {"b": "nested"}}');
        expect(
            session.getGridCellCopyText({
                view: 'tree',
                pageId: page.copyPageId,
                nodeIndex: page.nodes.findIndex((node) => node.key === '[0,"a.b"]'),
                column: 'value',
            }),
        ).toBe('[NumberInt(7), "item"]');
        const run = registerCopyMenu();
        const address = (key: string, column: TreeColumnKey): object => ({
            view: 'tree',
            pageId: page.copyPageId,
            nodeIndex: page.nodes.findIndex((node) => node.key === key),
            column,
        });
        await run('copyColumnName', { collectionViewColumnHeader: true, collectionViewColumnLabel: 'Value' });
        await run('copyFieldName', address('[0]', 'field'));
        await run('copyFieldName', address('[0,"a.b",0]', 'field'));
        await run('copyTypeName', address('[0,"a.b",0]', 'type'));
        await run('copyTypeName', address('[0]', 'type'));
        await run('copyCellValue', address('[0,"a.b"]', 'value'));
        await run('copyDisplayText', address('[0,"a.b"]', 'value'));
        await run('copyCellValue', address('[0,"a","b"]', 'value'));
        await run('copyCellValue', address('[0]', 'value'));
        expect(writeText.mock.calls).toEqual([
            ['Value'],
            ['"root"'],
            ['a.b[0]'],
            ['Int32'],
            ['Document'],
            ['[NumberInt(7), "item"]'],
            ['[ 2 elements ]'],
            ['"nested"'],
            ['{"_id": "root", "a.b": [NumberInt(7), "item"], "a": {"b": "nested"}}'],
        ]);
        session.getCurrentPageAsTable([]);
        await run('copyCellValue', address('[0]', 'value'));
        expect(writeText).toHaveBeenCalledTimes(9);
        expect(runFindQuery).toHaveBeenCalledOnce();
    });

    it('copies a literal that round-trips through the Collection View filter parser', async () => {
        const item = {
            ['__proto__']: { escaped: 'a"\\\n\u2028' },
            array: ['BSONRegExp("not a call")', new BSONRegExp('a.b', 'sx'), new BSONSymbol('symbol')],
        };
        runFindQuery.mockResolvedValueOnce([{ item }]);
        await session.runFindQueryWithCache('db', 'copy', { project: '{ item: 1, _id: 0 }' }, 1, 50);
        const { copyPageId: pageId } = session.getCurrentPageAsTable([]);
        await copyGridCell(sessionId, { view: 'table', pageId, rowIndex: 0, columnIndex: 0 });
        const literal = writeText.mock.lastCall?.[0];
        expect(literal).toBe(
            '{["__proto__"]: {"escaped": "a\\"\\\\\\n\\u2028"}, "array": ["BSONRegExp(\\"not a call\\")", BSONRegExp("a.b", "sx"), BSONSymbol("symbol")]}',
        );
        const parsed = toFilterQueryObj(`{ item: ${literal} }`);
        expect(EJSON.stringify(parsed, { relaxed: false })).toBe(EJSON.stringify({ item }, { relaxed: false }));
    });

    it('keeps surviving cell addresses stable after deleting an earlier row', async () => {
        runFindQuery.mockResolvedValue([
            { _id: 'first', name: 'first' },
            { _id: 'second', name: 'second' },
        ]);
        await session.runFindQueryWithCache('db', 'delete', {}, 1, 50);
        const page = session.getCurrentPageAsTable([]);
        const address = { view: 'table', pageId: page.copyPageId, columnIndex: 1 } as const;
        expect(page.rows.map((row) => row.copyRowIndex)).toEqual([0, 1]);
        await session.deleteDocuments('db', 'delete', ['"first"']);
        expect(session.getGridCellCopyText({ ...address, rowIndex: 0 })).toBeUndefined();
        expect(session.getGridCellCopyText({ ...address, rowIndex: 1 })).toBe('"second"');
    });

    it('reconciles an exact unsafe-integer Double ID with its promoted cached row after delete', async () => {
        const promotedDocument = BSON.deserialize(
            BSON.serialize({ _id: new Double(1000000000000000128), name: 'first' }),
        );
        runFindQuery.mockResolvedValue([promotedDocument, { _id: 'second', name: 'second' }]);
        await session.runFindQueryWithCache('db', 'delete', {}, 1, 50);
        const page = session.getCurrentPageAsTable([]);
        const address = { view: 'table', pageId: page.copyPageId, columnIndex: 1 } as const;
        const canonical = '{"$numberDouble":"1000000000000000128.0"}';
        expect(page.rows[0].documentId).toBe(canonical);
        expect(page.rows.map((row) => row.copyRowIndex)).toEqual([0, 1]);

        await expect(session.deleteDocuments('db', 'delete', [canonical])).resolves.toBe(true);

        expect(session.getGridCellCopyText({ ...address, rowIndex: 0 })).toBeUndefined();
        expect(session.getGridCellCopyText({ ...address, rowIndex: 1 })).toBe('"second"');
        expect(session.getCurrentPageAsTable([]).rows.map((row) => row.documentId)).toEqual(['"second"']);
    });

    it('keeps a newer page copyable when an older query finishes late', async () => {
        let resolveOlder!: (documents: Document[]) => void;
        const older = new Promise<Document[]>((resolve) => {
            resolveOlder = resolve;
        });
        runFindQuery.mockReturnValueOnce(older).mockResolvedValueOnce([{ item: 'current' }]);
        const oldRun = session.runFindQueryWithCache('db', 'copy', {}, 1, 50);
        await session.runFindQueryWithCache('db', 'copy', { project: '{ item: 1, _id: 0 }' }, 1, 50);
        const page = session.getCurrentPageAsTable([]);
        resolveOlder([{ _id: 1, item: 'old' }]);
        await oldRun;
        expect(
            session.getGridCellCopyText({ view: 'table', pageId: page.copyPageId, rowIndex: 0, columnIndex: 0 }),
        ).toBe('"current"');
    });
});

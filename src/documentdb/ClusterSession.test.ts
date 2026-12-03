/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { BSONRegExp, Long } from 'bson';
import { type Document } from 'mongodb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import { fieldColumnKey, getCell, ROOT_ID_COLUMN_KEY } from '../utils/documentGrid/types';
import { registerTableCellClipboardCommand } from '../webviews/documentdb/collectionView/tableCellClipboard';
import { ClusterSession } from './ClusterSession';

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
        expect(session.getTableCellCopyText({ pageId: page.copyPageId, rowIndex: 0, columnIndex: 1 })).toBeUndefined();
        expect(session.getTableCellCopyText({ pageId: page.copyPageId, rowIndex: 0, columnIndex: 2 })).toBe('returned');
    });

    it('updates hints for a page beyond the query limit without querying the database', async (): Promise<void> => {
        runFindQuery.mockResolvedValueOnce([{ old: 'previous' }]);
        await session.runFindQueryWithCache('db', 'hint-limit', { project: '{ old: 1, _id: 0 }' }, 1, 1);
        await session.runFindQueryWithCache(
            'db',
            'hint-limit',
            { project: '{ address: 1, _id: 0 }', limit: 1 },
            2,
            1,
        );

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
        const address = { pageId: nested.copyPageId, rowIndex: 0, columnIndex: 0 };
        expect(nested.rows[0].documentId).toBeUndefined();
        expect(session.getTableCellCopyText(address)).toBe(
            JSON.stringify({
                first: longText,
                second: false,
                third: { $regularExpression: { pattern: 'a.b', options: 's' } },
            }),
        );
        expect(session.getTableCellCopyText({ ...address, rowIndex: 1 })).toBe(
            JSON.stringify([longText, { $numberLong: '9007199254740993' }]),
        );
        expect(session.getTableCellCopyText({ ...address, columnIndex: 1 })).toBeUndefined();
        expect(session.getTableCellCopyText({ ...address, rowIndex: 1, columnIndex: 1 })).toBe('null');
        expect(session.getTableCellCopyText({ ...address, pageId: root.copyPageId })).toBeUndefined();
        expect(runFindQuery).toHaveBeenCalledTimes(1);

        runFindQuery.mockResolvedValueOnce([{ nested: { 'field.with.dots': 'replacement' } }]);
        await session.runFindQueryWithCache('db', 'copy', { project: '{ nested: 1, _id: 0 }' }, 2, 50);
        const replacement = session.getCurrentPageAsTable(['nested']);
        expect(session.getTableCellCopyText(address)).toBeUndefined();
        expect(session.getTableCellCopyText({ ...address, pageId: replacement.copyPageId })).toBe('replacement');
    });

    it('writes only the clicked cell through the native command and rejects a stale or invalid context', async () => {
        runFindQuery.mockResolvedValue([{ item: ['a', 'b'] }]);
        await session.runFindQueryWithCache('db', 'copy', { project: '{ item: 1, _id: 0 }' }, 1, 50);
        const page = session.getCurrentPageAsTable([]);
        const registerCommand = vi.spyOn(vscode.commands, 'registerCommand');
        registerTableCellClipboardCommand({ subscriptions: [] } as unknown as vscode.ExtensionContext);
        const [command, run] = registerCommand.mock.calls[0];
        expect(command).toBe('vscode-documentdb.command.collectionView.context.copyCellValue');
        const context = {
            preventDefaultContextMenuItems: true,
            collectionViewTableCell: true,
            collectionViewSessionId: sessionId,
            pageId: page.copyPageId,
            rowIndex: 0,
            columnIndex: 0,
        };
        await run({ ...context, rowIndex: -1 });
        await run({ ...context, collectionViewTableCell: false });
        expect(writeText).not.toHaveBeenCalled();
        await run(context);
        expect(writeText).toHaveBeenCalledExactlyOnceWith('["a","b"]');
        await session.runFindQueryWithCache('db', 'copy', { project: '{ item: 1, _id: 0 }' }, 2, 50);
        await run(context);
        expect(writeText).toHaveBeenCalledTimes(1);
    });

    it('keeps surviving cell addresses stable after deleting an earlier row', async () => {
        runFindQuery.mockResolvedValue([{ _id: 'first', name: 'first' }, { _id: 'second', name: 'second' }]);
        await session.runFindQueryWithCache('db', 'delete', {}, 1, 50);
        const page = session.getCurrentPageAsTable([]);
        const address = { pageId: page.copyPageId, columnIndex: 1 };
        expect(page.rows.map((row) => row.copyRowIndex)).toEqual([0, 1]);
        await session.deleteDocuments('db', 'delete', ['"first"']);
        expect(session.getTableCellCopyText({ ...address, rowIndex: 0 })).toBeUndefined();
        expect(session.getTableCellCopyText({ ...address, rowIndex: 1 })).toBe('second');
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
        expect(session.getTableCellCopyText({ pageId: page.copyPageId, rowIndex: 0, columnIndex: 0 })).toBe('current');
    });
});

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fieldColumnKey, getCell } from '../utils/documentGrid/types';
import { ClusterSession } from './ClusterSession';

const runFindQuery = vi.hoisted(() => vi.fn());
vi.mock('./ClustersClient', () => ({
    ClustersClient: { getClient: () => Promise.resolve({ runFindQuery }) },
}));
vi.mock('../extensionVariables', () => ({ ext: { outputChannel: { trace: vi.fn() } } }));

describe('ClusterSession Table pages', () => {
    let sessionId: string;
    let session: ClusterSession;

    beforeEach(async () => {
        runFindQuery.mockReset();
        sessionId = await ClusterSession.initNewSession('table-test');
        session = ClusterSession.getSession(sessionId);
    });

    afterEach(() => ClusterSession.closeSession(sessionId));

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
        expect(headers()).toEqual([]);

        await session.runFindQueryWithCache('db', 'projection', { project: '{ }' }, 1, 50);
        expect(headers()).toEqual(expect.arrayContaining(['_id', 'title', 'rating', 'secret']));
    });
});

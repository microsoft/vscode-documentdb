/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import {
    ClustersClient,
    type CollectionItemModel,
    type DatabaseItemModel,
    type IndexItemModel,
} from '../../documentdb/ClustersClient';
import { type Experience } from '../../DocumentDBExperiences';
import { type BaseClusterModel, type TreeCluster } from '../models/BaseClusterModel';
import { compareIndexNames, IndexesItem } from './IndexesItem';

vi.mock('@microsoft/vscode-azext-utils', () => ({
    createContextValue: vi.fn((values: string[]) => values.join(';')),
}));

const notifyChildrenChangedMock = vi.fn();
vi.mock('../../extensionVariables', () => ({
    ext: {
        state: {
            notifyChildrenChanged: (...args: unknown[]) => notifyChildrenChangedMock(...args),
        },
    },
}));

vi.mock('../../utils/accumulatingTelemetry', () => ({
    meterSilentCatch: vi.fn(),
}));

vi.mock('../../documentdb/ClustersClient', () => ({
    ClustersClient: {
        getClient: vi.fn(),
        reportFailure: vi.fn(),
    },
    getIndexExclusionReason: vi.fn(() => undefined),
}));

describe('compareIndexNames', () => {
    it('places _id_ before any other index', () => {
        const names = ['age_1', '_id_', 'name_1'];
        const sorted = [...names].sort(compareIndexNames);
        expect(sorted[0]).toBe('_id_');
    });

    it('keeps _id_ first when it is already first', () => {
        const names = ['_id_', 'age_1', 'name_1'];
        const sorted = [...names].sort(compareIndexNames);
        expect(sorted[0]).toBe('_id_');
    });

    it('places _id_ first when it is last in the list', () => {
        const names = ['age_1', 'name_1', '_id_'];
        const sorted = [...names].sort(compareIndexNames);
        expect(sorted[0]).toBe('_id_');
    });

    it('sorts remaining indexes alphabetically after _id_', () => {
        const names = ['status_1', '_id_', 'age_1', 'name_1'];
        const sorted = [...names].sort(compareIndexNames);
        expect(sorted).toEqual(['_id_', 'age_1', 'name_1', 'status_1']);
    });

    it('places _id_ first even when other indexes start with uppercase letters', () => {
        // Without the fix, 'A' (ASCII 65) sorts before '_' (ASCII 95) in naive
        // locale-aware comparisons, so uppercase-named indexes could appear before _id_.
        const names = ['Zebra_1', '_id_', 'Alpha_1'];
        const sorted = [...names].sort(compareIndexNames);
        expect(sorted[0]).toBe('_id_');
        expect(sorted[1]).toBe('Alpha_1');
        expect(sorted[2]).toBe('Zebra_1');
    });

    it('applies numeric sort to the non-_id_ indexes', () => {
        const names = ['field_10', '_id_', 'field_2', 'field_1'];
        const sorted = [...names].sort(compareIndexNames);
        expect(sorted).toEqual(['_id_', 'field_1', 'field_2', 'field_10']);
    });

    it('handles a single-element list containing only _id_', () => {
        expect(['_id_'].sort(compareIndexNames)).toEqual(['_id_']);
    });

    it('sorts a list without _id_ alphabetically', () => {
        const names = ['z_index', 'a_index', 'm_index'];
        const sorted = [...names].sort(compareIndexNames);
        expect(sorted).toEqual(['a_index', 'm_index', 'z_index']);
    });

    it('returns 0 when both arguments are equal', () => {
        expect(compareIndexNames('_id_', '_id_')).toBe(0);
        expect(compareIndexNames('age_1', 'age_1')).toBe(0);
    });
});

describe('IndexesItem - async index loading', () => {
    const cluster = {
        treeId: 'folder/cluster1',
        clusterId: 'cluster1',
        dbExperience: { api: 'MongoDB' } as unknown as Experience,
    } as TreeCluster<BaseClusterModel>;
    const databaseInfo: DatabaseItemModel = { name: 'db1' };
    const collectionInfo: CollectionItemModel = { name: 'coll1' };

    const sampleIndexes: IndexItemModel[] = [
        { name: '_id_', key: { _id: 1 } } as unknown as IndexItemModel,
        { name: 'age_1', key: { age: 1 } } as unknown as IndexItemModel,
        { name: 'name_1', key: { name: 1 } } as unknown as IndexItemModel,
    ];

    let listIndexesMock: Mock;
    let listSearchIndexesMock: Mock;

    beforeEach(() => {
        vi.clearAllMocks();
        notifyChildrenChangedMock.mockReset();

        listIndexesMock = vi.fn().mockResolvedValue([...sampleIndexes]);
        listSearchIndexesMock = vi.fn().mockRejectedValue(new Error('not supported'));

        (ClustersClient.getClient as Mock).mockResolvedValue({
            binding: { clusterId: cluster.clusterId, fingerprint: 'identity', generation: 1 },
            listIndexes: listIndexesMock,
            listSearchIndexesForAtlas: listSearchIndexesMock,
        });
    });

    it('reports only foreground index failures and preserves the original error', async (): Promise<void> => {
        const error = new Error('List indexes failed');
        listIndexesMock.mockRejectedValue(error);
        const item = new IndexesItem(cluster, databaseInfo, collectionInfo);
        item.loadIndexCount();
        await flushAsync();
        expect(ClustersClient.reportFailure).not.toHaveBeenCalled();

        await expect(item.getChildren()).rejects.toBe(error);
        expect(ClustersClient.reportFailure).toHaveBeenCalledExactlyOnceWith(
            { clusterId: cluster.clusterId, fingerprint: 'identity', generation: 1 },
            error,
        );
        expect(listIndexesMock).toHaveBeenCalledTimes(2);
    });

    function flushAsync(): Promise<void> {
        return new Promise((resolve) => setImmediate(resolve));
    }

    it('uses the visible Indexes label without a plain-string tooltip', () => {
        const treeItem = new IndexesItem(cluster, databaseInfo, collectionInfo).getTreeItem();

        expect(treeItem.label).toBe('Indexes');
        expect(treeItem.tooltip).toBeUndefined();
    });

    it('loadIndexCount fetches indexes once and exposes the count via description', async () => {
        const item = new IndexesItem(cluster, databaseInfo, collectionInfo);

        item.loadIndexCount();
        await flushAsync();

        expect(ClustersClient.getClient).toHaveBeenCalledWith(cluster.clusterId, undefined, undefined, 'treeChildren', {
            background: true,
        });
        expect(listIndexesMock).toHaveBeenCalledTimes(1);
        expect(notifyChildrenChangedMock).toHaveBeenCalledWith(item.id);
        expect(item.getTreeItem().description).toContain('3');
    });

    it('loadIndexCount is idempotent: a second call does not refetch', async () => {
        const item = new IndexesItem(cluster, databaseInfo, collectionInfo);

        item.loadIndexCount();
        await flushAsync();
        item.loadIndexCount();
        await flushAsync();

        expect(listIndexesMock).toHaveBeenCalledTimes(1);
    });

    it('getChildren fetches indexes independently and updates the count', async () => {
        const item = new IndexesItem(cluster, databaseInfo, collectionInfo);

        const children = await item.getChildren();

        expect(ClustersClient.getClient).toHaveBeenCalledWith(cluster.clusterId, undefined, undefined, 'treeChildren');
        expect(listIndexesMock).toHaveBeenCalledTimes(1);
        expect(children).toHaveLength(3);
        expect(item.getTreeItem().description).toContain('3');
    });

    it('shows a zero count when the collection has no indexes', async () => {
        listIndexesMock.mockResolvedValue([]);

        const item = new IndexesItem(cluster, databaseInfo, collectionInfo);

        item.loadIndexCount();
        await flushAsync();

        expect(item.getTreeItem().description as string).toContain('0');
    });
});

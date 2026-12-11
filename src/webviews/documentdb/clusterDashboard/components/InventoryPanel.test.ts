/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it, vi } from 'vitest';

import { SSRProvider } from '@fluentui/react-components';
import { type MongoClient } from 'mongodb';
import { createElement } from 'react';
// eslint-disable-next-line import/no-internal-modules -- React DOM exposes server rendering through this public subpath.
import { renderToStaticMarkup } from 'react-dom/server';

import { getDatabaseCollections, type ClusterStorageStats } from '../../../../documentdb/utils/getClusterHealth';
import { type ClusterDashboardWebviewConfigurationType } from '../clusterDashboardController';
import {
    createInventoryViewState,
    handleMouseBackNavigation,
    InventoryPanel,
    navigateBackFromCollections,
    type InventoryPanelProps,
    type InventoryViewState,
} from './InventoryPanel';
import { NamespaceTableSkeleton } from './NamespaceTableSkeleton';

vi.mock('@vscode/l10n', () => ({
    t: (message: string, ...args: unknown[]): string => {
        const substitutions = args[0];
        if (typeof substitutions === 'object' && substitutions !== null) {
            return Object.entries(substitutions).reduce(
                (result, [key, value]) => result.replace(`{${key}}`, String(value)),
                message,
            );
        }
        return args.reduce<string>((result, value, index) => result.replace(`{${index}}`, String(value)), message);
    },
}));

vi.mock('@microsoft/vscode-ext-webview/react', () => ({
    useConfiguration: (): Pick<ClusterDashboardWebviewConfigurationType, 'clusterId'> => ({ clusterId: 'cluster-id' }),
}));

vi.mock('../../collectionView/queryInsightsTab/components/metricsRow', () => ({
    formatCount: (value: number): string => String(value),
}));

vi.mock('../../../_integration/useTrpcClient', () => ({
    useTrpcClient: () => ({
        clusterDashboard: { openCollectionView: { mutate: vi.fn() } },
        common: { displayErrorMessage: { mutate: vi.fn() } },
    }),
}));

const EMPTY_STORAGE: ClusterStorageStats = {
    databases: [],
    totalSizeBytes: 0,
    omittedDatabaseCount: 0,
    errors: [],
};

function renderInventory(overrides: Partial<InventoryPanelProps> = {}): string {
    const props: InventoryPanelProps = {
        storageStats: EMPTY_STORAGE,
        storageError: null,
        isLoading: false,
        collections: {
            result: null,
            isLoading: false,
            isInterrupted: false,
            isTableLoading: false,
            error: null,
            reload: vi.fn(),
        },
        viewState: createInventoryViewState(),
        onViewStateChange: vi.fn(),
        onCreateNamespace: vi.fn(),
        onRetryStorage: vi.fn(),
        isCreatingNamespace: false,
        busyNamespaces: [],
        ...overrides,
    };

    return renderToStaticMarkup(createElement(SSRProvider, null, createElement(InventoryPanel, props)));
}

function databaseViewState(databaseName: string): InventoryViewState {
    return { ...createInventoryViewState(), currentDatabase: databaseName };
}

describe('NamespaceTableSkeleton row limits', () => {
    it.each<[number | undefined, number]>([
        [10_000, 100],
        [5, 5],
        [undefined, 6],
        [Number.NaN, 6],
        [Number.POSITIVE_INFINITY, 6],
        [-1, 0],
    ])('bounds %s requested rows to %s', (rowCount, expectedRows) => {
        const markup = renderToStaticMarkup(
            createElement(SSRProvider, null, createElement(NamespaceTableSkeleton, { rowCount })),
        );

        expect(markup.match(/class="fui-SkeletonItem\b/g)).toHaveLength(1 + expectedRows * 6);
    });
});

describe('InventoryPanel mouse navigation', () => {
    function mouseEvent(
        type: string,
        button: number,
    ): Pick<MouseEvent, 'button' | 'type' | 'preventDefault' | 'stopPropagation'> {
        return {
            type,
            button,
            preventDefault: vi.fn(),
            stopPropagation: vi.fn(),
        };
    }

    it('handles mouse button 3 as Back on mousedown', () => {
        const event = mouseEvent('mousedown', 3);
        const goBack = vi.fn();

        handleMouseBackNavigation(event, goBack);

        expect(event.preventDefault).toHaveBeenCalledTimes(1);
        expect(event.stopPropagation).toHaveBeenCalledTimes(1);
        expect(goBack).toHaveBeenCalledWith('mouseBackButton');
    });

    it('suppresses the matching mouseup without navigating twice', () => {
        const event = mouseEvent('mouseup', 3);
        const goBack = vi.fn();

        handleMouseBackNavigation(event, goBack);

        expect(event.preventDefault).toHaveBeenCalledTimes(1);
        expect(event.stopPropagation).toHaveBeenCalledTimes(1);
        expect(goBack).not.toHaveBeenCalled();
    });

    it('ignores other mouse buttons', () => {
        const event = mouseEvent('mousedown', 0);
        const goBack = vi.fn();

        handleMouseBackNavigation(event, goBack);

        expect(event.preventDefault).not.toHaveBeenCalled();
        expect(event.stopPropagation).not.toHaveBeenCalled();
        expect(goBack).not.toHaveBeenCalled();
    });

    it('records the mouse Back source in inventory navigation telemetry', () => {
        const report = vi.fn();
        const onViewStateChange = vi.fn();

        navigateBackFromCollections('mouseBackButton', report, onViewStateChange);

        expect(report).toHaveBeenCalledWith('inventoryNavigation', {
            direction: 'up',
            control: 'mouseBackButton',
            level: 'collections',
        });
        expect(onViewStateChange).toHaveBeenCalledTimes(1);
    });

    it('returns from the breadcrumb using the shared state reset and existing telemetry', () => {
        const report = vi.fn();
        let state = { ...databaseViewState('orders'), filterText: 'recent' };
        const onViewStateChange: InventoryPanelProps['onViewStateChange'] = (update) => {
            state = update(state);
        };

        navigateBackFromCollections('breadcrumb', report, onViewStateChange);

        expect(report).toHaveBeenCalledWith('inventoryNavigation', {
            direction: 'up',
            control: 'breadcrumb',
            level: 'collections',
        });
        expect(state).toEqual({ ...databaseViewState('orders'), filterText: '', currentDatabase: null });
    });
});

describe('InventoryPanel empty states', () => {
    it('offers database creation after a successful empty cluster read', () => {
        const markup = renderInventory();

        expect(markup).toContain('aria-label="Inventory level"');
        expect(markup).toContain('aria-label="Inventory controls"');
        expect(markup).toContain('No databases in this cluster');
        expect(markup).toContain('Create one to start storing documents.');
        expect(markup).toContain('New Database');
        expect(markup).not.toContain('Retry');
    });

    it('offers only retry and the reason after a failed cluster read', () => {
        const markup = renderInventory({ storageStats: null, storageError: 'permission denied' });

        expect(markup).toContain('fui-MessageBar');
        expect(markup).toContain('fui-MessageBarTitle');
        expect(markup).toContain('Could not read databases');
        expect(markup).toContain('The databases in this cluster could not be listed: permission denied');
        expect(markup).toContain('Retry');
        expect(markup).not.toContain('New Database');
    });

    it('reports an empty database inventory failure only in the retry panel', () => {
        const reason = 'listDatabases: connection closed';
        const markup = renderInventory({
            storageStats: { ...EMPTY_STORAGE, databases: null, totalSizeBytes: null, errors: [reason] },
        });

        expect(markup).toContain('Could not read databases');
        expect(markup).toContain('Retry');
        expect(markup.split(reason)).toHaveLength(2);
        expect(markup).not.toContain('Some database statistics could not be read');
        expect(markup).not.toContain('New Database');
    });

    it('preserves the statistics warning when database rows are available', () => {
        const markup = renderInventory({
            storageStats: {
                ...EMPTY_STORAGE,
                errors: ['dbStats: permission denied'],
                databases: [
                    {
                        name: 'catalog',
                        sizeOnDiskBytes: 1,
                        dataSizeBytes: null,
                        indexSizeBytes: null,
                        collections: null,
                        objects: null,
                        indexes: null,
                    },
                ],
            },
        });

        expect(markup).toContain('Some database statistics could not be read: dbStats: permission denied');
        expect(markup).toContain('Showing 1 of 1 databases');
        expect(markup).not.toContain('Could not read databases');
    });

    it('names the database and offers collection creation after a successful empty read', () => {
        const markup = renderInventory({
            viewState: databaseViewState('catalog'),
            collections: {
                result: { databaseName: 'catalog', collections: [], omittedCollectionCount: 0, errors: [] },
                isLoading: false,
                isInterrupted: false,
                isTableLoading: false,
                error: null,
                reload: vi.fn(),
            },
        });

        expect(markup).toContain('No collections in &quot;catalog&quot;');
        expect(markup).toContain('New Collection');
        expect(markup).not.toContain('Retry');
    });

    it('offers only retry and the reason after a failed collection read', () => {
        const markup = renderInventory({
            viewState: databaseViewState('catalog'),
            collections: {
                result: null,
                isLoading: false,
                isInterrupted: false,
                isTableLoading: false,
                error: 'request timed out',
                reload: vi.fn(),
            },
        });

        expect(markup).toContain('Could not read collections');
        expect(markup).toContain('The collections of &quot;catalog&quot; could not be listed: request timed out');
        expect(markup).toContain('Retry');
        expect(markup).not.toContain('New Collection');
    });

    it('does not present an interrupted collection read as a loaded empty database', () => {
        const markup = renderInventory({
            viewState: databaseViewState('catalog'),
            collections: {
                result: null,
                isLoading: false,
                isInterrupted: true,
                isTableLoading: false,
                error: null,
                reload: vi.fn(),
            },
        });

        expect(markup).toContain('Could not read collections');
        expect(markup).toContain('Connection lost');
        expect(markup).not.toContain('No collections in');
        expect(markup).not.toContain('New Collection');
    });

    it('does not offer creation while a zero-row inventory is still loading', () => {
        const markup = renderInventory({ storageStats: null, isLoading: true });

        expect(markup).toContain('Loading inventory');
        expect(markup).not.toContain('New Database');
    });

    it.each([false, true])(
        'offers retry for a collector failure when storage also failed: %s',
        async (storageFailed) => {
            const client = {
                db: () => ({
                    listCollections: () => ({
                        toArray: async () => {
                            throw new Error('not authorized');
                        },
                    }),
                }),
            } as unknown as MongoClient;
            const result = await getDatabaseCollections(client, 'catalog');
            const markup = renderInventory({
                storageStats: storageFailed ? null : EMPTY_STORAGE,
                storageError: storageFailed ? 'storage unavailable' : null,
                viewState: databaseViewState('catalog'),
                collections: {
                    result,
                    isLoading: false,
                    isInterrupted: false,
                    isTableLoading: false,
                    error: null,
                    reload: vi.fn(),
                },
            });

            expect(markup).toContain('Could not read collections');
            expect(markup).toContain('Retry');
            expect(markup.split('listCollections: not authorized')).toHaveLength(2);
            expect(markup).not.toContain('No collections in');
            expect(markup).not.toContain('New Collection');
            expect(markup).not.toContain('Some collection statistics could not be read');
        },
    );

    it('preserves collection rows and the statistics warning after a partial stats failure', async () => {
        const client = {
            db: () => ({
                listCollections: () => ({ toArray: async () => [{ name: 'orders', type: 'collection' }] }),
                command: async () => {
                    throw new Error('not authorized');
                },
            }),
        } as unknown as MongoClient;
        const result = await getDatabaseCollections(client, 'catalog');
        const markup = renderInventory({
            viewState: databaseViewState('catalog'),
            collections: {
                result,
                isLoading: false,
                isInterrupted: false,
                isTableLoading: false,
                error: null,
                reload: vi.fn(),
            },
        });

        expect(markup).toContain('orders');
        expect(markup).toContain('Showing 1 of 1 collections');
        expect(markup).toContain('Some collection statistics could not be read');
        expect(markup.match(/>N\/A</g)).toHaveLength(5);
        expect(markup).not.toContain('Could not read collections');
        expect(markup).not.toContain('No collections in');
    });

    it('keeps the table when a filter matches no rows', () => {
        const markup = renderInventory({
            storageStats: {
                ...EMPTY_STORAGE,
                databases: [
                    {
                        name: 'catalog',
                        sizeOnDiskBytes: 1,
                        dataSizeBytes: 1,
                        indexSizeBytes: 0,
                        collections: 1,
                        objects: 1,
                        indexes: 1,
                    },
                ],
            },
            viewState: { ...createInventoryViewState(), filterText: 'missing' },
        });

        expect(markup).toContain('Showing 0 of 1 databases');
        expect(markup).not.toContain('No databases in this cluster');
    });
});

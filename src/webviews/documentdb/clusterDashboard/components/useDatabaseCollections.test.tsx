/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import { act, useCallback, useEffect, type JSX } from 'react';
import { createRoot, type Root } from 'react-dom/client'; // eslint-disable-line import/no-internal-modules
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { type DatabaseCollectionsResult } from '../../../../documentdb/utils/getClusterHealth';
import { type ConnectionUnavailableDetails } from '../../../_integration/connectionUnavailable';
import { useBoundViewRecovery } from '../../useBoundViewRecovery';
import { useDatabaseCollections, type DatabaseCollectionsState } from './useDatabaseCollections';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Deferred<T> {
    readonly promise: Promise<T>;
    resolve(value: T): void;
    reject(reason: unknown): void;
}

interface CollectionsQueryInput {
    databaseName: string;
    loadReason?: 'background' | 'manual';
}

function deferred<T>(): Deferred<T> {
    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((complete, fail) => {
        resolve = complete;
        reject = fail;
    });
    return { promise, resolve, reject };
}

const mocks = vi.hoisted(() => {
    const getDatabaseCollections =
        vi.fn<(input: CollectionsQueryInput) => Promise<DatabaseCollectionsResult>>();
    const close = vi.fn<() => Promise<unknown>>();
    const explainOperationFailure = vi.fn<(input: { message: string }) => Promise<string | null>>();
    const reportEvent = vi.fn<(input: { eventName: string }) => Promise<unknown>>();
    const displayErrorMessage =
        vi.fn<(input: { message: string; modal: false; cause: string }) => Promise<unknown>>();
    const onShowUnavailable = vi.fn<() => void>();
    const trpcClient = {
        clusterDashboard: {
            getDatabaseCollections: { query: getDatabaseCollections },
            closeView: { mutate: close },
        },
        common: {
            explainOperationFailure: { query: explainOperationFailure },
            reportEvent: { mutate: reportEvent },
            displayErrorMessage: { mutate: displayErrorMessage },
        },
    };
    return {
        getDatabaseCollections,
        close,
        explainOperationFailure,
        reportEvent,
        displayErrorMessage,
        onShowUnavailable,
        trpcClient,
    };
});

vi.mock('../../../_integration/useTrpcClient', () => ({
    useTrpcClient: () => mocks.trpcClient,
}));

const recoverable: ConnectionUnavailableDetails = {
    reason: 'signInRequired',
    title: 'Sign-in required',
    detail: 'Sign in from the connection tree.',
};
const terminal: ConnectionUnavailableDetails = {
    reason: 'userDisconnected',
    title: 'Disconnected',
    detail: 'This tab is disconnected and read-only. You can copy its contents. Open a new tab to run commands.',
};

interface TestState {
    readonly collections: DatabaseCollectionsState;
    readonly recovery: ReturnType<typeof useBoundViewRecovery>;
}

let state: TestState;
let host: HTMLDivElement;
let root: Root;

function TestView({ databaseName }: { databaseName: string | null }): JSX.Element | null {
    const recovery = useBoundViewRecovery({
        close: { mutate: mocks.close },
        common: {
            explainOperationFailure: { query: mocks.explainOperationFailure },
            reportEvent: { mutate: mocks.reportEvent },
            displayErrorMessage: { mutate: mocks.displayErrorMessage },
        },
        onShowUnavailable: mocks.onShowUnavailable,
    });
    const startOperation = useCallback(
        (revealUnavailable = false): number | undefined => {
            if (recovery.unavailableRef.current !== undefined) {
                if (revealUnavailable) {
                    mocks.onShowUnavailable();
                }
                return undefined;
            }
            return recovery.revisionRef.current;
        },
        [recovery.revisionRef, recovery.unavailableRef],
    );
    const isSubmissionBlocked = useCallback((): boolean => recovery.unavailableRef.current !== undefined, [
        recovery.unavailableRef,
    ]);
    const collections = useDatabaseCollections(
        databaseName,
        isSubmissionBlocked,
        startOperation,
        recovery.isOperationCurrent,
        recovery.showUnavailable,
    );

    useEffect(() => {
        state = { collections, recovery };
    }, [collections, recovery]);
    return null;
}

function result(databaseName: string, collectionName: string): DatabaseCollectionsResult {
    return {
        databaseName,
        collections: [
            {
                name: collectionName,
                type: 'collection',
                documents: 1,
                dataSizeBytes: 1,
                storageSizeBytes: 1,
                indexSizeBytes: 1,
                indexes: 1,
            },
        ],
        omittedCollectionCount: 0,
        errors: [],
    };
}

async function render(databaseName: string | null): Promise<void> {
    await act(async () => root.render(<TestView databaseName={databaseName} />));
}

beforeEach((): void => {
    vi.resetAllMocks();
    mocks.close.mockResolvedValue(undefined);
    mocks.explainOperationFailure.mockResolvedValue(null);
    mocks.reportEvent.mockResolvedValue(undefined);
    mocks.displayErrorMessage.mockResolvedValue(undefined);
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
});

afterEach(async (): Promise<void> => {
    await act(async () => root.unmount());
    host.remove();
});

it.each(['resolve', 'reject'] as const)(
    'settles a late %s as interrupted, keeps rows and permits one manual reload',
    async (outcome): Promise<void> => {
        const initial = deferred<DatabaseCollectionsResult>();
        const stale = deferred<DatabaseCollectionsResult>();
        const refreshed = deferred<DatabaseCollectionsResult>();
        mocks.getDatabaseCollections
            .mockReturnValueOnce(initial.promise)
            .mockReturnValueOnce(stale.promise)
            .mockReturnValueOnce(refreshed.promise);
        await render('catalog');
        await act(async () => initial.resolve(result('catalog', 'old')));

        const oldRows = state.collections.result;
        await act(async () => state.collections.reload('manual'));
        expect(mocks.getDatabaseCollections).toHaveBeenCalledTimes(2);

        await act(async () => state.recovery.showUnavailable(recoverable));
        await act(async () => {
            if (outcome === 'resolve') {
                stale.resolve(result('catalog', 'stale'));
            } else {
                stale.reject(new Error('stale request failed'));
            }
        });

        expect(state.collections.result).toBe(oldRows);
        expect(state.collections.isLoading).toBe(false);
        expect(state.collections.isInterrupted).toBe(true);
        expect(state.collections.isTableLoading).toBe(false);
        expect(state.collections.error).toBeNull();

        await act(async () => state.collections.reload('background'));
        expect(mocks.getDatabaseCollections).toHaveBeenCalledTimes(2);

        await act(async () => state.collections.reload('manual'));
        expect(mocks.getDatabaseCollections).toHaveBeenCalledTimes(3);
        expect(mocks.getDatabaseCollections).toHaveBeenLastCalledWith({
            databaseName: 'catalog',
            loadReason: 'manual',
        });

        await act(async () => refreshed.resolve(result('catalog', 'fresh')));
        expect(state.collections.result?.collections[0].name).toBe('fresh');
        expect(state.collections.isInterrupted).toBe(false);
        expect(state.collections.isLoading).toBe(false);
    },
);

it('isolates an older database response from the current database key', async (): Promise<void> => {
    const firstDatabase = deferred<DatabaseCollectionsResult>();
    const secondDatabase = deferred<DatabaseCollectionsResult>();
    mocks.getDatabaseCollections
        .mockReturnValueOnce(firstDatabase.promise)
        .mockReturnValueOnce(secondDatabase.promise);

    await render('orders');
    await render('inventory');
    await act(async () => secondDatabase.resolve(result('inventory', 'products')));
    await act(async () => firstDatabase.resolve(result('orders', 'legacy')));

    expect(state.collections.result?.databaseName).toBe('inventory');
    expect(state.collections.result?.collections[0].name).toBe('products');
    expect(state.collections.isLoading).toBe(false);
    expect(state.collections.isInterrupted).toBe(false);
});

it('starts a new query when returning to an interrupted database', async (): Promise<void> => {
    const catalog = deferred<DatabaseCollectionsResult>();
    const other = deferred<DatabaseCollectionsResult>();
    const reloaded = deferred<DatabaseCollectionsResult>();
    mocks.getDatabaseCollections
        .mockReturnValueOnce(catalog.promise)
        .mockReturnValueOnce(other.promise)
        .mockReturnValueOnce(reloaded.promise);

    await render('catalog');
    await act(async () => state.recovery.showUnavailable(recoverable));
    await act(async () => catalog.resolve(result('catalog', 'stale')));
    expect(state.collections.isInterrupted).toBe(true);

    await render('inventory');
    await act(async () => other.resolve(result('inventory', 'products')));
    await render('catalog');

    expect(mocks.getDatabaseCollections).toHaveBeenCalledTimes(3);
    expect(state.collections.isLoading).toBe(true);
    expect(state.collections.isInterrupted).toBe(false);
    expect(state.collections.isTableLoading).toBe(true);

    await act(async () => reloaded.resolve(result('catalog', 'fresh')));
    expect(state.collections.result?.collections[0].name).toBe('fresh');
    expect(mocks.getDatabaseCollections).toHaveBeenCalledTimes(3);
});

it('keeps terminal failure blocking manual reload', async (): Promise<void> => {
    const initial = deferred<DatabaseCollectionsResult>();
    mocks.getDatabaseCollections.mockReturnValueOnce(initial.promise);
    await render('catalog');
    await act(async () => initial.resolve(result('catalog', 'orders')));
    await act(async () => state.recovery.showUnavailable(terminal));

    await act(async () => state.collections.reload('manual'));

    expect(mocks.getDatabaseCollections).toHaveBeenCalledOnce();
    expect(state.recovery.unavailableRef.current).toBe(terminal);
});

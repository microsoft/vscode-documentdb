/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client'; // eslint-disable-line import/no-internal-modules
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
    type ConnectionUnavailableDetails,
    type ConnectionUnavailableResponse,
} from '../../../_integration/connectionUnavailable';
import {
    CollectionViewContext,
    DefaultCollectionViewContext,
    type CollectionViewContextType,
} from '../collectionViewContext';
import { IndexesTab } from './IndexesTab';
import { type IndexRow } from './types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mocks = vi.hoisted(() => {
    const listIndexes = vi.fn<() => Promise<unknown>>();
    const displayErrorMessage = vi.fn<() => Promise<unknown>>();
    const displayOperationSummary = vi.fn<() => Promise<unknown>>();
    const reportEvent = vi.fn<() => Promise<unknown>>();
    return {
        listIndexes,
        displayErrorMessage,
        displayOperationSummary,
        reportEvent,
        trpcClient: {
            common: {
                displayErrorMessage: { mutate: displayErrorMessage },
                displayOperationSummary: { mutate: displayOperationSummary },
                reportEvent: { mutate: reportEvent },
            },
            mongoClusters: {
                indexView: {
                    listIndexes: { query: listIndexes },
                },
            },
        },
    };
});

vi.mock('../../../_integration/useTrpcClient', () => ({
    useTrpcClient: () => mocks.trpcClient,
}));
vi.mock('../../../components/useFilterUsageReporter', () => ({
    useFilterUsageReporter: vi.fn(),
}));
vi.mock('../../../components/accessibility', () => ({
    Announcer: () => null,
}));
vi.mock('./components/IndexManagementToolbar', () => ({
    IndexManagementToolbar: ({ onRefreshIndexes }: { onRefreshIndexes: () => void }) => (
        <button onClick={onRefreshIndexes}>Refresh</button>
    ),
}));
vi.mock('./components/IndexMetricsRow', () => ({
    IndexMetricsRow: () => null,
}));
vi.mock('./components/indexList', () => ({
    IndexList: () => null,
}));
vi.mock('./components/CreateIndexDrawer', () => ({
    CreateIndexDrawer: () => null,
}));

const recoverable: ConnectionUnavailableDetails = {
    reason: 'unreachable',
    title: 'Connection unavailable',
    detail: 'Reconnect and try again.',
};

const unavailable: ConnectionUnavailableResponse = { unavailable: recoverable };

function buildingIndexes(): ReadonlyArray<IndexRow> {
    return [
        {
            name: 'field_1',
            key: [{ field: 'field', direction: 1 }],
            hidden: false,
            unique: false,
            sparse: false,
            isDefault: false,
            statsAvailable: true,
            state: 'building',
        },
    ];
}

let host: HTMLDivElement;
let root: Root;
let operationRevision: number | undefined;
let indexPollPausedRef: { current: boolean };
const beginOperation = vi.fn(() => operationRevision);
const isOperationCurrent = vi.fn((revision: number) => revision === operationRevision);
const showUnavailable = vi.fn<(failure: ConnectionUnavailableDetails) => void>(() => {
    operationRevision = operationRevision === undefined ? undefined : operationRevision + 1;
});

function context(): CollectionViewContextType {
    return {
        ...DefaultCollectionViewContext,
        lifecycle: {
            indexPollPausedRef,
            beginOperation,
            isOperationCurrent,
            showUnavailable,
        },
    };
}

async function renderTab(): Promise<void> {
    await renderIndexesTab(true);
}

async function renderIndexesTab(visible: boolean): Promise<void> {
    await act(async () => {
        root.render(
            <CollectionViewContext.Provider value={[context(), vi.fn()]}>
                {visible ? <IndexesTab /> : null}
            </CollectionViewContext.Provider>,
        );
    });
}

async function advance(ms: number): Promise<void> {
    await act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
    });
}

async function manualRefresh(): Promise<void> {
    const button = [...host.querySelectorAll('button')].find((candidate) => candidate.textContent === 'Refresh');
    expect(button).not.toBeUndefined();
    await act(async () => button?.click());
}

beforeEach((): void => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    operationRevision = 0;
    indexPollPausedRef = { current: false };
    mocks.listIndexes.mockReset();
    mocks.displayErrorMessage.mockResolvedValue(undefined);
    mocks.displayOperationSummary.mockResolvedValue(undefined);
    mocks.reportEvent.mockResolvedValue(undefined);
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
});

afterEach(async (): Promise<void> => {
    await act(async () => root.unmount());
    host.remove();
    vi.useRealTimers();
});

it('pauses after a recoverable poll failure and does not resume after repair', async (): Promise<void> => {
    mocks.listIndexes.mockResolvedValueOnce(buildingIndexes()).mockResolvedValueOnce(unavailable);
    await renderTab();

    await advance(5000);
    expect(showUnavailable).toHaveBeenCalledTimes(1);
    expect(mocks.listIndexes).toHaveBeenCalledTimes(2);

    operationRevision = 2;
    await renderTab();
    await advance(15000);

    expect(showUnavailable).toHaveBeenCalledTimes(1);
    expect(mocks.listIndexes).toHaveBeenCalledTimes(2);
});

it('keeps polling paused when manual Refresh fails', async (): Promise<void> => {
    mocks.listIndexes
        .mockResolvedValueOnce(buildingIndexes())
        .mockResolvedValueOnce(unavailable)
        .mockResolvedValueOnce(unavailable);
    await renderTab();
    await advance(5000);

    await manualRefresh();
    expect(showUnavailable).toHaveBeenCalledTimes(2);
    expect(mocks.listIndexes).toHaveBeenCalledTimes(3);

    await advance(15000);
    expect(mocks.listIndexes).toHaveBeenCalledTimes(3);
});

it('resumes polling after a successful manual Refresh while a row is building', async (): Promise<void> => {
    mocks.listIndexes
        .mockResolvedValueOnce(buildingIndexes())
        .mockResolvedValueOnce(unavailable)
        .mockResolvedValueOnce(buildingIndexes())
        .mockResolvedValueOnce(buildingIndexes());
    await renderTab();
    await advance(5000);

    await manualRefresh();
    expect(mocks.listIndexes).toHaveBeenCalledTimes(3);

    await advance(5000);
    expect(mocks.listIndexes).toHaveBeenCalledTimes(4);
});

it('does not submit polling reads when terminal teardown blocks beginOperation', async (): Promise<void> => {
    mocks.listIndexes.mockResolvedValueOnce(buildingIndexes());
    await renderTab();

    operationRevision = undefined;
    await advance(15000);

    expect(mocks.listIndexes).toHaveBeenCalledTimes(1);
    expect(showUnavailable).not.toHaveBeenCalled();
});

it('retains the pause across Indexes tab unmount and remount in the same view', async (): Promise<void> => {
    mocks.listIndexes
        .mockResolvedValueOnce(buildingIndexes())
        .mockResolvedValueOnce(unavailable)
        .mockResolvedValueOnce(buildingIndexes())
        .mockResolvedValueOnce(buildingIndexes())
        .mockResolvedValueOnce(buildingIndexes());
    await renderTab();
    await advance(5000);
    expect(showUnavailable).toHaveBeenCalledTimes(1);

    await renderIndexesTab(false);
    operationRevision = 2;
    await renderTab();
    await advance(15000);

    expect(mocks.listIndexes).toHaveBeenCalledTimes(3);
    expect(showUnavailable).toHaveBeenCalledTimes(1);

    await manualRefresh();
    await advance(5000);

    expect(mocks.listIndexes).toHaveBeenCalledTimes(5);
    expect(showUnavailable).toHaveBeenCalledTimes(1);
});

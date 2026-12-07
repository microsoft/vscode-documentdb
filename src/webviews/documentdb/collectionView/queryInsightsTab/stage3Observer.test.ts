/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it, vi, type Mock } from 'vitest';
import { type ConnectionUnavailableDetails } from '../../../_integration/connectionUnavailable';
import { type QueryInsightsState } from '../collectionViewContext';
import { cancelStage3, startStage3Load } from '../queryInsightsReducer';
import { type QueryInsightsStage1Response, type QueryInsightsStage2Response } from '../types/queryInsights';
import { createStage3Observer, type Stage3Observer } from './stage3Observer';

const STAGE1: QueryInsightsStage1Response = {
    executionTime: 1,
    stages: [],
    efficiencyAnalysis: { executionStrategy: 'COLLSCAN', indexUsed: null, hasInMemorySort: false },
};
const STAGE2: QueryInsightsStage2Response = {
    executionTimeMs: 1,
    totalKeysExamined: 0,
    totalDocsExamined: 1,
    documentsReturned: 1,
    examinedToReturnedRatio: 1,
    keysToDocsRatio: null,
    executionStrategy: 'COLLSCAN',
    indexUsed: false,
    usedIndexNames: [],
    hadInMemorySort: false,
    hadCollectionScan: true,
    isCoveringQuery: false,
    concerns: [],
    efficiencyAnalysis: {
        selectivity: null,
        indexUsed: null,
        fetchOverhead: 'Collection scan',
        fetchOverheadKind: 'collectionScan',
        hasInMemorySort: false,
        performanceRating: { score: 'good', diagnostics: [] },
    },
    stages: [],
    rawExecutionStats: {},
};
const SIGN_IN_REQUIRED: ConnectionUnavailableDetails = {
    reason: 'signInRequired',
    title: 'Sign in required',
    detail: 'Sign in again.',
};
const SESSION_ENDED: ConnectionUnavailableDetails = {
    reason: 'sessionEnded',
    title: 'Session ended',
    detail: 'Open a new view.',
};

interface TestSubscription {
    observer: Stage3Observer;
    unsubscribe(): void;
}

interface Stage3Harness {
    readonly state: QueryInsightsState;
    readonly current: TestSubscription | null;
    readonly showUnavailable: Mock<(failure: ConnectionUnavailableDetails) => void>;
    start(requestKey: string): TestSubscription;
    cancel(): void;
}

function createHarness(): Stage3Harness {
    let state: QueryInsightsState = { kind: 's3Idle', stage1: STAGE1, stage2: STAGE2 };
    let revision = 0;
    let current: TestSubscription | null = null;
    const showUnavailable = vi.fn((_failure: ConnectionUnavailableDetails): void => {
        revision += 1;
    });
    const dispatch = (transition: (prev: QueryInsightsState) => QueryInsightsState): void => {
        state = transition(state);
    };

    return {
        get state(): QueryInsightsState {
            return state;
        },
        get current(): TestSubscription | null {
            return current;
        },
        showUnavailable,
        start(requestKey: string): TestSubscription {
            const lifecycleRevision = revision;
            dispatch((prev) => startStage3Load(prev, requestKey));
            current?.unsubscribe();
            const subscription: TestSubscription = {
                unsubscribe: (): void => undefined,
                observer: createStage3Observer({
                    requestKey,
                    isCurrent: (): boolean => current === subscription && lifecycleRevision === revision,
                    clearIfCurrent: (): void => {
                        if (current === subscription) {
                            current = null;
                        }
                    },
                    dispatch,
                    showUnavailable,
                }),
            };
            current = subscription;
            return subscription;
        },
        cancel(): void {
            current?.unsubscribe();
            current = null;
            dispatch(cancelStage3);
        },
    };
}

describe('Stage 3 subscriber callbacks', () => {
    it('settles sign-in unavailability once, preserves earlier stages, and allows a successful rerun', () => {
        const harness = createHarness();
        const first = harness.start('first');

        first.observer.onData({ type: 'unavailable', unavailable: SIGN_IN_REQUIRED });

        expect(harness.state.kind).toBe('s3Idle');
        if (harness.state.kind !== 's3Idle') {
            throw new Error('Expected Stage 3 to be idle');
        }
        expect(harness.state.stage1).toBe(STAGE1);
        expect(harness.state.stage2).toBe(STAGE2);
        expect(harness.current).toBe(first);
        expect(harness.showUnavailable).toHaveBeenCalledExactlyOnceWith(SIGN_IN_REQUIRED);

        first.observer.onData({ type: 'unavailable', unavailable: SIGN_IN_REQUIRED });
        first.observer.onData({ type: 'complete' });
        first.observer.onComplete();

        expect(harness.showUnavailable).toHaveBeenCalledTimes(1);
        expect(harness.state.kind).toBe('s3Idle');
        expect(harness.current).toBeNull();

        const second = harness.start('second');
        expect(harness.state.kind).toBe('s3Loading');
        const loading = harness.state;
        first.observer.onData({ type: 'unavailable', unavailable: SIGN_IN_REQUIRED });
        first.observer.onComplete();

        expect(harness.showUnavailable).toHaveBeenCalledTimes(1);
        expect(harness.state).toBe(loading);
        expect(harness.current).toBe(second);

        second.observer.onData({ type: 'complete' });
        second.observer.onComplete();

        expect(harness.state).toMatchObject({ kind: 's3Success', requestKey: 'second' });
        expect(harness.current).toBeNull();
    });

    it.each([SIGN_IN_REQUIRED, SESSION_ENDED])(
        'ignores stale $reason events and cleanup after cancellation and replacement within one revision',
        (unavailable): void => {
            const harness = createHarness();
            const old = harness.start('old');
            harness.cancel();
            const active = harness.start('active');
            const loading = harness.state;

            old.observer.onData({ type: 'unavailable', unavailable });
            old.observer.onData({ type: 'summary', markdown: 'Stale advice', complete: false });
            old.observer.onData({ type: 'complete' });
            old.observer.onError(new Error('Stale error'));
            old.observer.onComplete();

            expect(harness.showUnavailable).not.toHaveBeenCalled();
            expect(harness.state).toBe(loading);
            expect(harness.current).toBe(active);

            active.observer.onData({ type: 'complete' });
            active.observer.onComplete();
            expect(harness.state.kind).toBe('s3Success');
            expect(harness.current).toBeNull();
        },
    );

    it('routes current terminal unavailability to the overlay without settling to idle', () => {
        const harness = createHarness();
        const active = harness.start('active');
        const loading = harness.state;

        active.observer.onData({ type: 'unavailable', unavailable: SESSION_ENDED });

        expect(harness.showUnavailable).toHaveBeenCalledExactlyOnceWith(SESSION_ENDED);
        expect(harness.state).toBe(loading);
        expect(harness.current).toBe(active);
    });

    it('clears the current handle on error even after unavailability invalidates its revision', () => {
        const harness = createHarness();
        const active = harness.start('active');
        active.observer.onData({ type: 'unavailable', unavailable: SIGN_IN_REQUIRED });
        const idle = harness.state;

        active.observer.onError(new Error('Late error'));

        expect(harness.state).toBe(idle);
        expect(harness.current).toBeNull();
        expect(harness.showUnavailable).toHaveBeenCalledTimes(1);
    });
});

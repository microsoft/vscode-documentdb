/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isTerminalUnavailable, type ConnectionUnavailableDetails } from '../../../_integration/connectionUnavailable';
import { type QueryInsightsState } from '../collectionViewContext';
import { applyStage3Event, failStage3 } from '../queryInsightsReducer';
import { type QueryInsightsStreamEvent } from '../types/queryInsightsStream';
import { extractErrorCode } from '../utils/errorCodeExtractor';

interface Stage3ObserverOptions {
    requestKey: string;
    isCurrent: () => boolean;
    clearIfCurrent: () => void;
    dispatch: (transition: (prev: QueryInsightsState) => QueryInsightsState) => void;
    showUnavailable: (failure: ConnectionUnavailableDetails) => void;
}

export interface Stage3Observer {
    onData(event: QueryInsightsStreamEvent): void;
    onError(error: unknown): void;
    onComplete(): void;
}

export function createStage3Observer({
    requestKey,
    isCurrent,
    clearIfCurrent,
    dispatch,
    showUnavailable,
}: Stage3ObserverOptions): Stage3Observer {
    return {
        onData(event): void {
            if (!isCurrent()) {
                return;
            }
            if (event.type === 'unavailable') {
                if (!isTerminalUnavailable(event.unavailable)) {
                    // Queue the transition before showUnavailable invalidates this lifecycle revision.
                    dispatch((prev) => applyStage3Event(prev, requestKey, event));
                }
                showUnavailable(event.unavailable);
                return;
            }
            dispatch((prev) => applyStage3Event(prev, requestKey, event));
        },
        onError(error): void {
            if (isCurrent()) {
                const errorMessage = error instanceof Error ? error.message : String(error);
                const errorCode = extractErrorCode(error);
                dispatch((prev) => failStage3(prev, requestKey, errorMessage, errorCode));
            }
            clearIfCurrent();
        },
        onComplete(): void {
            // UI state is driven by the terminal complete event in onData.
            clearIfCurrent();
        },
    };
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type IActionContext } from '@microsoft/vscode-azext-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConnectionUnavailableError } from '../../../../documentdb/ConnectionUnavailableError';
import { API } from '../../../../DocumentDBExperiences';
import { createCallerFactory } from '../../../_integration/trpc';
import { type RouterContext } from '../collectionViewRouter';
import { queryInsightsEventsRouter } from './queryInsightsEventsRouter';

const mocks = vi.hoisted(() => ({
    runWithClient: vi.fn(),
    streaming: vi.fn(),
    completions: [] as Record<string, string>[],
}));

vi.mock('@microsoft/vscode-azext-utils', async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    callWithTelemetryAndErrorHandling: vi.fn(
        async (_event: string, callback: (context: IActionContext) => void): Promise<void> => {
            const telemetry = { properties: {} as Record<string, string>, measurements: {} };
            callback({ telemetry, errorHandling: {} } as unknown as IActionContext);
            mocks.completions.push(telemetry.properties);
        },
    ),
}));
vi.mock('../../../../documentdb/ClusterSession', () => ({
    ClusterSession: {
        getSession: (): unknown => ({
            getEpoch: () => 1,
            runWithClient: mocks.runWithClient,
            assertCurrent: vi.fn(),
            getCurrentFindQueryParamsWithObjects: () => ({}),
            getRawExplainOutput: () => undefined,
            getStage2Response: () => undefined,
        }),
    },
}));
vi.mock('../../../../services/ai/QueryInsightsAIService', () => ({
    QueryInsightsAIService: class {
        public getOptimizationRecommendationsStreaming = mocks.streaming;
    },
}));
vi.mock('../../../../services/survey/SurveyService', () => ({ recordSurveyActivityWithInvitation: vi.fn() }));
vi.mock('../../../../extensionVariables', () => ({
    ext: { outputChannel: { trace: vi.fn(), error: vi.fn() } },
}));
vi.mock('../../../_integration/trpc', async () => {
    const { initWebviewTrpc } = await import('@microsoft/vscode-ext-webview');
    const { createCallerFactory, publicProcedure, router } = initWebviewTrpc();
    return { createCallerFactory, publicProcedureWithTelemetry: publicProcedure, router };
});

const callRouter = createCallerFactory(queryInsightsEventsRouter);

async function openStream(signal?: AbortSignal): Promise<AsyncGenerator<{ type: string }, void, void>> {
    const context = {
        dbExperience: API.DocumentDB,
        webviewName: 'collectionView',
        sessionId: 'session',
        clusterId: 'cluster',
        clusterDisplayName: 'Cluster',
        viewId: 'connectionsView',
        databaseName: 'database',
        collectionName: 'collection',
        describeUnavailable: (reason: ConnectionUnavailableError['reason']) => ({
            unavailable: { reason, title: 'Unavailable', detail: 'Close this view.' },
        }),
        closeView: vi.fn(),
        signal,
    } as RouterContext;
    return (await callRouter(context).streamStage3({ requestKey: 'key' })) as AsyncGenerator<
        { type: string },
        void,
        void
    >;
}

async function readUntil(
    stream: AsyncGenerator<{ type: string }, void, void>,
    type: string,
): Promise<{ type: string } | undefined> {
    for (let result = await stream.next(); !result.done; result = await stream.next()) {
        if (result.value.type === type) {
            return result.value;
        }
    }
    return undefined;
}

describe('streamStage3 completion telemetry', () => {
    beforeEach((): void => {
        mocks.completions.length = 0;
        mocks.runWithClient.mockReset();
        mocks.streaming.mockReset();
    });

    it('records an unavailable stream as an error when the subscriber stops immediately', async () => {
        mocks.runWithClient.mockRejectedValue(new ConnectionUnavailableError('credentialsChanged'));
        const stream = await openStream();

        expect(await readUntil(stream, 'unavailable')).toBeDefined();
        await stream.return();

        expect(mocks.completions).toEqual([
            expect.objectContaining({ outcome: 'error', aborted: 'false', unavailableReason: 'credentialsChanged' }),
        ]);
    });

    it('keeps an already-aborted request a cancellation', async () => {
        const controller = new AbortController();
        mocks.runWithClient.mockImplementation(async () => {
            controller.abort();
            throw new ConnectionUnavailableError('credentialsChanged');
        });
        const stream = await openStream(controller.signal);

        await readUntil(stream, 'unavailable');
        await stream.return();

        expect(mocks.completions).toHaveLength(1);
        expect(mocks.completions[0]).toMatchObject({ outcome: 'cancel', aborted: 'true' });
        expect(mocks.completions[0]).not.toHaveProperty('unavailableReason');
    });

    it('records success when the subscriber stops right after the complete event', async () => {
        mocks.runWithClient.mockResolvedValue(undefined);
        mocks.streaming.mockResolvedValue({
            fragments: (async function* (): AsyncGenerator<string> {})(),
            completion: Promise.resolve({ improvements: [], modelId: 'model', modelFamily: 'family' }),
        });
        const stream = await openStream();

        expect(await readUntil(stream, 'complete')).toBeDefined();
        await stream.return();

        expect(mocks.completions).toEqual([expect.objectContaining({ outcome: 'success', aborted: 'false' })]);
    });
});

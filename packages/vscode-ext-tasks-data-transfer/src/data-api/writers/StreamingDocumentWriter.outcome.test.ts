/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it, vi } from 'vitest';

import { type TaskTelemetryContext } from '@microsoft/vscode-ext-tasks';
import {
    type BatchAttemptOutcome,
    ConflictResolutionStrategy,
    type DocumentDetails,
    type EnsureTargetExistsResult,
    type ErrorType,
    type PartialProgress,
    type PreFilterResult,
    type StrategyBatchResult,
    type StreamingWriterSettings,
    type StreamWriteResult,
} from '../types.js';
import { StreamingDocumentWriter, StreamingWriterError } from './StreamingDocumentWriter.js';

class OutcomeStreamingWriter extends StreamingDocumentWriter {
    constructor(settings?: StreamingWriterSettings) {
        super('testdb', 'testcollection', {
            settings: {
                ...settings,
                retry: { baseDelayMs: 1, maxDelayMs: 1, ...settings?.retry },
            },
        });
    }

    public override writeBatch = vi.fn<
        (
            documents: DocumentDetails[],
            strategy: ConflictResolutionStrategy,
            actionContext?: TaskTelemetryContext,
            signal?: AbortSignal,
        ) => Promise<StrategyBatchResult | BatchAttemptOutcome>
    >((documents): Promise<StrategyBatchResult | BatchAttemptOutcome> => {
        return Promise.resolve({ processedCount: documents.length, insertedCount: documents.length });
    });

    public override preFilterForSkipStrategy = vi.fn<
        (
            documents: DocumentDetails[],
            actionContext?: TaskTelemetryContext,
            signal?: AbortSignal,
        ) => Promise<PreFilterResult | undefined>
    >(() => Promise.resolve(undefined));

    public override classifyError = vi.fn<(error: unknown) => ErrorType>(() => 'other');

    public override extractPartialProgress = vi.fn<(error: unknown) => PartialProgress | undefined>();

    public override async ensureTargetExists(): Promise<EnsureTargetExistsResult> {
        return { targetWasCreated: false };
    }

    public getCurrentMode(): 'fast' | 'ru-limited' {
        return this.batchSizeAdapter.getCurrentMode();
    }

    public getCurrentBatchSize(): number {
        return this.batchSizeAdapter.getCurrentBatchSize();
    }
}

function createDocuments(count: number): DocumentDetails[] {
    return Array.from(
        { length: count },
        (_, index): DocumentDetails => ({
            id: index + 1,
            documentContent: { value: index + 1 },
        }),
    );
}

async function* createDocumentStream(documents: DocumentDetails[]): AsyncIterable<DocumentDetails> {
    yield* documents;
}

const config = { conflictResolutionStrategy: ConflictResolutionStrategy.GenerateNewIds };

describe('StreamingDocumentWriter adapter cancellation signals', () => {
    it('passes the caller signal and telemetry context unchanged to preparation and every retry', async () => {
        const writer = new OutcomeStreamingWriter();
        const documents = createDocuments(5);
        const documentsToInsert = documents.filter(({ id }) => id !== 2);
        const remaining = documents.filter(({ id }) => id === 3 || id === 5);
        const signal = new AbortController().signal;
        const context: TaskTelemetryContext = { telemetry: { properties: {}, measurements: {} } };
        const ensureTargetExists = vi.spyOn(writer, 'ensureTargetExists');
        writer.preFilterForSkipStrategy.mockResolvedValueOnce({
            documentsToInsert,
            skippedResult: { processedCount: 1, insertedCount: 0, skippedCount: 1 },
        });
        writer.writeBatch.mockResolvedValueOnce({
            result: { processedCount: 2, insertedCount: 2, skippedCount: 0 },
            remaining,
            errorType: 'throttle',
        });

        const result = await writer.streamDocuments(
            createDocumentStream(documents),
            { conflictResolutionStrategy: ConflictResolutionStrategy.Skip },
            { abortSignal: signal, actionContext: context },
        );

        expect(writer.preFilterForSkipStrategy).toHaveBeenCalledExactlyOnceWith(documents, context, signal);
        expect(writer.preFilterForSkipStrategy.mock.calls[0]?.[2]).toBe(signal);
        expect(writer.writeBatch.mock.calls.map(([batch]) => batch.map(({ id }) => id))).toEqual([
            [1, 3, 4, 5],
            [3, 5],
        ]);
        for (const [, strategy, receivedContext, receivedSignal] of writer.writeBatch.mock.calls) {
            expect(strategy).toBe(ConflictResolutionStrategy.Skip);
            expect(receivedContext).toBe(context);
            expect(receivedSignal).toBe(signal);
        }
        expect(result).toMatchObject({ totalProcessed: 5, insertedCount: 4, skippedCount: 1, flushCount: 1 });
        expect(ensureTargetExists).not.toHaveBeenCalled();
    });

    it.each([false, true])(
        'does not dispatch when cancellation occurs during awaited preparation (filtered: %s)',
        async (filtered) => {
            const writer = new OutcomeStreamingWriter();
            const documents = createDocuments(3);
            const controller = new AbortController();
            let finishPreparation = (): void => undefined;
            const preparation = new Promise<PreFilterResult | undefined>((resolve) => {
                finishPreparation = (): void => {
                    resolve(
                        filtered
                            ? {
                                  documentsToInsert: documents.slice(1),
                                  skippedResult: { processedCount: 1, insertedCount: 0, skippedCount: 1 },
                              }
                            : undefined,
                    );
                };
            });
            const preparationStarted = new Promise<void>((resolve) => {
                writer.preFilterForSkipStrategy.mockImplementationOnce((): Promise<PreFilterResult | undefined> => {
                    resolve();
                    return preparation;
                });
            });

            const write = writer.streamDocuments(
                createDocumentStream(documents),
                { conflictResolutionStrategy: ConflictResolutionStrategy.Skip },
                { abortSignal: controller.signal },
            );
            await preparationStarted;
            expect(writer.preFilterForSkipStrategy.mock.calls[0]?.[2]).toBe(controller.signal);
            controller.abort();
            finishPreparation();
            const result = await write;

            expect(writer.writeBatch).not.toHaveBeenCalled();
            expect(result.totalProcessed).toBe(0);
        },
    );

    it('exposes cancellation to an active adapter attempt and waits for that attempt to settle', async () => {
        const writer = new OutcomeStreamingWriter();
        const documents = createDocuments(3);
        const controller = new AbortController();
        let finishAttempt = (): void => undefined;
        const attempt = new Promise<StrategyBatchResult>((resolve) => {
            finishAttempt = (): void => {
                resolve({ processedCount: 3, insertedCount: 3 });
            };
        });
        const attemptStarted = new Promise<void>((resolve) => {
            writer.writeBatch.mockImplementationOnce((): Promise<StrategyBatchResult> => {
                resolve();
                return attempt;
            });
        });
        let completed = false;
        const write = (async (): Promise<StreamWriteResult> => {
            const result = await writer.streamDocuments(createDocumentStream(documents), config, {
                abortSignal: controller.signal,
            });
            completed = true;
            return result;
        })();
        await attemptStarted;
        const receivedSignal = writer.writeBatch.mock.calls[0]?.[3];
        expect(receivedSignal).toBe(controller.signal);
        controller.abort();
        await Promise.resolve();
        expect(receivedSignal?.aborted).toBe(true);
        expect(completed).toBe(false);
        finishAttempt();

        const result = await write;

        expect(result).toMatchObject({ totalProcessed: 3, insertedCount: 3, flushCount: 1 });
        expect(writer.writeBatch).toHaveBeenCalledTimes(1);
    });

    it('does not prepare or dispatch for an already cancelled stream', async () => {
        const writer = new OutcomeStreamingWriter();
        const controller = new AbortController();
        controller.abort();

        const result = await writer.streamDocuments(
            createDocumentStream(createDocuments(3)),
            { conflictResolutionStrategy: ConflictResolutionStrategy.Skip },
            { abortSignal: controller.signal },
        );

        expect(writer.preFilterForSkipStrategy).not.toHaveBeenCalled();
        expect(writer.writeBatch).not.toHaveBeenCalled();
        expect(result).toMatchObject({ totalProcessed: 0, flushCount: 0 });
    });
});

describe('StreamingDocumentWriter batch attempt outcomes', () => {
    it('retries exactly the scattered remaining documents from a returned outcome', async () => {
        const writer = new OutcomeStreamingWriter();
        const documents = createDocuments(10);
        const remaining = documents.filter((document) => [2, 5, 9].includes(Number(document.id)));
        const onProgress = vi.fn<(processedCount: number, details?: string) => void>();
        const snapshots: Readonly<StreamWriteResult>[] = [];
        const recordedSnapshots: StreamWriteResult[] = [];
        writer.writeBatch.mockResolvedValueOnce({
            result: { processedCount: 7, insertedCount: 7 },
            remaining,
            errorType: 'throttle',
        });

        const result = await writer.streamDocuments(createDocumentStream(documents), config, {
            onProgress,
            onStats: (snapshot): void => {
                snapshots.push(snapshot);
                recordedSnapshots.push({ ...snapshot });
            },
        });

        expect(writer.writeBatch).toHaveBeenCalledTimes(2);
        expect(writer.writeBatch.mock.calls[0][0]).toEqual(documents);
        expect(writer.writeBatch.mock.calls[1][0]).toBe(remaining);
        expect(result).toMatchObject({ totalProcessed: 10, insertedCount: 10, flushCount: 1 });
        expect(onProgress.mock.calls.map(([count]) => count)).toEqual([7, 3]);
        expect(snapshots.map(({ totalProcessed }) => totalProcessed)).toEqual([7, 10, 10, 10]);
        expect(snapshots[0]).toMatchObject({ totalProcessed: 7, insertedCount: 7, flushCount: 0 });
        expect(snapshots.at(-1)).toStrictEqual(result);
        expect(snapshots.at(-1)).not.toBe(result);
        expect(new Set(snapshots).size).toBe(snapshots.length);
        expect(snapshots).toStrictEqual(recordedSnapshots);
        expect(writer.classifyError).not.toHaveBeenCalled();
        expect(writer.extractPartialProgress).not.toHaveBeenCalled();
    });

    it('reports final cumulative statistics when cancelled after partial progress', async () => {
        const writer = new OutcomeStreamingWriter();
        const documents = createDocuments(10);
        const controller = new AbortController();
        const snapshots: Readonly<StreamWriteResult>[] = [];
        const onProgress = vi.fn<(processedCount: number, details?: string) => void>();
        writer.writeBatch.mockResolvedValueOnce({
            result: { processedCount: 7, insertedCount: 7 },
            remaining: documents.filter(({ id }) => [2, 5, 9].includes(Number(id))),
            errorType: 'throttle',
        });

        const result = await writer.streamDocuments(createDocumentStream(documents), config, {
            abortSignal: controller.signal,
            onProgress,
            onStats: (snapshot): void => {
                snapshots.push(snapshot);
                if (snapshot.totalProcessed > 0) {
                    controller.abort();
                }
            },
        });

        expect(writer.writeBatch).toHaveBeenCalledTimes(1);
        expect(onProgress.mock.calls.map(([count]) => count)).toEqual([7]);
        expect(snapshots[0]).toMatchObject({ totalProcessed: 7, insertedCount: 7, flushCount: 0 });
        expect(snapshots.at(-1)).toStrictEqual(result);
        expect(result).toMatchObject({ totalProcessed: 7, insertedCount: 7, flushCount: 1 });
    });

    it.each([
        {
            strategy: ConflictResolutionStrategy.Abort,
            partialResult: { processedCount: 1, insertedCount: 1, abortedCount: 0 },
        },
        {
            strategy: ConflictResolutionStrategy.Skip,
            partialResult: { processedCount: 1, insertedCount: 1, skippedCount: 0 },
        },
        {
            strategy: ConflictResolutionStrategy.Overwrite,
            partialResult: { processedCount: 1, replacedCount: 1, createdCount: 0 },
        },
        {
            strategy: ConflictResolutionStrategy.GenerateNewIds,
            partialResult: { processedCount: 1, insertedCount: 1 },
        },
    ])(
        'propagates synchronous statistics observer failures without classifying or retrying them ($strategy)',
        async ({ strategy, partialResult }) => {
            const writer = new OutcomeStreamingWriter();
            const documents = createDocuments(3);
            const observerError = new Error('statistics observer failed');
            writer.writeBatch.mockResolvedValueOnce({
                result: partialResult,
                remaining: documents.slice(1),
                errorType: 'throttle',
            });
            const onStats = vi.fn<(_: Readonly<StreamWriteResult>) => void>((): never => {
                throw observerError;
            });

            await expect(
                writer.streamDocuments(
                    createDocumentStream(documents),
                    { conflictResolutionStrategy: strategy },
                    { onStats },
                ),
            ).rejects.toBe(observerError);

            expect(writer.writeBatch).toHaveBeenCalledTimes(1);
            expect(onStats).toHaveBeenCalledTimes(1);
            expect(writer.classifyError).not.toHaveBeenCalled();
        },
    );

    it.each(['return', 'throw'] as const)(
        'uses only confirmed writes for mixed skipped/written throttle capacity on the %s route',
        async (route) => {
            const writer = new OutcomeStreamingWriter({
                batching: {
                    fast: { initialBatchSize: 8, maxBatchSize: 32, growthFactor: 2 },
                    ruLimited: { initialBatchSize: 8, maxBatchSize: 32, growthFactor: 2 },
                },
            });
            const documents = createDocuments(12);
            const remaining = documents.filter(({ id }) => id === 2 || id === 7);
            const progress = { processedCount: 6, insertedCount: 2, skippedCount: 4 };
            const onProgress = vi.fn<(processedCount: number, details?: string) => void>();
            writer.writeBatch.mockImplementation(
                async (batch): Promise<StrategyBatchResult> => ({
                    processedCount: batch.length,
                    insertedCount: batch.length,
                    skippedCount: 0,
                }),
            );
            if (route === 'return') {
                writer.writeBatch.mockResolvedValueOnce({ result: progress, remaining, errorType: 'throttle' });
            } else {
                writer.writeBatch.mockRejectedValueOnce(new Error('throttle'));
                writer.classifyError.mockReturnValue('throttle');
                writer.extractPartialProgress.mockReturnValueOnce({ ...progress, remaining });
            }

            const result = await writer.streamDocuments(
                createDocumentStream(documents),
                { conflictResolutionStrategy: ConflictResolutionStrategy.Skip },
                { onProgress },
            );

            expect(writer.writeBatch.mock.calls.map(([batch]) => batch.map(({ id }) => id))).toEqual([
                [1, 2, 3, 4, 5, 6, 7, 8],
                [2, 7],
                [9, 10],
                [11, 12],
            ]);
            expect(onProgress.mock.calls.map(([count]) => count)).toEqual([6, 2, 2, 2]);
            expect(result).toMatchObject({ totalProcessed: 12, insertedCount: 8, skippedCount: 4, flushCount: 3 });
        },
    );

    it.each([ConflictResolutionStrategy.GenerateNewIds, ConflictResolutionStrategy.Overwrite])(
        'retains confirmed %s writes for growth when the final retry result is empty',
        async (strategy) => {
            const writer = new OutcomeStreamingWriter({
                batching: {
                    fast: { initialBatchSize: 8, maxBatchSize: 32, growthFactor: 2 },
                    ruLimited: { initialBatchSize: 8, maxBatchSize: 32, growthFactor: 2 },
                },
            });
            const documents = createDocuments(24);
            const onProgress = vi.fn<(processedCount: number, details?: string) => void>();
            writer.writeBatch.mockImplementation(
                async (batch): Promise<StrategyBatchResult> =>
                    strategy === ConflictResolutionStrategy.Overwrite
                        ? { processedCount: batch.length, replacedCount: batch.length, createdCount: 0 }
                        : { processedCount: batch.length, insertedCount: batch.length },
            );
            writer.writeBatch.mockResolvedValueOnce({
                result:
                    strategy === ConflictResolutionStrategy.Overwrite
                        ? { processedCount: 8, replacedCount: 3, createdCount: 5 }
                        : { processedCount: 8, insertedCount: 8 },
                remaining: [],
                errorType: 'throttle',
            });

            const result = await writer.streamDocuments(
                createDocumentStream(documents),
                { conflictResolutionStrategy: strategy },
                { onProgress },
            );

            expect(writer.writeBatch.mock.calls.map(([batch]) => batch.map(({ id }) => id))).toEqual([
                documents.slice(0, 8).map(({ id }) => id),
                documents.slice(8).map(({ id }) => id),
            ]);
            expect(onProgress.mock.calls.map(([count]) => count)).toEqual([8, 16]);
            expect(result).toMatchObject({
                totalProcessed: 24,
                flushCount: 2,
                ...(strategy === ConflictResolutionStrategy.Overwrite
                    ? { replacedCount: 19, createdCount: 5 }
                    : { insertedCount: 24 }),
            });
        },
    );

    it('remembers conflicts from a zero-progress attempt when a later retry succeeds', async () => {
        const writer = new OutcomeStreamingWriter({
            batching: { fast: { initialBatchSize: 4, maxBatchSize: 32, growthFactor: 2 } },
        });
        const documents = createDocuments(12);
        const onProgress = vi.fn<(processedCount: number, details?: string) => void>();
        writer.writeBatch.mockResolvedValueOnce({
            result: {
                processedCount: 0,
                insertedCount: 0,
                errors: [{ documentId: 1, error: new Error('Document conflict') }],
            },
            remaining: documents.slice(0, 4),
            errorType: 'network',
        });

        const result = await writer.streamDocuments(createDocumentStream(documents), config, { onProgress });

        expect(writer.writeBatch.mock.calls.map(([batch]) => batch.map(({ id }) => id))).toEqual([
            [1, 2, 3, 4],
            [1, 2, 3, 4],
            [5, 6, 7, 8],
            [9, 10, 11, 12],
        ]);
        expect(onProgress.mock.calls.map(([count]) => count)).toEqual([4, 4, 4]);
        expect(result).toMatchObject({ totalProcessed: 12, insertedCount: 12, flushCount: 3 });
    });

    it('stops on an Abort conflict in a returned partial throttle outcome', async () => {
        const writer = new OutcomeStreamingWriter();
        const documents = createDocuments(3);
        const duplicateError = new Error('Duplicate document');
        const onProgress = vi.fn<(processedCount: number, details?: string) => void>();
        writer.writeBatch.mockResolvedValueOnce({
            result: {
                processedCount: 2,
                insertedCount: 1,
                abortedCount: 1,
                errors: [{ documentId: documents[1].id, error: duplicateError }],
            },
            remaining: documents.slice(2),
            errorType: 'throttle',
        });

        const write = writer.streamDocuments(
            createDocumentStream(documents),
            { conflictResolutionStrategy: ConflictResolutionStrategy.Abort },
            { onProgress },
        );

        await expect(write).rejects.toBeInstanceOf(StreamingWriterError);
        await expect(write).rejects.toMatchObject({
            cause: duplicateError,
            partialStats: { totalProcessed: 2, insertedCount: 1, abortedCount: 1 },
        });
        expect(writer.writeBatch).toHaveBeenCalledTimes(1);
        expect(onProgress.mock.calls.map(([count]) => count)).toEqual([2]);
    });

    it('preserves earlier partial progress when an Abort conflict stops a later throttle outcome', async () => {
        const writer = new OutcomeStreamingWriter();
        const documents = createDocuments(4);
        const duplicateError = new Error('Duplicate document');
        const onProgress = vi.fn<(processedCount: number, details?: string) => void>();
        writer.writeBatch.mockResolvedValueOnce({
            result: { processedCount: 1, insertedCount: 1, abortedCount: 0 },
            remaining: documents.slice(1),
            errorType: 'throttle',
        });
        writer.writeBatch.mockResolvedValueOnce({
            result: {
                processedCount: 2,
                insertedCount: 1,
                abortedCount: 1,
                errors: [{ documentId: documents[2].id, error: duplicateError }],
            },
            remaining: documents.slice(3),
            errorType: 'throttle',
        });

        const write = writer.streamDocuments(
            createDocumentStream(documents),
            { conflictResolutionStrategy: ConflictResolutionStrategy.Abort },
            { onProgress },
        );

        await expect(write).rejects.toBeInstanceOf(StreamingWriterError);
        await expect(write).rejects.toMatchObject({
            cause: duplicateError,
            partialStats: { totalProcessed: 3, insertedCount: 2, abortedCount: 1 },
        });
        expect(writer.writeBatch).toHaveBeenCalledTimes(2);
        expect(writer.writeBatch.mock.calls[1][0]).toEqual(documents.slice(1));
        expect(onProgress.mock.calls.map(([count]) => count)).toEqual([1, 2]);
    });

    it.each([
        { route: 'return', written: 7 },
        { route: 'throw', written: 7 },
        { route: 'return', written: 0 },
        { route: 'throw', written: 0 },
    ])('adapts the batch size on $route throttle with $written written', async ({ route, written }) => {
        const writer = new OutcomeStreamingWriter();
        const documents = createDocuments(10);
        const remaining = documents.slice(written);
        const initialBatchSize = writer.getCurrentBatchSize();
        const expectedBatchSize = written || 1;
        if (route === 'return') {
            writer.writeBatch.mockResolvedValueOnce({
                result: { processedCount: written, insertedCount: written },
                remaining,
                errorType: 'throttle',
            });
        } else {
            writer.writeBatch.mockRejectedValueOnce(new Error('throttle'));
            writer.classifyError.mockReturnValue('throttle');
            writer.extractPartialProgress.mockReturnValue({ processedCount: written, insertedCount: written });
        }
        writer.writeBatch.mockImplementationOnce((batch): Promise<StrategyBatchResult> => {
            expect(batch).toEqual(remaining);
            expect(writer.getCurrentMode()).toBe('ru-limited');
            expect(writer.getCurrentBatchSize()).toBe(expectedBatchSize);
            expect(writer.getCurrentBatchSize()).toBeLessThan(initialBatchSize);
            return Promise.resolve({ processedCount: batch.length, insertedCount: batch.length });
        });
        const onProgress = vi.fn((): void => {
            expect(writer.getCurrentMode()).toBe('ru-limited');
        });

        const result = await writer.streamDocuments(createDocumentStream(documents), config, { onProgress });

        expect(writer.writeBatch).toHaveBeenCalledTimes(2);
        expect(result).toMatchObject({ totalProcessed: 10, insertedCount: 10 });
    });

    it('retries the explicit non-prefix remaining documents extracted from a thrown throttle', async () => {
        const writer = new OutcomeStreamingWriter();
        const documents = createDocuments(10);
        const remaining = documents.filter((document) => [2, 5, 9].includes(Number(document.id)));
        const error = new Error('throttle');
        writer.writeBatch.mockRejectedValueOnce(error);
        writer.classifyError.mockReturnValue('throttle');
        writer.extractPartialProgress.mockReturnValue({ processedCount: 7, insertedCount: 7, remaining });

        const result = await writer.streamDocuments(createDocumentStream(documents), config);

        expect(writer.writeBatch).toHaveBeenCalledTimes(2);
        expect(writer.writeBatch.mock.calls[1][0]).toBe(remaining);
        expect(writer.extractPartialProgress).toHaveBeenCalledExactlyOnceWith(error, undefined);
        expect(result).toMatchObject({ totalProcessed: 10, insertedCount: 10 });
    });

    it('keeps prefix slicing for thrown throttle progress containing only counts', async () => {
        const writer = new OutcomeStreamingWriter();
        const documents = createDocuments(10);
        writer.writeBatch.mockRejectedValueOnce(new Error('throttle'));
        writer.classifyError.mockReturnValue('throttle');
        writer.extractPartialProgress.mockReturnValue({ processedCount: 4, insertedCount: 4 });

        const result = await writer.streamDocuments(createDocumentStream(documents), config);

        expect(writer.writeBatch).toHaveBeenCalledTimes(2);
        expect(writer.writeBatch.mock.calls[1][0]).toEqual(documents.slice(4));
        expect(result).toMatchObject({ totalProcessed: 10, insertedCount: 10 });
    });

    it('retries only the unwritten suffix for returned throttle progress containing only counts', async () => {
        const writer = new OutcomeStreamingWriter();
        const documents = createDocuments(10);
        const onProgress = vi.fn<(processedCount: number, details?: string) => void>();
        writer.writeBatch.mockResolvedValueOnce({
            result: { processedCount: 4, insertedCount: 4 },
            errorType: 'throttle',
        });

        const result = await writer.streamDocuments(createDocumentStream(documents), config, { onProgress });

        expect(writer.writeBatch).toHaveBeenCalledTimes(2);
        expect(writer.writeBatch.mock.calls[0][0]).toEqual(documents);
        expect(writer.writeBatch.mock.calls[1][0]).toEqual(documents.slice(4));
        expect(result).toMatchObject({ totalProcessed: 10, insertedCount: 10 });
        expect(onProgress.mock.calls.map(([count]) => count)).toEqual([4, 6]);
    });

    it('waits and exhausts the retry limit for a returned throttle without progress or remaining documents', async () => {
        vi.useFakeTimers();
        try {
            const writer = new OutcomeStreamingWriter({ retry: { maxAttemptsWithoutProgress: 2 } });
            const documents = createDocuments(1);
            const onProgress = vi.fn<(processedCount: number, details?: string) => void>();
            writer.writeBatch.mockResolvedValue({
                result: { processedCount: 0, insertedCount: 0 },
                errorType: 'throttle',
                retryAfterMs: 10,
            });

            const write = writer.streamDocuments(createDocumentStream(documents), config, { onProgress });
            const rejection = expect(write).rejects.toThrow('Failed to complete operation after 2 attempts');

            await vi.advanceTimersByTimeAsync(0);
            expect(writer.writeBatch).toHaveBeenCalledTimes(1);
            await vi.advanceTimersByTimeAsync(9);
            expect(writer.writeBatch).toHaveBeenCalledTimes(1);
            await vi.advanceTimersByTimeAsync(1);
            expect(writer.writeBatch).toHaveBeenCalledTimes(2);
            expect(writer.writeBatch.mock.calls[1][0]).toEqual(documents);
            await vi.advanceTimersByTimeAsync(10);
            await rejection;

            expect(writer.writeBatch).toHaveBeenCalledTimes(2);
            expect(onProgress).not.toHaveBeenCalled();
        } finally {
            vi.useRealTimers();
        }
    });

    it.each(['throttle', undefined] as const)(
        'exhausts the retry limit for returned remaining documents without progress (errorType: %s)',
        async (errorType) => {
            const writer = new OutcomeStreamingWriter({ retry: { maxAttemptsWithoutProgress: 2 } });
            const documents = createDocuments(10);
            const onProgress = vi.fn<(processedCount: number, details?: string) => void>();
            writer.writeBatch.mockResolvedValue({
                result: { processedCount: 0, insertedCount: 0 },
                remaining: documents,
                errorType,
            });

            await expect(
                writer.streamDocuments(createDocumentStream(documents), config, { onProgress }),
            ).rejects.toThrow('Failed to complete operation after 2 attempts');

            expect(writer.writeBatch).toHaveBeenCalledTimes(2);
            expect(writer.writeBatch.mock.calls[1][0]).toBe(documents);
            expect(onProgress).not.toHaveBeenCalled();
        },
    );

    it('exhausts the retry limit for a returned outcome without progress, remaining documents or error type', async () => {
        const writer = new OutcomeStreamingWriter({ retry: { maxAttemptsWithoutProgress: 2 } });
        const documents = createDocuments(3);
        const onProgress = vi.fn<(processedCount: number, details?: string) => void>();
        writer.writeBatch.mockResolvedValue({ result: { processedCount: 0, insertedCount: 0 } });

        await expect(writer.streamDocuments(createDocumentStream(documents), config, { onProgress })).rejects.toThrow(
            'Failed to complete operation after 2 attempts',
        );

        expect(writer.writeBatch).toHaveBeenCalledTimes(2);
        expect(writer.writeBatch.mock.calls[1][0]).toEqual(documents);
        expect(onProgress).not.toHaveBeenCalled();
    });

    it('retries the unwritten suffix for a returned partial outcome without remaining documents or error type', async () => {
        const writer = new OutcomeStreamingWriter();
        const documents = createDocuments(10);
        const onProgress = vi.fn<(processedCount: number, details?: string) => void>();
        writer.writeBatch.mockResolvedValueOnce({ result: { processedCount: 4, insertedCount: 4 } });

        const result = await writer.streamDocuments(createDocumentStream(documents), config, { onProgress });

        expect(writer.writeBatch).toHaveBeenCalledTimes(2);
        expect(writer.writeBatch.mock.calls[1][0]).toEqual(documents.slice(4));
        expect(result).toMatchObject({ totalProcessed: 10, insertedCount: 10 });
        expect(onProgress.mock.calls.map(([count]) => count)).toEqual([4, 6]);
    });

    it('retries a returned network outcome without changing the batch mode or size', async () => {
        const writer = new OutcomeStreamingWriter();
        const documents = createDocuments(10);
        const initialBatchSize = writer.getCurrentBatchSize();
        writer.writeBatch.mockResolvedValueOnce({
            result: { processedCount: 0, insertedCount: 0 },
            remaining: documents,
            errorType: 'network',
        });
        writer.writeBatch.mockImplementationOnce((batch): Promise<StrategyBatchResult> => {
            expect(batch).toBe(documents);
            expect(writer.getCurrentMode()).toBe('fast');
            expect(writer.getCurrentBatchSize()).toBe(initialBatchSize);
            return Promise.resolve({ processedCount: batch.length, insertedCount: batch.length });
        });

        const result = await writer.streamDocuments(createDocumentStream(documents), config);

        expect(writer.writeBatch).toHaveBeenCalledTimes(2);
        expect(writer.getCurrentMode()).toBe('fast');
        expect(writer.extractPartialProgress).not.toHaveBeenCalled();
        expect(result).toMatchObject({ totalProcessed: 10, insertedCount: 10 });
    });

    it.each([{ remaining: undefined }, { remaining: [] }])(
        'accepts a successful returned outcome with remaining=$remaining',
        async ({ remaining }) => {
            const writer = new OutcomeStreamingWriter();
            const documents = createDocuments(10);
            writer.writeBatch.mockResolvedValueOnce({
                result: { processedCount: 10, insertedCount: 10 },
                remaining,
            });

            const result = await writer.streamDocuments(createDocumentStream(documents), config);

            expect(writer.writeBatch).toHaveBeenCalledTimes(1);
            expect(result).toMatchObject({ totalProcessed: 10, insertedCount: 10 });
        },
    );

    it('counts completed throttle progress once when no documents remain', async () => {
        const writer = new OutcomeStreamingWriter();
        const documents = createDocuments(10);
        const onProgress = vi.fn<(processedCount: number, details?: string) => void>();
        writer.writeBatch.mockResolvedValueOnce({
            result: { processedCount: 10, insertedCount: 10 },
            remaining: [],
            errorType: 'throttle',
        });

        const result = await writer.streamDocuments(createDocumentStream(documents), config, { onProgress });

        expect(writer.writeBatch).toHaveBeenCalledTimes(1);
        expect(result).toMatchObject({ totalProcessed: 10, insertedCount: 10 });
        expect(onProgress.mock.calls.map(([count]) => count)).toEqual([10]);
    });
});

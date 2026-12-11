/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type TaskLogger } from '@microsoft/vscode-ext-tasks';
import { describe, expect, it, vi } from 'vitest';
import { type DataTransferOptions, defaultDataTransferStrings } from './dataTransferHost.js';
import { BaseDocumentReader } from './readers/BaseDocumentReader.js';
import {
    ConflictResolutionStrategy,
    type DocumentDetails,
    type EnsureTargetExistsResult,
    type ErrorType,
    type PartialProgress,
    type StrategyBatchResult,
} from './types.js';
import { StreamingDocumentWriter } from './writers/StreamingDocumentWriter.js';

const document: DocumentDetails = { id: '1', documentContent: { _id: '1' } };
const config = { conflictResolutionStrategy: ConflictResolutionStrategy.Abort };

class TestReader extends BaseDocumentReader {
    constructor(options?: DataTransferOptions) {
        super('database', 'collection', options);
    }

    protected async *streamDocumentsFromDatabase(): AsyncIterable<DocumentDetails> {
        yield document;
    }

    protected async countDocumentsInDatabase(): Promise<number> {
        return 1;
    }
}

class TestWriter extends StreamingDocumentWriter {
    constructor(
        options?: DataTransferOptions,
        private readonly fail: boolean = false,
    ) {
        super('database', 'collection', options);
    }

    public async ensureTargetExists(): Promise<EnsureTargetExistsResult> {
        return { targetWasCreated: false };
    }

    protected async writeBatch(documents: DocumentDetails[]): Promise<StrategyBatchResult<unknown>> {
        if (this.fail) {
            throw new Error('test failure');
        }
        return { processedCount: documents.length, insertedCount: documents.length, abortedCount: 0 };
    }

    protected classifyError(): ErrorType {
        return 'other';
    }

    protected extractPartialProgress(): PartialProgress | undefined {
        return undefined;
    }
}

class AbortOnlyWriter extends TestWriter {
    public override readonly supportedConflictStrategies = [ConflictResolutionStrategy.Abort] as const;
}

describe('data transfer host injection', () => {
    it('sends writer, batch adapter and reader traces to the injected logger', async () => {
        const logger: TaskLogger = {
            appendLine: vi.fn(),
            trace: vi.fn(),
            debug: vi.fn(),
            info: vi.fn(),
            warn: vi.fn(),
            error: vi.fn(),
        };
        const reader = new TestReader({ logger });
        const writer = new TestWriter({ logger });

        await reader.countDocuments();
        await writer.streamDocuments(reader.streamDocuments(), config);

        expect(logger.trace).toHaveBeenCalledWith('[Reader] Counting documents in database.collection');
        expect(logger.trace).toHaveBeenCalledWith('[Reader] Document count result: 1 documents');
        expect(logger.trace).toHaveBeenCalledWith('[StreamingWriter] Starting document streaming with abort strategy');
        expect(logger.trace).toHaveBeenCalledWith(
            '[BatchSizeAdapter] Success: Growing batch size 500 → 600 (mode: fast, growth: 20.0%)',
        );
    });

    it('overrides a thrown writer error with partial strings', async () => {
        const writer = new TestWriter(
            { strings: { writeOperationFailed: (message: string): string => `Custom failure: ${message}` } },
            true,
        );

        await expect(writer.streamDocuments(new TestReader().streamDocuments(), config)).rejects.toThrow(
            'Custom failure: test failure',
        );
    });

    it('passes a partial progress string override to WriteStats and retains defaults', async () => {
        const options: DataTransferOptions = { strings: { inserted: (count: string): string => `Added ${count}` } };
        const writer = new TestWriter(options);
        const onProgress = vi.fn();

        await writer.streamDocuments(new TestReader().streamDocuments(), config, { onProgress });

        expect(onProgress).toHaveBeenCalledWith(1, 'Added 1');
        await expect(
            new TestWriter(options, true).streamDocuments(new TestReader().streamDocuments(), config),
        ).rejects.toThrow('Write operation failed: test failure');
    });

    it('provides default and injected unsupported conflict strategy strings', async () => {
        expect(defaultDataTransferStrings.unsupportedConflictStrategy('overwrite')).toBe(
            'Conflict resolution strategy "overwrite" is not supported by this writer',
        );

        await expect(
            new AbortOnlyWriter().streamDocuments(new TestReader().streamDocuments(), {
                conflictResolutionStrategy: ConflictResolutionStrategy.Skip,
            }),
        ).rejects.toThrow('Conflict resolution strategy "skip" is not supported by this writer');

        const writer = new AbortOnlyWriter({
            strings: {
                unsupportedConflictStrategy: (strategy: string): string => `Custom unsupported strategy: ${strategy}`,
            },
        });
        await expect(
            writer.streamDocuments(new TestReader().streamDocuments(), {
                conflictResolutionStrategy: ConflictResolutionStrategy.Skip,
            }),
        ).rejects.toThrow('Custom unsupported strategy: skip');
    });

    it('keeps default strings for explicitly undefined overrides', async () => {
        const options: DataTransferOptions = {
            strings: { inserted: undefined, unsupportedConflictStrategy: undefined, writeOperationFailed: undefined },
        };
        const defaultProgress = vi.fn();
        const onProgress = vi.fn();

        await new TestWriter().streamDocuments(new TestReader().streamDocuments(), config, {
            onProgress: defaultProgress,
        });
        await new TestWriter(options).streamDocuments(new TestReader(options).streamDocuments(), config, {
            onProgress,
        });

        expect(onProgress.mock.calls).toEqual(defaultProgress.mock.calls);
        await expect(
            new TestWriter(options, true).streamDocuments(new TestReader().streamDocuments(), config),
        ).rejects.toThrow('Write operation failed: test failure');
        await expect(
            new AbortOnlyWriter(options).streamDocuments(new TestReader(options).streamDocuments(), {
                conflictResolutionStrategy: ConflictResolutionStrategy.Skip,
            }),
        ).rejects.toThrow('Conflict resolution strategy "skip" is not supported by this writer');
    });
});

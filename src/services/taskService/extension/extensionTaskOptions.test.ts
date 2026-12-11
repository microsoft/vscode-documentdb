/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it, vi } from 'vitest';

import {
    Task,
    TaskState,
    type ResourceDefinition,
    type ResourceTrackingTask,
    type TaskTelemetryContext,
} from '@microsoft/vscode-ext-tasks';
import { createExtensionTaskOptions, extensionTaskTelemetryRunner } from './extensionTaskOptions';

interface RecordedCall {
    eventName: string;
    suppressDisplay: boolean;
    error?: unknown;
}

const { recordedCalls, latchReasons } = vi.hoisted(() => ({
    recordedCalls: [] as RecordedCall[],
    latchReasons: new Map<string, string>(),
}));

vi.mock('../../../documentdb/ClustersClient', () => ({
    ClustersClient: {
        getLatchReason: (clusterId: string): string | undefined => latchReasons.get(clusterId),
    },
}));

// Mirrors callWithTelemetryAndErrorHandling: records the failure, then resolves with undefined.
vi.mock('@microsoft/vscode-azext-utils', () => ({
    callWithTelemetryAndErrorHandling: vi.fn(
        async (
            eventName: string,
            callback: (
                context: TaskTelemetryContext & { errorHandling: { suppressDisplay: boolean } },
            ) => Promise<unknown>,
        ): Promise<unknown> => {
            const context = {
                telemetry: { properties: {}, measurements: {} },
                errorHandling: { suppressDisplay: false },
            };
            const call: RecordedCall = { eventName, suppressDisplay: false };
            recordedCalls.push(call);
            try {
                return await callback(context);
            } catch (error) {
                call.error = error;
                return undefined;
            } finally {
                call.suppressDisplay = context.errorHandling.suppressDisplay;
            }
        },
    ),
}));

vi.mock('../../../extensionVariables', () => ({ ext: {} }));
vi.mock('vscode', () => ({ l10n: { t: (key: string): string => key } }));

describe('extensionTaskTelemetryRunner', () => {
    it('suppresses the azext display for an initialization failure that still reaches telemetry', async () => {
        const error = new Error('Source collection not found');
        const work = vi.fn(async (): Promise<void> => {});
        class FailingInitTask extends Task {
            public readonly type = 'test';
            public readonly name = 'Test Task';

            constructor() {
                super({ telemetry: extensionTaskTelemetryRunner });
            }

            protected onInitialize(): Promise<void> {
                return Promise.reject(error);
            }

            protected doWork(): Promise<void> {
                return work();
            }
        }
        const task = new FailingInitTask();

        await task.start();

        expect(recordedCalls).toEqual([{ eventName: 'taskService.taskInitialization', suppressDisplay: true, error }]);
        expect(task.getStatus()).toMatchObject({ state: TaskState.Failed, error });
        expect(work).not.toHaveBeenCalled();
    });
});

describe('createExtensionTaskOptions resource admission', () => {
    class ResourceTask extends Task implements ResourceTrackingTask {
        public readonly type = 'test';
        public readonly name = 'Resource Task';

        constructor(private readonly resources: ResourceDefinition[]) {
            super(createExtensionTaskOptions());
        }

        public getUsedResources(): ResourceDefinition[] {
            return this.resources;
        }

        protected async doWork(): Promise<void> {}
    }

    it('refuses to start a task on a latched cluster with the latch reason', async () => {
        const task = new ResourceTask([{ databaseName: 'unscoped' }, { clusterId: 'latched-cluster' }]);
        latchReasons.set('latched-cluster', 'connectionRemoved');

        try {
            await expect(task.start()).rejects.toMatchObject({
                name: 'ConnectionUnavailableError',
                reason: 'connectionRemoved',
            });
            expect(task.getStatus().state).toBe(TaskState.Pending);
        } finally {
            latchReasons.clear();
        }
    });
});

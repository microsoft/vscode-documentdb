/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type ResourceDefinition } from './taskServiceResourceTracking.js';

export interface TaskLogger {
    appendLine(value: string): void;
    trace(message: string): void;
    debug(message: string): void;
    info(message: string): void;
    warn(message: string): void;
    error(message: string | Error): void;
}

export interface TaskTelemetryContext {
    telemetry: {
        // The object form structurally matches vscode's TelemetryTrustedValue<string>.
        properties: Record<string, string | { readonly value: string } | undefined>;
        measurements: Record<string, number | undefined>;
    };
}

export type TaskTelemetryRunner = <T>(
    eventName: string,
    callback: (context: TaskTelemetryContext) => Promise<T>,
) => Promise<T | undefined>;

export interface TaskStrings {
    taskCreated: string;
    cannotStartInState: (state: string) => string;
    initializingTask: string;
    stoppedDuringInitialization: string;
    taskFailed: string;
    taskRunning: string;
    failedToInitializeTask: string;
    stoppedWithMessage: (message: string) => string;
    taskStopped: string;
    taskCompletedSuccessfully: string;
    stoppingTask: string;
    taskAlreadyExists: (id: string) => string;
    taskNotFound: (id: string) => string;
}

export const defaultTaskStrings: TaskStrings = {
    taskCreated: 'Task created and ready to start',
    cannotStartInState: (state: string): string => `Cannot start task in state: ${state}`,
    initializingTask: 'Initializing task...',
    stoppedDuringInitialization: 'Task stopped during initialization',
    taskFailed: 'Task failed',
    taskRunning: 'Task is running',
    failedToInitializeTask: 'Failed to initialize task',
    stoppedWithMessage: (message: string): string => `Task stopped. ${message}`,
    taskStopped: 'Task stopped',
    taskCompletedSuccessfully: 'Task completed successfully',
    stoppingTask: 'Stopping task...',
    taskAlreadyExists: (id: string): string => `Task with ID ${id} already exists`,
    taskNotFound: (id: string): string => `Task with ID ${id} not found`,
};

/**
 * Merges partial string overrides into their defaults. An override that is explicitly `undefined`
 * keeps the default instead of replacing it.
 */
export function mergeStrings<T extends object>(defaults: T, overrides?: Partial<T>): T {
    const merged = { ...defaults };
    for (const [key, value] of Object.entries(overrides ?? {})) {
        if (value !== undefined) {
            (merged as Record<string, unknown>)[key] = value;
        }
    }
    return merged;
}

/**
 * Refuses resources the host cannot currently serve, such as a connection the user disconnected,
 * by throwing. Returning normally admits them. Must be synchronous.
 */
export type TaskResourceAdmission = (resources: readonly ResourceDefinition[]) => void;

export interface TaskOptions {
    logger?: TaskLogger;
    telemetry?: TaskTelemetryRunner;
    strings?: Partial<TaskStrings>;
    /**
     * Called by `Task.start()` with the task's used resources before it leaves Pending. A throw
     * rejects `start()` and leaves the task Pending.
     */
    admitResources?: TaskResourceAdmission;
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import { ClustersClient, type ConnectionBinding } from './ClustersClient';
import {
    getBindingLifetimeSignal,
    getRetiredBindingReason,
    isLatestRetirement,
    isRetiredConnectionBinding,
    retireConnectionBindings,
} from './connectionBindingRetirement';
import { runWithClient } from './runWithClient';

beforeEach((): void => {
    vi.clearAllMocks();
});

afterEach((): void => {
    vi.restoreAllMocks();
    vi.useRealTimers();
});

it('keeps same-account physical replacements in one lifetime and aborts it synchronously on session end', (): void => {
    const binding = { clusterId: 'lifetime-signal', fingerprint: 'same-account', generation: 1 };
    const replacement = { ...binding, generation: 2 };
    const signal = getBindingLifetimeSignal(binding);
    const abort = vi.fn((): void => {
        expect(getRetiredBindingReason(replacement)).toBe('sessionEnded');
        expect(isLatestRetirement(binding.clusterId, replacement.generation)).toBe(true);
        expect(getBindingLifetimeSignal({ ...binding, generation: 3 }).aborted).toBe(false);
    });
    signal.addEventListener('abort', abort);

    expect(getBindingLifetimeSignal(replacement)).toBe(signal);
    expect(isRetiredConnectionBinding(binding)).toBe(false);
    expect(signal.aborted).toBe(false);

    retireConnectionBindings(binding.clusterId, replacement.generation);

    expect(abort).toHaveBeenCalledOnce();
    expect(signal.aborted).toBe(true);
    expect(getBindingLifetimeSignal(binding).aborted).toBe(true);
    expect(getBindingLifetimeSignal(replacement).aborted).toBe(true);
    const fresh = getBindingLifetimeSignal({ ...binding, generation: 3 });
    expect(fresh).not.toBe(signal);
    expect(fresh.aborted).toBe(false);
});

it('keeps the cutoff monotonic without ending the fresh lifetime twice or reviving old bindings', (): void => {
    const binding = { clusterId: 'lifetime-cutoff', fingerprint: 'same-account', generation: 1 };
    retireConnectionBindings(binding.clusterId, 2);
    const freshSignal = getBindingLifetimeSignal({ ...binding, generation: 3 });
    const abort = vi.fn();
    freshSignal.addEventListener('abort', abort);
    retireConnectionBindings(binding.clusterId, 1);
    retireConnectionBindings(binding.clusterId, 2);
    expect(freshSignal.aborted).toBe(false);
    expect(abort).not.toHaveBeenCalled();
    expect(getRetiredBindingReason(binding)).toBe('sessionEnded');

    retireConnectionBindings(binding.clusterId, 4);
    expect(freshSignal.aborted).toBe(true);
    expect(abort).toHaveBeenCalledOnce();
    expect(getRetiredBindingReason({ ...binding, generation: 2 })).toBe('sessionEnded');
    expect(getRetiredBindingReason({ ...binding, generation: 3 })).toBe('sessionEnded');
    expect(isRetiredConnectionBinding({ ...binding, generation: 4 })).toBe(true);
    expect(getRetiredBindingReason({ ...binding, generation: 5 })).toBeUndefined();
});

it('checks latest retirement ownership without reviving signals or affecting the next lifetime', (): void => {
    const first = { clusterId: 'failed-removal-cutoff', fingerprint: 'same-account', generation: 1 };
    const firstSignal = getBindingLifetimeSignal(first);
    retireConnectionBindings(first.clusterId, 1);
    const second = { ...first, generation: 2 };
    const secondSignal = getBindingLifetimeSignal(second);
    retireConnectionBindings(first.clusterId, 2);
    const freshSignal = getBindingLifetimeSignal({ ...first, generation: 3 });

    expect(isLatestRetirement(first.clusterId, 2)).toBe(true);
    expect(getRetiredBindingReason(first)).toBe('sessionEnded');
    expect(getRetiredBindingReason(second)).toBe('sessionEnded');
    expect(firstSignal.aborted).toBe(true);
    expect(secondSignal.aborted).toBe(true);
    expect(getBindingLifetimeSignal(second).aborted).toBe(true);
    expect(freshSignal.aborted).toBe(false);
    expect(() => ClustersClient.assertBindingActive(second)).toThrow(
        expect.objectContaining({ reason: 'sessionEnded' }),
    );
    expect(isLatestRetirement(first.clusterId, 2)).toBe(true);
});

it('rejects ownership of a missing, wrong or superseded retirement generation', (): void => {
    const binding = { clusterId: 'superseded-removal-cutoff', fingerprint: 'same-account', generation: 2 };
    expect(isLatestRetirement(binding.clusterId, 2)).toBe(false);
    retireConnectionBindings(binding.clusterId, 2);
    expect(isLatestRetirement(binding.clusterId, 1)).toBe(false);
    expect(getRetiredBindingReason(binding)).toBe('sessionEnded');
    retireConnectionBindings(binding.clusterId, 3);
    expect(isLatestRetirement(binding.clusterId, 2)).toBe(false);
    expect(getRetiredBindingReason(binding)).toBe('sessionEnded');
    expect(getRetiredBindingReason({ ...binding, generation: 3 })).toBe('sessionEnded');
});

it('retires generation zero while leaving a new lifetime active', (): void => {
    const binding = { clusterId: 'generation-zero', fingerprint: 'same-account', generation: 0 };
    const signal = getBindingLifetimeSignal(binding);
    expect(getRetiredBindingReason(binding)).toBeUndefined();
    expect(signal.aborted).toBe(false);
    expect(isLatestRetirement(binding.clusterId, 0)).toBe(false);
    retireConnectionBindings(binding.clusterId, 0);
    expect(isLatestRetirement(binding.clusterId, 0)).toBe(true);
    expect(getRetiredBindingReason(binding)).toBe('sessionEnded');
    expect(signal.aborted).toBe(true);
    expect(getBindingLifetimeSignal({ ...binding, generation: 1 }).aborted).toBe(false);
});

it('checks retirement before a later hold, while live bindings obey the current hold', (): void => {
    const binding = { clusterId: 'lifetime-hold', fingerprint: 'same-account', generation: 1 };
    retireConnectionBindings(binding.clusterId, 1);
    vi.spyOn(ClustersClient, 'getLatchReason').mockReturnValue('credentialsRejected');
    expect(() => ClustersClient.assertBindingActive(binding)).toThrow(
        expect.objectContaining({ reason: 'sessionEnded' }),
    );
    expect(() => ClustersClient.assertBindingActive({ ...binding, generation: 2 })).toThrow(
        expect.objectContaining({ reason: 'credentialsRejected' }),
    );
});

it('rejects a client resolved across retirement before it can reach a driver operation', async (): Promise<void> => {
    const binding = { clusterId: 'lifetime-pending-resolution', fingerprint: 'same-account', generation: 1 };
    let release!: (client: ClustersClient) => void;
    const pending = new Promise<ClustersClient>((resolve) => {
        release = resolve;
    });
    const acquisition = vi
        .spyOn(ClustersClient as unknown as { acquireClient: () => Promise<ClustersClient> }, 'acquireClient')
        .mockReturnValue(pending);
    const effect = vi.fn();
    const operation = runWithClient(binding, effect);
    expect(acquisition).toHaveBeenCalledOnce();
    retireConnectionBindings(binding.clusterId, 1);
    release({ binding: { ...binding, generation: 2 } } as ClustersClient);
    await expect(operation).resolves.toEqual({ unavailable: { reason: 'sessionEnded' } });
    expect(effect).not.toHaveBeenCalled();
});

it('never acquires, polls the database or prompts for an ended binding; a fresh background operation works once', async (): Promise<void> => {
    vi.useFakeTimers();
    const binding: ConnectionBinding = {
        clusterId: 'lifetime-background',
        fingerprint: 'same-account',
        generation: 1,
    };
    const replacement = { binding: { ...binding, generation: 2 } } as ClustersClient;
    const acquisition = vi
        .spyOn(ClustersClient as unknown as { acquireClient: () => Promise<ClustersClient> }, 'acquireClient')
        .mockResolvedValue(replacement);
    const database = vi.fn(async (): Promise<void> => {});
    retireConnectionBindings(binding.clusterId, 1);
    const poll = vi.fn(async (): Promise<void> => {
        await runWithClient(binding, database, { background: true });
    });
    const timer = setInterval(() => void poll(), 100);
    try {
        await vi.advanceTimersByTimeAsync(500);
    } finally {
        clearInterval(timer);
    }
    expect(poll).toHaveBeenCalledTimes(5);
    expect(acquisition).not.toHaveBeenCalled();
    expect(database).not.toHaveBeenCalled();
    expect(vscode.window.showErrorMessage).not.toHaveBeenCalled();
    expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();

    await runWithClient(replacement.binding, database, { background: true });
    expect(acquisition).toHaveBeenCalledOnce();
    expect(database).toHaveBeenCalledExactlyOnceWith(replacement);
});

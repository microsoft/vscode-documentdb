/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import { ClustersClient, type ConnectionBinding } from './ClustersClient';
import {
    correctFailedRemovalRetirement,
    getBindingLifetimeSignal,
    getRetiredBindingReason,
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
    const abort = vi.fn();
    signal.addEventListener('abort', abort);

    expect(getBindingLifetimeSignal(replacement)).toBe(signal);
    expect(isRetiredConnectionBinding(binding)).toBe(false);
    expect(signal.aborted).toBe(false);

    retireConnectionBindings(binding.clusterId, replacement.generation, 'userDisconnected');

    expect(abort).toHaveBeenCalledOnce();
    expect(signal.aborted).toBe(true);
    expect(getBindingLifetimeSignal(binding).aborted).toBe(true);
    expect(getBindingLifetimeSignal(replacement).aborted).toBe(true);
    const fresh = getBindingLifetimeSignal({ ...binding, generation: 3 });
    expect(fresh).not.toBe(signal);
    expect(fresh.aborted).toBe(false);
});

it('preserves the first reason per ended range without lowering the cutoff or ending the fresh lifetime twice', (): void => {
    const binding = { clusterId: 'lifetime-reasons', fingerprint: 'same-account', generation: 1 };
    retireConnectionBindings(binding.clusterId, 2, 'userDisconnected');
    const freshSignal = getBindingLifetimeSignal({ ...binding, generation: 3 });
    retireConnectionBindings(binding.clusterId, 1, 'connectionRemoved');
    retireConnectionBindings(binding.clusterId, 2, 'credentialsChanged');
    expect(freshSignal.aborted).toBe(false);
    expect(getRetiredBindingReason(binding)).toBe('userDisconnected');

    retireConnectionBindings(binding.clusterId, 4, 'connectionRemoved');
    expect(freshSignal.aborted).toBe(true);
    expect(getRetiredBindingReason({ ...binding, generation: 2 })).toBe('userDisconnected');
    expect(getRetiredBindingReason({ ...binding, generation: 3 })).toBe('connectionRemoved');
    expect(isRetiredConnectionBinding({ ...binding, generation: 4 })).toBe(true);
    expect(getRetiredBindingReason({ ...binding, generation: 5 })).toBeUndefined();
});

it('corrects only the last failed removal without reviving signals or changing an earlier disconnected range', (): void => {
    const first = { clusterId: 'failed-removal-reasons', fingerprint: 'same-account', generation: 1 };
    const firstSignal = getBindingLifetimeSignal(first);
    retireConnectionBindings(first.clusterId, 1, 'userDisconnected');
    const second = { ...first, generation: 2 };
    const secondSignal = getBindingLifetimeSignal(second);
    retireConnectionBindings(first.clusterId, 2, 'connectionRemoved');
    const freshSignal = getBindingLifetimeSignal({ ...first, generation: 3 });

    expect(correctFailedRemovalRetirement(first.clusterId, 2)).toBe(true);
    expect(getRetiredBindingReason(first)).toBe('userDisconnected');
    expect(getRetiredBindingReason(second)).toBe('userDisconnected');
    expect(firstSignal.aborted).toBe(true);
    expect(secondSignal.aborted).toBe(true);
    expect(getBindingLifetimeSignal(second).aborted).toBe(true);
    expect(freshSignal.aborted).toBe(false);
    expect(() => ClustersClient.assertBindingActive(second)).toThrow(
        expect.objectContaining({ reason: 'userDisconnected' }),
    );
    expect(correctFailedRemovalRetirement(first.clusterId, 2)).toBe(true);
});

it('does not correct a missing, wrong or superseded removal generation', (): void => {
    const binding = { clusterId: 'superseded-removal-reasons', fingerprint: 'same-account', generation: 2 };
    expect(correctFailedRemovalRetirement(binding.clusterId, 2)).toBe(false);
    retireConnectionBindings(binding.clusterId, 2, 'connectionRemoved');
    expect(correctFailedRemovalRetirement(binding.clusterId, 1)).toBe(false);
    expect(getRetiredBindingReason(binding)).toBe('connectionRemoved');
    retireConnectionBindings(binding.clusterId, 3, 'connectionRemoved');
    expect(correctFailedRemovalRetirement(binding.clusterId, 2)).toBe(false);
    expect(getRetiredBindingReason(binding)).toBe('connectionRemoved');
    expect(getRetiredBindingReason({ ...binding, generation: 3 })).toBe('connectionRemoved');
});

it.each(['userDisconnected', 'credentialsChanged'] as const)(
    'accepts the matching last generation without changing a range ended for %s',
    (reason): void => {
        const binding = { clusterId: `non-removal-reasons-${reason}`, fingerprint: 'same-account', generation: 1 };
        retireConnectionBindings(binding.clusterId, 1, reason);
        expect(correctFailedRemovalRetirement(binding.clusterId, 1)).toBe(true);
        expect(getRetiredBindingReason(binding)).toBe(reason);
        expect(getBindingLifetimeSignal(binding).aborted).toBe(true);
    },
);

it('checks stored lifetime reasons before a later hold, while live bindings obey the current hold', (): void => {
    const binding = { clusterId: 'lifetime-hold', fingerprint: 'same-account', generation: 1 };
    retireConnectionBindings(binding.clusterId, 1, 'userDisconnected');
    vi.spyOn(ClustersClient, 'getLatchReason').mockReturnValue('credentialsRejected');
    expect(() => ClustersClient.assertBindingActive(binding)).toThrow(
        expect.objectContaining({ reason: 'userDisconnected' }),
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
    const acquisition = vi.spyOn(
        ClustersClient as unknown as { acquireClient: () => Promise<ClustersClient> },
        'acquireClient',
    ).mockReturnValue(pending);
    const effect = vi.fn();
    const operation = runWithClient(binding, effect);
    expect(acquisition).toHaveBeenCalledOnce();
    retireConnectionBindings(binding.clusterId, 1, 'connectionRemoved');
    release({ binding: { ...binding, generation: 2 } } as ClustersClient);
    await expect(operation).resolves.toEqual({ unavailable: { reason: 'connectionRemoved' } });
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
    const acquisition = vi.spyOn(
        ClustersClient as unknown as { acquireClient: () => Promise<ClustersClient> },
        'acquireClient',
    ).mockResolvedValue(replacement);
    const database = vi.fn(async (): Promise<void> => {});
    retireConnectionBindings(binding.clusterId, 1, 'userDisconnected');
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

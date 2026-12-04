/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type ConnectionBinding } from './ClustersClient';

interface BindingLifetime {
    retiredThrough: number;
    controller: AbortController;
}

const lifetimes = new Map<string, BindingLifetime>();
const endedSignal = AbortSignal.abort();

export function retireConnectionBindings(clusterId: string, generation: number): void {
    const lifetime: BindingLifetime = lifetimes.get(clusterId) ?? {
        retiredThrough: -1,
        controller: new AbortController(),
    };
    if (generation <= lifetime.retiredThrough) {
        return;
    }
    lifetime.retiredThrough = generation;
    const controller = lifetime.controller;
    lifetime.controller = new AbortController();
    lifetimes.set(clusterId, lifetime);
    controller.abort();
}

export function getRetiredBindingReason({ clusterId, generation }: ConnectionBinding): 'sessionEnded' | undefined {
    return generation <= (lifetimes.get(clusterId)?.retiredThrough ?? -1) ? 'sessionEnded' : undefined;
}

export function isLatestRetirement(clusterId: string, generation: number): boolean {
    return lifetimes.get(clusterId)?.retiredThrough === generation;
}

export function isRetiredConnectionBinding(binding: ConnectionBinding): boolean {
    return getRetiredBindingReason(binding) !== undefined;
}

export function getBindingLifetimeSignal(binding: ConnectionBinding): AbortSignal {
    if (isRetiredConnectionBinding(binding)) {
        return endedSignal;
    }
    let lifetime = lifetimes.get(binding.clusterId);
    if (!lifetime) {
        lifetime = { retiredThrough: -1, controller: new AbortController() };
        lifetimes.set(binding.clusterId, lifetime);
    }
    return lifetime.controller.signal;
}

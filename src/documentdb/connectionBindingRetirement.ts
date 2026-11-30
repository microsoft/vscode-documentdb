/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type ConnectionBinding } from './ClustersClient';

export type EndedLifetimeReason = 'userDisconnected' | 'connectionRemoved' | 'credentialsChanged';

interface BindingLifetime {
    readonly ended: { readonly generation: number; readonly reason: EndedLifetimeReason }[];
    controller: AbortController;
}

const lifetimes = new Map<string, BindingLifetime>();
const endedSignal = AbortSignal.abort();

export function retireConnectionBindings(
    clusterId: string,
    generation: number,
    reason: EndedLifetimeReason,
): void {
    const lifetime: BindingLifetime = lifetimes.get(clusterId) ?? { ended: [], controller: new AbortController() };
    if (generation <= (lifetime.ended.at(-1)?.generation ?? -1)) {
        return;
    }
    lifetime.ended.push({ generation, reason });
    const controller = lifetime.controller;
    lifetime.controller = new AbortController();
    lifetimes.set(clusterId, lifetime);
    controller.abort();
}

export function getRetiredBindingReason({
    clusterId,
    generation,
}: ConnectionBinding): EndedLifetimeReason | undefined {
    return lifetimes.get(clusterId)?.ended.find((range) => generation <= range.generation)?.reason;
}

export function correctFailedRemovalRetirement(clusterId: string, generation: number): boolean {
    const lifetime = lifetimes.get(clusterId);
    const last = lifetime?.ended.at(-1);
    if (!lifetime || !last || last.generation !== generation) {
        return false;
    }
    if (last.reason === 'connectionRemoved') {
        lifetime.ended[lifetime.ended.length - 1] = { generation, reason: 'userDisconnected' };
    }
    return true;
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
        lifetime = { ended: [], controller: new AbortController() };
        lifetimes.set(binding.clusterId, lifetime);
    }
    return lifetime.controller.signal;
}

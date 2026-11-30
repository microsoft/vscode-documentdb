/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { UserCancelledError } from '@microsoft/vscode-azext-utils';
import { afterEach, expect, it, vi } from 'vitest';
import { ClustersClient, type ConnectionBinding } from '../documentdb/ClustersClient';
import { retireConnectionBindings } from '../documentdb/connectionBindingRetirement';
import { runBoundNamespaceCommand } from './runBoundNamespaceCommand';

interface Deferred<T> {
    readonly promise: Promise<T>;
    resolve(value: T): void;
}

interface CreateClientFixture {
    readonly client: ClustersClient;
    readonly createDatabase: ClustersClient['createDatabase'];
    readonly createCollection: ClustersClient['createCollection'];
    readonly dropDatabase: ClustersClient['dropDatabase'];
}

interface CreateEffect {
    readonly name: string;
    readonly method: 'createDatabase' | 'createCollection';
    readonly run: (client: ClustersClient) => Promise<unknown>;
}

const createEffects: readonly CreateEffect[] = [
    {
        name: 'database',
        method: 'createDatabase',
        run: async (client) => client.createDatabase('database'),
    },
    {
        name: 'collection',
        method: 'createCollection',
        run: async (client) => client.createCollection('database', 'collection'),
    },
];

let clusterSequence = 0;

function deferred<T>(): Deferred<T> {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((resolvePromise): void => {
        resolve = resolvePromise;
    });
    return { promise, resolve };
}

function createBinding(): ConnectionBinding {
    return {
        clusterId: `run-bound-namespace-${++clusterSequence}`,
        fingerprint: 'original',
        generation: 0,
    };
}

function createClient(binding: ConnectionBinding): CreateClientFixture {
    const createDatabase = vi.fn<ClustersClient['createDatabase']>().mockResolvedValue(undefined);
    const createCollection = vi
        .fn<ClustersClient['createCollection']>()
        .mockResolvedValue({} as Awaited<ReturnType<ClustersClient['createCollection']>>);
    const dropDatabase = vi.fn<ClustersClient['dropDatabase']>().mockResolvedValue(true);
    return {
        client: {
            binding,
            generation: binding.generation,
            fingerprint: binding.fingerprint,
            createDatabase,
            createCollection,
            dropDatabase,
        } as unknown as ClustersClient,
        createDatabase,
        createCollection,
        dropDatabase,
    };
}

afterEach((): void => {
    vi.restoreAllMocks();
});

it.each(createEffects)('does not create a $name after its binding lifetime ends during resolution', async (effect) => {
    const binding = createBinding();
    const replacement = createClient({ ...binding, generation: binding.generation + 1 });
    const resolution = deferred<ClustersClient>();
    vi.spyOn(ClustersClient, 'resolveBoundClient').mockReturnValue(resolution.promise);
    ClustersClient._clients.set(binding.clusterId, replacement.client);

    const pending = runBoundNamespaceCommand(binding.clusterId, binding, effect.run);
    expect(replacement[effect.method]).not.toHaveBeenCalled();

    retireConnectionBindings(binding.clusterId, binding.generation, 'credentialsChanged');
    resolution.resolve(replacement.client);

    await expect(pending).rejects.toMatchObject({ reason: 'credentialsChanged' });
    expect(ClustersClient.resolveBoundClient).toHaveBeenCalledOnce();
    expect(replacement[effect.method]).not.toHaveBeenCalled();
    expect(ClustersClient.getExistingClient(binding.clusterId)).toBe(replacement.client);
    ClustersClient._clients.delete(binding.clusterId);
});

it.each(createEffects)('does not create a $name when a current latch starts during resolution', async (effect) => {
    const binding = createBinding();
    const replacement = createClient({ ...binding, generation: binding.generation + 1 });
    const resolution = deferred<ClustersClient>();
    vi.spyOn(ClustersClient, 'resolveBoundClient').mockReturnValue(resolution.promise);

    const pending = runBoundNamespaceCommand(binding.clusterId, binding, effect.run);
    ClustersClient.latch(binding.clusterId, 'credentialsUpdating');
    resolution.resolve(replacement.client);

    try {
        await expect(pending).rejects.toMatchObject({ reason: 'credentialsUpdating' });
        expect(ClustersClient.resolveBoundClient).toHaveBeenCalledOnce();
        expect(replacement[effect.method]).not.toHaveBeenCalled();
    } finally {
        ClustersClient.unlatch(binding.clusterId);
    }
});

it.each(createEffects)('does not revive a retired $name binding when its teardown latch clears', async (effect) => {
    const binding = createBinding();
    const replacement = createClient({ ...binding, generation: binding.generation + 1 });
    const resolution = deferred<ClustersClient>();
    vi.spyOn(ClustersClient, 'resolveBoundClient').mockReturnValue(resolution.promise);
    ClustersClient._clients.set(binding.clusterId, replacement.client);

    const pending = runBoundNamespaceCommand(binding.clusterId, binding, effect.run);
    ClustersClient.latch(binding.clusterId, 'credentialsChanged');
    retireConnectionBindings(binding.clusterId, binding.generation, 'credentialsChanged');
    ClustersClient.unlatch(binding.clusterId);
    resolution.resolve(replacement.client);

    await expect(pending).rejects.toMatchObject({ reason: 'credentialsChanged' });
    expect(ClustersClient.resolveBoundClient).toHaveBeenCalledOnce();
    expect(replacement[effect.method]).not.toHaveBeenCalled();
    expect(ClustersClient.getExistingClient(binding.clusterId)).toBe(replacement.client);
    ClustersClient._clients.delete(binding.clusterId);
});

it.each(createEffects)(
    'creates a $name once when the resolved client is a live same-identity replacement',
    async (effect) => {
        const binding = createBinding();
        const replacement = createClient({ ...binding, generation: binding.generation + 1 });
        const resolution = deferred<ClustersClient>();
        vi.spyOn(ClustersClient, 'resolveBoundClient').mockReturnValue(resolution.promise);

        const pending = runBoundNamespaceCommand(binding.clusterId, binding, effect.run);
        resolution.resolve(replacement.client);
        await pending;

        expect(ClustersClient.resolveBoundClient).toHaveBeenCalledOnce();
        expect(replacement[effect.method]).toHaveBeenCalledOnce();
    },
);

it('preserves stale delete-confirmation cancellation while resolution is pending', async (): Promise<void> => {
    const binding = createBinding();
    const client = createClient(binding);
    const resolution = deferred<ClustersClient>();
    vi.spyOn(ClustersClient, 'resolveBoundClient').mockReturnValue(resolution.promise);
    const confirmationEpoch = ClustersClient.getEpoch(binding.clusterId);

    const pending = runBoundNamespaceCommand(
        binding.clusterId,
        binding,
        async (resolved) => resolved.dropDatabase('database'),
        confirmationEpoch,
    );
    ClustersClient.invalidate(binding.clusterId);
    resolution.resolve(client.client);

    await expect(pending).rejects.toBeInstanceOf(UserCancelledError);
    expect(ClustersClient.resolveBoundClient).toHaveBeenCalledOnce();
    expect(client.dropDatabase).not.toHaveBeenCalled();
});

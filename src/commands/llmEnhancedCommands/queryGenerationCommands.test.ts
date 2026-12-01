/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createTestActionContext, UserCancelledError, type IActionContext } from '@microsoft/vscode-azext-utils';
import { type Document } from 'mongodb';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type * as vscodeModule from 'vscode';
import { ClustersClient, type ConnectionBinding } from '../../documentdb/ClustersClient';
import { getBindingLifetimeSignal, retireConnectionBindings } from '../../documentdb/connectionBindingRetirement';
import { ConnectionUnavailableError } from '../../documentdb/ConnectionUnavailableError';
import { CopilotService } from '../../services/copilotService';
import { PromptTemplateService } from '../../services/promptTemplateService';
import { generateQuery, QueryGenerationType, type QueryGenerationContext } from './queryGenerationCommands';

vi.mock('../../extensionVariables', () => ({
    ext: { outputChannel: { trace: vi.fn() } },
}));
vi.mock('../../services/copilotService', () => ({
    CopilotService: { isAvailable: vi.fn(), sendMessage: vi.fn() },
}));
vi.mock('../../services/promptTemplateService', () => ({
    PromptTemplateService: { getQueryGenerationPromptTemplate: vi.fn() },
}));
vi.mock('vscode', async (importOriginal) => ({
    ...(await importOriginal<typeof vscodeModule>()),
    LanguageModelChatMessage: { User: vi.fn((content: string) => ({ role: 1, content })) },
}));

interface Deferred<T> {
    readonly promise: Promise<T>;
    resolve(value: T): void;
}

function deferred<T>(): Deferred<T> {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((complete): void => {
        resolve = complete;
    });
    return { promise, resolve };
}

let sequence = 0;
let context: IActionContext;
let binding: ConnectionBinding;
let queryContext: QueryGenerationContext;
let sampleDocuments: ReturnType<typeof vi.fn<ClustersClient['getSampleDocuments']>>;
let listCollections: ReturnType<typeof vi.fn<ClustersClient['listCollections']>>;
let client: ClustersClient;

beforeEach(async (): Promise<void> => {
    vi.resetAllMocks();
    context = await createTestActionContext();
    binding = { clusterId: `query-generation-${++sequence}`, fingerprint: 'original', generation: 1 };
    queryContext = {
        binding,
        signal: getBindingLifetimeSignal(binding),
        databaseName: 'database',
        collectionName: 'collection',
        naturalLanguageQuery: 'Find active records',
        generationType: QueryGenerationType.SingleCollection,
    };
    sampleDocuments = vi.fn<ClustersClient['getSampleDocuments']>().mockResolvedValue([{ active: true }]);
    listCollections = vi
        .fn<ClustersClient['listCollections']>()
        .mockResolvedValue([{ name: 'first' }, { name: 'second' }]);
    client = { binding, getSampleDocuments: sampleDocuments, listCollections } as unknown as ClustersClient;
    vi.spyOn(ClustersClient, 'getBinding').mockReturnValue(binding);
    vi.spyOn(ClustersClient, 'getEpoch').mockReturnValue(1);
    vi.spyOn(ClustersClient, 'resolveBoundClient').mockResolvedValue(client);
    vi.spyOn(ClustersClient, 'reportFailure').mockReturnValue(undefined);
    vi.mocked(CopilotService.isAvailable).mockResolvedValue(true);
    vi.mocked(CopilotService.sendMessage).mockResolvedValue({
        text: JSON.stringify({ explanation: 'Generated', command: { filter: '{"active":true}' } }),
        durationMs: 1,
        modelId: 'fake-model',
        modelFamily: 'fake-family',
        modelDisplayName: 'Fake model',
        modelVersion: '1',
    });
    vi.mocked(PromptTemplateService.getQueryGenerationPromptTemplate).mockResolvedValue('Fake prompt');
});

afterEach((): void => {
    vi.restoreAllMocks();
});

it.each(['userDisconnected', 'credentialsChanged', 'connectionRemoved'] as const)(
    'does not sample a replacement after %s during availability',
    async (reason): Promise<void> => {
        const availability = deferred<boolean>();
        vi.mocked(CopilotService.isAvailable).mockReturnValueOnce(availability.promise);
        const pending = generateQuery(context, queryContext);
        expect(CopilotService.isAvailable).toHaveBeenCalledOnce();
        retireConnectionBindings(binding.clusterId, binding.generation, reason);
        vi.mocked(ClustersClient.getBinding).mockReturnValue({ ...binding, fingerprint: 'replacement', generation: 2 });
        availability.resolve(true);

        await expect(pending).rejects.toBeInstanceOf(UserCancelledError);
        expect(ClustersClient.resolveBoundClient).not.toHaveBeenCalled();
        expect(sampleDocuments).not.toHaveBeenCalled();
        expect(CopilotService.sendMessage).not.toHaveBeenCalled();
    },
);

it('preserves request cancellation during availability without sampling', async (): Promise<void> => {
    const availability = deferred<boolean>();
    const controller = new AbortController();
    vi.mocked(CopilotService.isAvailable).mockReturnValueOnce(availability.promise);
    const pending = generateQuery(context, { ...queryContext, signal: controller.signal });
    controller.abort();
    availability.resolve(true);

    await expect(pending).rejects.toBeInstanceOf(UserCancelledError);
    expect(sampleDocuments).not.toHaveBeenCalled();
    expect(CopilotService.sendMessage).not.toHaveBeenCalled();
});

it('recovers an unretired same-identity binding with no cached client', async (): Promise<void> => {
    const recoveredBinding = { ...binding, generation: 2 };
    const recoveredSamples = vi.fn<ClustersClient['getSampleDocuments']>().mockResolvedValue([{ active: true }]);
    let currentBinding: ConnectionBinding | undefined;
    vi.mocked(ClustersClient.getBinding).mockImplementation(() => currentBinding);
    vi.mocked(ClustersClient.resolveBoundClient).mockImplementationOnce(async () => {
        currentBinding = recoveredBinding;
        return {
            binding: recoveredBinding,
            getSampleDocuments: recoveredSamples,
        } as unknown as ClustersClient;
    });

    await expect(generateQuery(context, queryContext)).resolves.toMatchObject({ explanation: 'Generated' });
    expect(ClustersClient.resolveBoundClient).toHaveBeenCalledExactlyOnceWith(binding, {
        trigger: 'collectionView',
    });
    expect(recoveredSamples).toHaveBeenCalledExactlyOnceWith('database', 'collection', 10);
    expect(CopilotService.sendMessage).toHaveBeenCalledOnce();
});

it('does not resolve or sample for a pre-aborted request with no cached client', async (): Promise<void> => {
    const controller = new AbortController();
    controller.abort();
    vi.mocked(ClustersClient.getBinding).mockReturnValue(undefined);

    await expect(generateQuery(context, { ...queryContext, signal: controller.signal })).rejects.toBeInstanceOf(
        UserCancelledError,
    );
    expect(ClustersClient.resolveBoundClient).not.toHaveBeenCalled();
    expect(sampleDocuments).not.toHaveBeenCalled();
    expect(CopilotService.sendMessage).not.toHaveBeenCalled();
});

it('does not sample or send for a retired binding with no cached client', async (): Promise<void> => {
    vi.mocked(ClustersClient.getBinding).mockReturnValue(undefined);
    retireConnectionBindings(binding.clusterId, binding.generation, 'userDisconnected');

    await expect(generateQuery(context, queryContext)).rejects.toBeInstanceOf(UserCancelledError);
    expect(sampleDocuments).not.toHaveBeenCalled();
    expect(CopilotService.sendMessage).not.toHaveBeenCalled();
});

it('does not sample or send when recovery resolves to a different identity', async (): Promise<void> => {
    vi.mocked(ClustersClient.getBinding).mockReturnValue(undefined);
    vi.mocked(ClustersClient.resolveBoundClient).mockRejectedValueOnce(
        new ConnectionUnavailableError('identityChanged'),
    );

    await expect(generateQuery(context, queryContext)).rejects.toMatchObject({ reason: 'identityChanged' });
    expect(ClustersClient.resolveBoundClient).toHaveBeenCalledExactlyOnceWith(binding, {
        trigger: 'collectionView',
    });
    expect(sampleDocuments).not.toHaveBeenCalled();
    expect(CopilotService.sendMessage).not.toHaveBeenCalled();
});

it('samples and sends once after same-account physical replacement during availability', async (): Promise<void> => {
    const availability = deferred<boolean>();
    vi.mocked(CopilotService.isAvailable).mockReturnValueOnce(availability.promise);
    const pending = generateQuery(context, queryContext);
    const replacementBinding = { ...binding, generation: 2 };
    const replacementSamples = vi.fn<ClustersClient['getSampleDocuments']>().mockResolvedValue([{ active: true }]);
    vi.mocked(ClustersClient.getBinding).mockReturnValue(replacementBinding);
    vi.mocked(ClustersClient.getEpoch).mockReturnValue(2);
    vi.mocked(ClustersClient.resolveBoundClient).mockResolvedValue({
        binding: replacementBinding,
        getSampleDocuments: replacementSamples,
    } as unknown as ClustersClient);
    availability.resolve(true);

    await expect(pending).resolves.toMatchObject({ explanation: 'Generated' });
    expect(sampleDocuments).not.toHaveBeenCalled();
    expect(replacementSamples).toHaveBeenCalledExactlyOnceWith('database', 'collection', 10);
    expect(ClustersClient.resolveBoundClient).toHaveBeenCalledWith(binding, { trigger: 'collectionView' });
    expect(CopilotService.sendMessage).toHaveBeenCalledOnce();
    expect(CopilotService.sendMessage).toHaveBeenCalledWith(expect.any(Array), {
        featureSource: 'queryGeneration',
        signal: queryContext.signal,
    });
});

it('does not start the second collection sample after invalidation during the first', async (): Promise<void> => {
    const firstSample = deferred<Document[]>();
    sampleDocuments.mockReturnValueOnce(firstSample.promise);
    const pending = generateQuery(context, { ...queryContext, generationType: QueryGenerationType.CrossCollection });
    await vi.waitFor(() => expect(sampleDocuments).toHaveBeenCalledExactlyOnceWith('database', 'first', 3));
    vi.mocked(ClustersClient.getEpoch).mockReturnValue(2);
    firstSample.resolve([{ active: true }]);

    await expect(pending).rejects.toBeInstanceOf(UserCancelledError);
    expect(sampleDocuments).toHaveBeenCalledOnce();
    expect(CopilotService.sendMessage).not.toHaveBeenCalled();
});

it('does not sample after retirement during collection listing', async (): Promise<void> => {
    const listing = deferred<Awaited<ReturnType<ClustersClient['listCollections']>>>();
    listCollections.mockReturnValueOnce(listing.promise);
    const pending = generateQuery(context, { ...queryContext, generationType: QueryGenerationType.CrossCollection });
    await vi.waitFor(() => expect(listCollections).toHaveBeenCalledOnce());
    retireConnectionBindings(binding.clusterId, binding.generation, 'userDisconnected');
    listing.resolve([{ name: 'first' }]);

    await expect(pending).rejects.toBeInstanceOf(UserCancelledError);
    expect(sampleDocuments).not.toHaveBeenCalled();
    expect(CopilotService.sendMessage).not.toHaveBeenCalled();
});

it('does not send after retirement during prompt preparation', async (): Promise<void> => {
    const template = deferred<string>();
    vi.mocked(PromptTemplateService.getQueryGenerationPromptTemplate).mockReturnValueOnce(template.promise);
    const pending = generateQuery(context, queryContext);
    await vi.waitFor(() => expect(PromptTemplateService.getQueryGenerationPromptTemplate).toHaveBeenCalledOnce());
    retireConnectionBindings(binding.clusterId, binding.generation, 'credentialsChanged');
    template.resolve('Fake prompt');

    await expect(pending).rejects.toBeInstanceOf(UserCancelledError);
    expect(sampleDocuments).toHaveBeenCalledOnce();
    expect(CopilotService.sendMessage).not.toHaveBeenCalled();
});

it('returns a successful model response after same-account repair advances the epoch', async (): Promise<void> => {
    const modelResponse = deferred<Awaited<ReturnType<typeof CopilotService.sendMessage>>>();
    vi.mocked(CopilotService.sendMessage).mockReturnValueOnce(modelResponse.promise);
    const pending = generateQuery(context, queryContext);
    await vi.waitFor(() => expect(CopilotService.sendMessage).toHaveBeenCalledOnce());
    vi.mocked(ClustersClient.getBinding).mockReturnValue({ ...binding, generation: 2 });
    vi.mocked(ClustersClient.getEpoch).mockReturnValue(2);
    modelResponse.resolve({
        text: JSON.stringify({ explanation: 'Generated after repair', command: { filter: '{"active":true}' } }),
        durationMs: 1,
        modelId: 'fake-model',
        modelFamily: 'fake-family',
        modelDisplayName: 'Fake model',
        modelVersion: '1',
    });

    await expect(pending).resolves.toMatchObject({
        generatedQuery: JSON.stringify({ filter: '{"active":true}' }, null, 2),
        explanation: 'Generated after repair',
    });
    expect(sampleDocuments).toHaveBeenCalledOnce();
    expect(CopilotService.sendMessage).toHaveBeenCalledOnce();
});

it('cancels a model response after retirement even when the fake model ignores abort', async (): Promise<void> => {
    const modelResponse = deferred<Awaited<ReturnType<typeof CopilotService.sendMessage>>>();
    vi.mocked(CopilotService.sendMessage).mockReturnValueOnce(modelResponse.promise);
    const pending = generateQuery(context, queryContext);
    await vi.waitFor(() => expect(CopilotService.sendMessage).toHaveBeenCalledOnce());
    retireConnectionBindings(binding.clusterId, binding.generation, 'userDisconnected');
    vi.mocked(ClustersClient.getBinding).mockReturnValue({ ...binding, generation: 2 });
    vi.mocked(ClustersClient.getEpoch).mockReturnValue(2);
    expect(vi.mocked(CopilotService.sendMessage).mock.calls[0][1]?.signal?.aborted).toBe(true);
    modelResponse.resolve({
        text: JSON.stringify({ explanation: 'Late response', command: { filter: '{"active":true}' } }),
        durationMs: 1,
        modelId: 'fake-model',
        modelFamily: 'fake-family',
        modelDisplayName: 'Fake model',
        modelVersion: '1',
    });

    await expect(pending).rejects.toBeInstanceOf(UserCancelledError);
    await expect(pending).rejects.toHaveProperty('stepName', 'staleBoundViewOperation');
    expect(sampleDocuments).toHaveBeenCalledOnce();
    expect(CopilotService.sendMessage).toHaveBeenCalledOnce();
});

it('preserves a schema sampling failure as the cause', async (): Promise<void> => {
    const cause = new Error('Synthetic sampling failure');
    sampleDocuments.mockRejectedValueOnce(cause);

    await expect(generateQuery(context, queryContext)).rejects.toMatchObject({
        message: expect.stringContaining('Failed to gather schema information'),
        cause,
    });
    expect(ClustersClient.reportFailure).toHaveBeenCalledWith(binding, expect.objectContaining({ cause }));
    expect(CopilotService.sendMessage).not.toHaveBeenCalled();
});

it.each([new UserCancelledError('Synthetic cancellation'), new ConnectionUnavailableError('credentialsUpdating')])(
    'rethrows terminal sampling errors unchanged: $name',
    async (error): Promise<void> => {
        sampleDocuments.mockRejectedValueOnce(error);

        await expect(generateQuery(context, queryContext)).rejects.toBe(error);
        expect(CopilotService.sendMessage).not.toHaveBeenCalled();
    },
);

it('samples both collections and sends one request in normal cross-collection generation', async (): Promise<void> => {
    await expect(
        generateQuery(context, { ...queryContext, generationType: QueryGenerationType.CrossCollection }),
    ).resolves.toMatchObject({ explanation: 'Generated' });

    expect(listCollections).toHaveBeenCalledExactlyOnceWith('database');
    expect(sampleDocuments.mock.calls).toEqual([
        ['database', 'first', 3],
        ['database', 'second', 3],
    ]);
    expect(CopilotService.sendMessage).toHaveBeenCalledOnce();
});

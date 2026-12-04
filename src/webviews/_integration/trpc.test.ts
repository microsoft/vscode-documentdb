/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { UserCancelledError, type IActionContext } from '@microsoft/vscode-azext-utils';
import { TRPCError } from '@trpc/server';
import { MongoServerError } from 'mongodb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { describeUnavailableConnection } from './describeUnavailableConnection';
import { createCallerFactory, publicProcedureWithTelemetry, router } from './trpc';

const recordedContexts = vi.hoisted((): IActionContext[] => []);

vi.mock('vscode', async (importOriginal) => {
    const actual = await importOriginal<Record<string, unknown>>();
    // `parseError` needs `CancellationError`, which the shared mock does not provide.
    class CancellationError extends Error {}
    return { ...actual, CancellationError, default: { ...(actual.default as object), CancellationError } };
});

vi.mock('@microsoft/vscode-azext-utils', async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    callWithTelemetryAndErrorHandling: async <T>(
        _eventId: string,
        callback: (context: IActionContext) => Promise<T>,
    ): Promise<T> => {
        const context: IActionContext = {
            telemetry: { properties: { result: 'Succeeded' }, measurements: {} },
            errorHandling: { issueProperties: {} },
            valuesToMask: [],
            ui: {} as IActionContext['ui'],
        };
        recordedContexts.push(context);
        return callback(context);
    },
}));

beforeEach(() => {
    recordedContexts.length = 0;
});

describe('destination RPC attribution', () => {
    const testRouter = router({
        load: publicProcedureWithTelemetry.query(() => 'loaded'),
        fail: publicProcedureWithTelemetry.query(() => {
            throw new Error('load failed');
        }),
    });

    it('carries the originating URL source and attempt through actual RPC middleware', async (): Promise<void> => {
        const caller = createCallerFactory(testRouter)({
            deepLinkCorrelationId: 'url-attempt',
            deepLinkSource: 'docs',
        });
        expect(await caller.load()).toBe('loaded');
        await expect(caller.fail()).rejects.toThrow('load failed');
        expect(recordedContexts).toHaveLength(2);
        for (const context of recordedContexts) {
            expect(context.telemetry.properties).toMatchObject({
                deepLinkCorrelationId: 'url-attempt',
                deepLinkSource: 'docs',
                activationSource: 'deepLink',
            });
        }
        expect(recordedContexts[1].telemetry.properties.result).toBe('Failed');
    });

    it('does not attribute ordinary webviews to URL handling', async (): Promise<void> => {
        await createCallerFactory(testRouter)({}).load();
        expect(recordedContexts[0].telemetry.properties.activationSource).toBeUndefined();
        expect(recordedContexts[0].telemetry.properties.deepLinkCorrelationId).toBeUndefined();
    });
});

const unavailableResponse = {
    unavailable: {
        reason: 'credentialsRejected',
        title: 'Reconnect',
        detail: 'The saved credentials were rejected.',
    },
} as const;
const ordinaryResponse = { value: 'loaded' } as const;
const endedResponse = describeUnavailableConnection('sessionEnded');
const malformedUnavailableResponse = {
    unavailable: {
        reason: 'tokenExpired',
        title: 'Reconnect',
        detail: 'The connection token expired.',
    },
} as const;

const testRouter = router({
    dismissed: publicProcedureWithTelemetry.mutation((): never => {
        throw new UserCancelledError();
    }),
    broken: publicProcedureWithTelemetry.mutation((): never => {
        throw new Error('broken');
    }),
    duplicate: publicProcedureWithTelemetry.mutation((): never => {
        throw new Error('private-key duplicate', {
            cause: new MongoServerError({ message: 'E11000 private-value', code: 11000 }),
        });
    }),
    rejected: publicProcedureWithTelemetry.mutation((): never => {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'rejected' });
    }),
    unavailable: publicProcedureWithTelemetry.query(() => unavailableResponse),
    ended: publicProcedureWithTelemetry.query(() => endedResponse),
    ordinary: publicProcedureWithTelemetry.query(() => ordinaryResponse),
    malformedUnavailable: publicProcedureWithTelemetry.query(() => malformedUnavailableResponse),
});

const createCaller = createCallerFactory(testRouter);

function caller(): ReturnType<typeof createCaller> {
    return createCaller({});
}

describe('publicProcedureWithTelemetry', (): void => {
    it('records a procedure that throws UserCancelledError as Canceled, without error fields', async (): Promise<void> => {
        await expect(caller().dismissed()).rejects.toMatchObject({ cause: expect.any(UserCancelledError) });
        expect(recordedContexts).toHaveLength(1);
        expect(recordedContexts[0].telemetry.properties.result).toBe('Canceled');
        expect(recordedContexts[0].telemetry.properties.error).toBeUndefined();
        expect(recordedContexts[0].telemetry.properties.errorMessage).toBeUndefined();
    });

    it('still records other thrown errors as Failed', async (): Promise<void> => {
        await expect(caller().broken()).rejects.toBeDefined();
        expect(recordedContexts[0].telemetry.properties.result).toBe('Failed');
        expect(recordedContexts[0].telemetry.properties.errorMessage).toBe('broken');
        expect(recordedContexts[0].telemetry.properties.causeType).toBe('Error');
    });

    it('records the innermost cause type, not the tRPC code, under a name whole-error masking keeps', async (): Promise<void> => {
        await expect(caller().duplicate()).rejects.toBeDefined();
        const properties = recordedContexts[0].telemetry.properties;
        expect(properties.error).toBe('INTERNAL_SERVER_ERROR');
        expect(properties.causeType).toBe('11000');
        expect(/(error|exception)/i.test('causeType')).toBe(false);
        expect(properties.causeType).not.toContain('private');
    });

    it('omits causeType when the failure has no cause', async (): Promise<void> => {
        await expect(caller().rejected()).rejects.toBeDefined();
        expect(recordedContexts[0].telemetry.properties.result).toBe('Failed');
        expect(recordedContexts[0].telemetry.properties.causeType).toBeUndefined();
    });

    it('records the bounded reason from an unavailable response without changing the RPC result', async (): Promise<void> => {
        await expect(caller().unavailable()).resolves.toBe(unavailableResponse);
        expect(recordedContexts).toHaveLength(1);
        expect(recordedContexts[0].telemetry.properties).toMatchObject({
            result: 'Succeeded',
            unavailableReason: 'credentialsRejected',
        });
    });

    it('records sessionEnded through the existing safe reason pipeline without adding error fields', async (): Promise<void> => {
        await expect(caller().ended()).resolves.toBe(endedResponse);
        expect(recordedContexts).toHaveLength(1);
        expect(recordedContexts[0].telemetry.properties).toEqual({
            result: 'Succeeded',
            unavailableReason: 'sessionEnded',
        });
    });

    it.each([
        ['ordinary', ordinaryResponse],
        ['malformed unavailable', malformedUnavailableResponse],
    ] as const)('does not add unavailableReason for an %s response', async (procedure, expected): Promise<void> => {
        const result = procedure === 'ordinary' ? await caller().ordinary() : await caller().malformedUnavailable();
        expect(result).toBe(expected);
        expect(recordedContexts).toHaveLength(1);
        expect(recordedContexts[0].telemetry.properties.unavailableReason).toBeUndefined();
    });
});

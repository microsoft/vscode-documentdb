/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import { act, useEffect, type JSX } from 'react';
import { createRoot, type Root } from 'react-dom/client'; // eslint-disable-line import/no-internal-modules
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { type ConnectionUnavailableDetails } from '../_integration/connectionUnavailable';
import { describeUnavailableConnection } from '../_integration/describeUnavailableConnection';
import { useBoundViewRecovery } from './useBoundViewRecovery';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Deferred {
    readonly promise: Promise<void>;
    resolve(): void;
    reject(reason: unknown): void;
}

function deferred(): Deferred {
    let resolve!: () => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<void>((complete, fail) => {
        resolve = complete;
        reject = fail;
    });
    return { promise, resolve, reject };
}

const close = vi.fn<() => Promise<unknown>>();
const explainOperationFailure = vi.fn<(input: { message: string }) => Promise<string | null>>();
const reportEvent = vi.fn<(input: { eventName: string }) => Promise<unknown>>();
const displayErrorMessage = vi.fn<(input: { message: string; modal: false; cause: string }) => Promise<unknown>>();
const onShowUnavailable = vi.fn<() => void>();
const terminal: ConnectionUnavailableDetails = {
    reason: 'userDisconnected',
    title: 'Disconnected',
    detail: 'This tab is disconnected and read-only. You can copy its contents. Open a new tab to run commands.',
};
const newerTerminal: ConnectionUnavailableDetails = {
    ...terminal,
    reason: 'connectionRemoved',
};

let state: ReturnType<typeof useBoundViewRecovery>;
let host: HTMLDivElement;
let root: Root;

function TestView(): JSX.Element | null {
    const recovery = useBoundViewRecovery({
        close: { mutate: close },
        common: {
            explainOperationFailure: { query: explainOperationFailure },
            reportEvent: { mutate: reportEvent },
            displayErrorMessage: { mutate: displayErrorMessage },
        },
        onShowUnavailable,
    });
    useEffect(() => {
        state = recovery;
    }, [recovery]);
    return null;
}

async function render(): Promise<void> {
    await act(async () => root.render(<TestView />));
}

beforeEach((): void => {
    vi.resetAllMocks();
    close.mockResolvedValue(undefined);
    explainOperationFailure.mockResolvedValue(null);
    reportEvent.mockResolvedValue(undefined);
    displayErrorMessage.mockResolvedValue(undefined);
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
});

afterEach(async (): Promise<void> => {
    await act(async () => root.unmount());
    host.remove();
});

it.each(['signInRequired', 'credentialsRejected', 'credentialsMissing', 'credentialsUpdating', 'unreachable'] as const)(
    'reports recoverable %s with user-facing text without blocking the next explicit operation or closing',
    async (reason): Promise<void> => {
        const recoverable = describeUnavailableConnection(reason).unavailable;
        await render();
        const failedRevision = state.revisionRef.current;

        await act(async () => state.showUnavailable(recoverable));

        expect(state.unavailable).toBeUndefined();
        expect(state.unavailableRef.current).toBeUndefined();
        expect(state.isOperationCurrent(failedRevision)).toBe(false);
        expect(state.isOperationCurrent(state.revisionRef.current)).toBe(true);
        expect(displayErrorMessage).toHaveBeenCalledExactlyOnceWith({
            message: recoverable.title,
            modal: false,
            cause: recoverable.detail,
        });
        const [displayed] = displayErrorMessage.mock.calls[0];
        const displayedText = `${displayed.message} (${displayed.cause})`;
        expect(displayedText).not.toContain(reason);
        expect(close).not.toHaveBeenCalled();
        expect(onShowUnavailable).toHaveBeenCalledOnce();
    },
);

it.each(['userDisconnected', 'connectionRemoved', 'credentialsChanged', 'identityChanged'] as const)(
    'keeps a view permanently blocked for %s after its notice is dismissed',
    async (reason): Promise<void> => {
        await render();
        const failure = { ...terminal, reason };
        await act(async () => state.showUnavailable(failure));
        const terminalRevision = state.revisionRef.current;

        await act(async () => state.setUnavailable(undefined));

        expect(state.unavailable).toBeUndefined();
        expect(state.unavailableRef.current).toBe(failure);
        expect(state.isOperationCurrent(terminalRevision)).toBe(false);
        expect(displayErrorMessage).not.toHaveBeenCalled();
    },
);

it('submits exactly one close request while closing', async (): Promise<void> => {
    const pending = deferred();
    close.mockReturnValueOnce(pending.promise);
    await render();
    await act(async () => state.showUnavailable(terminal));

    await act(async () => {
        void state.closeView();
        void state.closeView();
    });

    expect(close).toHaveBeenCalledOnce();
    expect(state.recovering).toBe(true);
    await act(async () => pending.resolve());
    expect(state.recovering).toBe(false);
});

it('keeps stale close failures quiet after a newer terminal notice', async (): Promise<void> => {
    const pending = deferred();
    close.mockReturnValueOnce(pending.promise);
    await render();
    await act(async () => state.showUnavailable(terminal));
    await act(async () => state.closeView());
    await act(async () => state.showUnavailable(newerTerminal));
    await act(async () => pending.reject(new Error('driver failure')));

    expect(state.unavailable).toBe(newerTerminal);
    expect(state.unavailableRef.current).toBe(newerTerminal);
    expect(explainOperationFailure).not.toHaveBeenCalled();
    expect(displayErrorMessage).not.toHaveBeenCalled();
    expect(state.recovering).toBe(false);

    await act(async () => state.closeView());
    expect(close).toHaveBeenCalledTimes(2);
    expect(close).toHaveBeenLastCalledWith();
});

it('translates and displays a current close failure', async (): Promise<void> => {
    close.mockRejectedValueOnce(new Error('driver failure'));
    explainOperationFailure.mockResolvedValueOnce('Explained close failure');
    await render();
    await act(async () => state.showUnavailable(terminal));
    await act(async () => state.closeView());

    expect(explainOperationFailure).toHaveBeenCalledExactlyOnceWith({ message: 'driver failure' });
    expect(displayErrorMessage).toHaveBeenCalledExactlyOnceWith({
        message: 'Explained close failure',
        modal: false,
        cause: 'driver failure',
    });
    expect(state.unavailableRef.current).toBe(terminal);
    expect(state.recovering).toBe(false);
});

it('uses a close fallback when explanation transport fails', async (): Promise<void> => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    try {
        close.mockRejectedValueOnce(new Error('driver failure'));
        explainOperationFailure.mockRejectedValueOnce(new Error('explanation transport failure'));
        reportEvent.mockRejectedValueOnce(new Error('telemetry transport failure'));
        await render();
        await act(async () => state.showUnavailable(terminal));
        await act(async () => state.closeView());

        expect(displayErrorMessage).toHaveBeenCalledExactlyOnceWith({
            message: 'Unable to close the view. Try again.',
            modal: false,
            cause: 'driver failure',
        });
        expect(reportEvent).toHaveBeenCalledExactlyOnceWith({ eventName: 'explainOperationFailureFailed' });
        expect(debug).toHaveBeenCalledExactlyOnceWith('Failed to report an explanation request failure');
    } finally {
        debug.mockRestore();
    }
});

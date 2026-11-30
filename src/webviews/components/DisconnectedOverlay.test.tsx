/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client'; // eslint-disable-line import/no-internal-modules
import { beforeEach, expect, it, vi } from 'vitest';
import { type ConnectionUnavailableDetails } from '../_integration/connectionUnavailable';
import { DisconnectedOverlay } from './DisconnectedOverlay';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const confirm = vi.hoisted(() => vi.fn());
vi.mock('../_integration/useTrpcClient', () => ({
    useTrpcClient: () => ({ common: { confirm: { mutate: confirm } } }),
}));

const unavailable: ConnectionUnavailableDetails = {
    reason: 'userDisconnected',
    title: 'Disconnected',
    detail: 'This tab is disconnected and read-only. You can copy its contents. Open a new tab to run commands.',
};

beforeEach((): void => {
    confirm.mockReset();
});

it('dismisses only the notice and never enables terminal content actions', async (): Promise<void> => {
    const onClose = vi.fn();
    const onDismiss = vi.fn();
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const render = async (failure?: ConnectionUnavailableDetails): Promise<void> => {
        await act(async () =>
            root.render(
                <DisconnectedOverlay unavailable={failure} onClose={onClose} onDismiss={onDismiss} warnOnClose>
                    <textarea aria-label="Document" defaultValue="unsaved edit" readOnly />
                </DisconnectedOverlay>,
            ),
        );
    };
    try {
        await render(unavailable);
        const dialog = (): HTMLElement | null => document.querySelector('.disconnectedOverlay[aria-modal="true"]');
        const draft = host.querySelector('textarea');
        expect(host.querySelector('[inert] textarea')).toBe(draft);
        expect(draft?.value).toBe('unsaved edit');
        expect(dialog()?.textContent).toContain(unavailable.detail);
        expect([...dialog()!.querySelectorAll('button')].map((button) => button.textContent)).toEqual([
            '',
            'Close view',
        ]);
        expect(dialog()?.textContent).not.toContain('Retry');

        await act(async () =>
            dialog()?.querySelector<HTMLButtonElement>('button[aria-label="Dismiss notice"]')?.click(),
        );
        expect(onDismiss).toHaveBeenCalledOnce();
        expect(onClose).not.toHaveBeenCalled();

        await render();
        expect(dialog()).toBeNull();
        expect(host.querySelector('[inert]')).toBeNull();
        expect(host.querySelector('textarea')).toBe(draft);
        expect(draft?.readOnly).toBe(true);
    } finally {
        await act(async () => root.unmount());
        host.remove();
    }
});

it('closes only after dirty confirmation succeeds', async (): Promise<void> => {
    const onClose = vi.fn();
    confirm.mockResolvedValueOnce({ confirmed: false }).mockResolvedValueOnce({ confirmed: true });
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
        await act(async () =>
            root.render(
                <DisconnectedOverlay
                    unavailable={unavailable}
                    onClose={onClose}
                    onDismiss={() => undefined}
                    warnOnClose
                >
                    <textarea defaultValue="draft" readOnly />
                </DisconnectedOverlay>,
            ),
        );
        const closeButton = (): HTMLButtonElement | undefined =>
            [...document.querySelectorAll<HTMLButtonElement>('.fui-DialogActions button')].find(
                (button) => button.textContent === 'Close view',
            );

        await act(async () => closeButton()?.click());
        expect(confirm).toHaveBeenCalledWith(
            expect.objectContaining({
                detail: 'Closing this view discards unsaved changes.',
                confirmLabel: 'Close view',
            }),
        );
        expect(onClose).not.toHaveBeenCalled();

        await act(async () => closeButton()?.click());
        expect(onClose).toHaveBeenCalledOnce();
    } finally {
        await act(async () => root.unmount());
        host.remove();
    }
});

it('closes immediately without confirmation when warnOnClose is omitted', async (): Promise<void> => {
    const onClose = vi.fn();
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
        await act(async () =>
            root.render(
                <DisconnectedOverlay unavailable={unavailable} onClose={onClose} onDismiss={() => undefined}>
                    <div>Retained content</div>
                </DisconnectedOverlay>,
            ),
        );
        await act(async () =>
            [...document.querySelectorAll<HTMLButtonElement>('.fui-DialogActions button')]
                .find((button) => button.textContent === 'Close view')
                ?.click(),
        );
        expect(confirm).not.toHaveBeenCalled();
        expect(onClose).toHaveBeenCalledOnce();
    } finally {
        await act(async () => root.unmount());
        host.remove();
    }
});

it('closes immediately without confirmation when warnOnClose is false', async (): Promise<void> => {
    const onClose = vi.fn();
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
        await act(async () =>
            root.render(
                <DisconnectedOverlay
                    unavailable={unavailable}
                    onClose={onClose}
                    onDismiss={() => undefined}
                    warnOnClose={false}
                >
                    <div>Retained content</div>
                </DisconnectedOverlay>,
            ),
        );
        await act(async () =>
            [...document.querySelectorAll<HTMLButtonElement>('.fui-DialogActions button')]
                .find((button) => button.textContent === 'Close view')
                ?.click(),
        );
        expect(confirm).not.toHaveBeenCalled();
        expect(onClose).toHaveBeenCalledOnce();
    } finally {
        await act(async () => root.unmount());
        host.remove();
    }
});

it('does not submit a second close confirmation while one is pending', async (): Promise<void> => {
    let resolve!: (value: { confirmed: boolean }) => void;
    confirm.mockReturnValueOnce(
        new Promise<{ confirmed: boolean }>((complete) => {
            resolve = complete;
        }),
    );
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
        await act(async () =>
            root.render(
                <DisconnectedOverlay
                    unavailable={unavailable}
                    onClose={() => undefined}
                    onDismiss={() => undefined}
                    warnOnClose
                >
                    <div>Retained content</div>
                </DisconnectedOverlay>,
            ),
        );
        const closeButton = [...document.querySelectorAll<HTMLButtonElement>('.fui-DialogActions button')].find(
            (button) => button.textContent === 'Close view',
        );
        await act(async () => {
            closeButton?.click();
            closeButton?.click();
        });
        expect(confirm).toHaveBeenCalledOnce();
        await act(async () => resolve({ confirmed: false }));
    } finally {
        await act(async () => root.unmount());
        host.remove();
    }
});

it('keeps the notice and reports a failed close confirmation', async (): Promise<void> => {
    confirm.mockRejectedValueOnce(new Error('transport failure'));
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
        await act(async () =>
            root.render(
                <DisconnectedOverlay
                    unavailable={unavailable}
                    onClose={() => undefined}
                    onDismiss={() => undefined}
                    warnOnClose
                >
                    <div>Retained content</div>
                </DisconnectedOverlay>,
            ),
        );
        await act(async () =>
            [...document.querySelectorAll<HTMLButtonElement>('.fui-DialogActions button')]
                .find((button) => button.textContent === 'Close view')
                ?.click(),
        );
        expect(document.querySelector('[role="alert"]')?.textContent).toBe(
            'Unable to confirm closing the view. Try again.',
        );
    } finally {
        await act(async () => root.unmount());
        host.remove();
    }
});

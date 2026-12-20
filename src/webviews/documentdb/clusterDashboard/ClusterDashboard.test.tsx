/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client'; // eslint-disable-line import/no-internal-modules
import { expect, it, vi } from 'vitest';

import { ClusterDashboard } from './ClusterDashboard';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { save, displayError, client } = vi.hoisted(() => {
    const save = vi.fn();
    const displayError = vi.fn();
    const pending = { query: () => new Promise(() => {}) };
    return {
        save,
        displayError,
        client: {
            clusterDashboard: {
                setShowDashboardOnConnect: { mutate: save },
                getStorageStats: pending,
                getClusterInfo: pending,
                measureRtt: pending,
            },
            common: { displayErrorMessage: { mutate: displayError } },
        },
    };
});

vi.mock('../../_integration/useTrpcClient', () => ({ useTrpcClient: () => client }));
vi.mock('../../_integration/useViewLoadTelemetry', () => ({ useViewLoadTelemetry: () => ({}) }));
vi.mock('@vscode/l10n', () => ({ t: (message: string) => message }));
vi.mock('@microsoft/vscode-ext-webview/react', () => ({
    useConfiguration: () => ({ showDashboardOnConnect: false, refreshIntervalMs: 60000 }),
}));
vi.mock('./components/DashboardHeader', () => ({ DashboardHeader: () => null }));
vi.mock('./components/DashboardFeedback', () => ({ DashboardFeedback: () => null }));
vi.mock('./components/InventoryPanel', () => ({
    createInventoryViewState: () => ({ currentDatabase: null }),
    InventoryPanel: () => null,
}));
vi.mock('./components/StatusStrip', () => ({ StatusStrip: () => null }));

it.each([true, false])('preserves checkbox focus when saving the preference (success: %s)', async (success) => {
    vi.clearAllMocks();
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    let finish!: () => void;
    save.mockReturnValueOnce(
        new Promise<void>((resolve, reject) => {
            finish = () => (success ? resolve() : reject(new Error('offline')));
        }),
    );
    try {
        act(() => root.render(<ClusterDashboard />));
        const input = host.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
        input.focus();
        act(() => input.click());
        expect(input.disabled).toBe(false);
        expect(document.activeElement).toBe(input);
        expect(input.checked).toBe(true);
        expect(input.getAttribute('aria-disabled')).toBe('true');
        act(() => input.click());
        expect(save).toHaveBeenCalledTimes(1);
        expect(save).toHaveBeenCalledWith(true);
        expect(input.checked).toBe(true);
        await act(async () => {
            finish();
            await Promise.resolve();
        });
        expect(document.activeElement).toBe(input);
        expect(input.checked).toBe(success);
        expect(input.getAttribute('aria-disabled')).not.toBe('true');
        expect(displayError).toHaveBeenCalledTimes(success ? 0 : 1);
    } finally {
        act(() => root.unmount());
        host.remove();
    }
});

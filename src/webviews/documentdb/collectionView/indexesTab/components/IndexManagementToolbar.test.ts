/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest';

import { FluentProvider, SSRProvider } from '@fluentui/react-components';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client'; // eslint-disable-line import/no-internal-modules
// eslint-disable-next-line import/no-internal-modules -- React DOM exposes server rendering through this public subpath.
import { renderToStaticMarkup } from 'react-dom/server';
import { CreateIndexDrawer } from './CreateIndexDrawer';
import { IndexManagementToolbar } from './IndexManagementToolbar';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@vscode/l10n', () => ({
    t: (message: string): string => message,
}));

describe('IndexManagementToolbar', () => {
    it('renders only collection-level index actions', () => {
        const markup = renderToStaticMarkup(
            createElement(
                SSRProvider,
                null,
                createElement(IndexManagementToolbar, {
                    onCreateIndex: vi.fn(),
                    onRefreshIndexes: vi.fn(),
                }),
            ),
        );

        expect(markup).toContain('aria-label="Index actions"');
        expect(markup).toContain('Create Index');
        expect(markup).toContain('aria-label="Refresh indexes"');
        expect(markup).not.toContain('Import');
        expect(markup).not.toContain('Export');
        expect(markup).not.toContain('Copy Query');
        expect(markup).not.toContain('Paste Query');
        expect(markup).not.toContain('Playground');
        expect(markup).not.toContain('Shell');
    });

    it('returns focus to Create Index after hiding the drawer and keeps Refresh available', async () => {
        const host = document.createElement('div');
        document.body.appendChild(host);
        const root = createRoot(host);
        const onRefreshIndexes = vi.fn();
        function render(open: boolean): void {
            root.render(
                createElement(
                    FluentProvider,
                    null,
                    createElement(IndexManagementToolbar, {
                        onCreateIndex: () => render(true),
                        onRefreshIndexes,
                    }),
                    createElement(CreateIndexDrawer, {
                        open,
                        fieldSuggestions: [],
                        documentCount: 0,
                        onCancel: () => render(false),
                        onSubmit: vi.fn(),
                        onPrepareInTarget: vi.fn(),
                    }),
                ),
            );
        }
        try {
            await act(async () => render(false));
            const [create, refresh] = host.querySelectorAll('button');
            await act(async () => {
                document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
                create.focus();
                create.click();
            });
            const hide = document.querySelector<HTMLButtonElement>('button[aria-label="Hide"]');
            expect(hide).toBeTruthy();
            await act(async () => {
                hide?.focus();
                expect(document.activeElement).toBe(hide);
                hide?.click();
            });
            await vi.waitFor(() => expect(document.activeElement).toBe(create));
            await act(async () => refresh.click());
            expect(onRefreshIndexes).toHaveBeenCalledOnce();
        } finally {
            await act(async () => root.unmount());
            host.remove();
        }
    });
});

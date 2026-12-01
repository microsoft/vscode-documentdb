/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import { act, useState, type JSX } from 'react';
import { createRoot } from 'react-dom/client'; // eslint-disable-line import/no-internal-modules
import { describe, expect, it, vi } from 'vitest';
import { type IndexRow } from '../../types';
import { IndexTable } from './IndexTable';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@vscode/l10n', () => ({
    t: (message: string, value?: string): string => message.replace('{0}', value ?? ''),
}));
vi.mock('./IndexRowDetails', () => ({
    IndexRowDetails: ({ index }: { readonly index: IndexRow }): JSX.Element => <div>Details for {index.name}</div>,
}));

const index: IndexRow = {
    name: 'answer_1',
    key: [{ field: 'answer', direction: 1 }],
    hidden: false,
    unique: false,
    sparse: false,
    isDefault: false,
    statsAvailable: false,
};

function IndexTableHarness(): JSX.Element {
    const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
    return (
        <IndexTable
            indexes={[index]}
            sortState={{ sortColumn: 'name', sortDirection: 'ascending' }}
            onSortChange={vi.fn()}
            onDelete={vi.fn()}
            onToggleHidden={vi.fn()}
            expanded={expanded}
            onToggleExpanded={(name): void => {
                setExpanded((previous) => (previous.has(name) ? new Set() : new Set([name])));
            }}
        />
    );
}

describe('IndexTable disclosure', (): void => {
    it.each(['.nameCell', '.expandCell'])(
        'toggles from the full %s and focuses the controlling button',
        async (selector): Promise<void> => {
            const host = document.createElement('div');
            document.body.appendChild(host);
            const root = createRoot(host);
            try {
                await act(async () => root.render(<IndexTableHarness />));
                const cell = host.querySelector<HTMLTableCellElement>(selector);
                const button = host.querySelector<HTMLButtonElement>('button[aria-expanded]');
                const deleteButton = host.querySelector<HTMLButtonElement>('button[aria-label="Delete index answer_1"]');
                if (!cell || !button || !deleteButton) {
                    throw new Error('Missing index row controls');
                }

                await act(async () => cell.click());

                expect(document.activeElement).toBe(button);
                expect(button.getAttribute('aria-expanded')).toBe('true');
                expect(host.textContent).toContain('Details for answer_1');

                await act(async () => cell.click());

                expect(button.getAttribute('aria-expanded')).toBe('false');
                expect(host.textContent).not.toContain('Details for answer_1');

                await act(async () => deleteButton.click());
                expect(button.getAttribute('aria-expanded')).toBe('false');
            } finally {
                await act(async () => root.unmount());
                host.remove();
            }
        },
    );

    it('toggles its detail row with the shared button while retaining normal button focus', async (): Promise<void> => {
        const host = document.createElement('div');
        document.body.appendChild(host);
        const root = createRoot(host);
        try {
            await act(async () => root.render(<IndexTableHarness />));
            const button = host.querySelector<HTMLButtonElement>('button[aria-expanded]');
            if (!button) {
                throw new Error('Missing index expand/collapse button');
            }
            expect(button.classList.contains('expandCollapseButton')).toBe(true);
            expect(button.tabIndex).toBe(0);
            expect(button.getAttribute('aria-label')).toBe('Expand fields for answer_1');
            expect(host.textContent).not.toContain('Details for answer_1');
            button.focus();

            await act(async () => button.click());

            expect(document.activeElement).toBe(button);
            expect(button.getAttribute('aria-expanded')).toBe('true');
            expect(button.getAttribute('aria-label')).toBe('Collapse fields for answer_1');
            expect(host.textContent).toContain('Details for answer_1');
            expect(host.querySelector('td[colspan="7"]')).not.toBeNull();

            await act(async () => button.click());

            expect(document.activeElement).toBe(button);
            expect(button.getAttribute('aria-expanded')).toBe('false');
            expect(host.textContent).not.toContain('Details for answer_1');
        } finally {
            await act(async () => root.unmount());
            host.remove();
        }
    });
});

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
                const deleteButton = host.querySelector<HTMLButtonElement>(
                    'button[aria-label="Delete index answer_1"]',
                );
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

    it('animates the inner block, retains the row through exit and supports reopening before exit finishes', async (): Promise<void> => {
        const animations: ControlledAnimation[] = [];
        const targets: Element[] = [];
        class ControlledAnimation {
            public playState: AnimationPlayState = 'running';
            public onfinish: (() => void) | null = null;
            public oncancel: (() => void) | null = null;
            public persisted = false;

            public constructor() {
                animations.push(this);
            }

            public persist(): void {
                this.persisted = true;
            }

            public finish(): void {
                this.playState = 'finished';
                this.onfinish?.();
            }

            public cancel(): void {
                this.playState = 'idle';
                this.oncancel?.();
            }
        }

        const originalAnimate = Object.getOwnPropertyDescriptor(Element.prototype, 'animate');
        vi.stubGlobal('Animation', ControlledAnimation);
        Object.defineProperty(Element.prototype, 'animate', {
            configurable: true,
            value: function (this: Element): Animation {
                targets.push(this);
                return new Animation();
            },
        });
        const host = document.createElement('div');
        document.body.appendChild(host);
        const root = createRoot(host);
        const finishMotions = async (): Promise<void> => {
            await act(async () => {
                for (const animation of animations) {
                    if (animation.playState === 'running') {
                        animation.finish();
                    }
                }
            });
        };
        try {
            await act(async () => root.render(<IndexTableHarness />));
            const button = host.querySelector<HTMLButtonElement>('button[aria-expanded]');
            if (!button) {
                throw new Error('Missing index expand/collapse button');
            }
            expect(host.querySelector('td[colspan="7"]')).toBeNull();

            await act(async () => button.click());
            const content = host.querySelector<HTMLElement>('.fieldsDetailContent');
            if (!content) {
                throw new Error('Missing animated index details');
            }
            expect(targets.length).toBeGreaterThan(0);
            expect(targets.every((target) => target === content)).toBe(true);
            expect(content.closest('tr')?.parentElement?.tagName).toBe('TBODY');
            await finishMotions();

            await act(async () => button.click());

            expect(button.getAttribute('aria-expanded')).toBe('false');
            expect(content.isConnected).toBe(true);
            expect(content.hasAttribute('inert')).toBe(true);
            expect(content.closest('tr')?.getAttribute('aria-hidden')).toBe('true');

            await act(async () => button.click());
            await finishMotions();

            expect(button.getAttribute('aria-expanded')).toBe('true');
            expect(content.isConnected).toBe(true);
            expect(content.hasAttribute('inert')).toBe(false);
            expect(content.closest('tr')?.hasAttribute('aria-hidden')).toBe(false);

            await act(async () => button.click());
            expect(content.isConnected).toBe(true);
            await finishMotions();

            expect(content.isConnected).toBe(false);
            expect(host.querySelector('td[colspan="7"]')).toBeNull();
        } finally {
            await act(async () => root.unmount());
            host.remove();
            if (originalAnimate) {
                Object.defineProperty(Element.prototype, 'animate', originalAnimate);
            } else {
                Reflect.deleteProperty(Element.prototype, 'animate');
            }
            vi.unstubAllGlobals();
        }
    });
});

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import { SSRProvider } from '@fluentui/react-components';
import { act } from 'react';
import { createRoot } from 'react-dom/client'; // eslint-disable-line import/no-internal-modules
import { expect, it, vi } from 'vitest';
import { IndexListFilterBar } from './IndexListFilterBar';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@vscode/l10n', () => ({ t: (message: string): string => message }));
vi.mock('@fluentui/react-icons', async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    CheckmarkRegular: () => <span data-checkmark="" />,
}));

it('marks each pressed index filter independently and removes the marks on reset', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
        for (const quickFilters of [
            { hidden: false, unused: false },
            { hidden: true, unused: false },
            { hidden: false, unused: true },
            { hidden: true, unused: true },
            { hidden: false, unused: false },
        ]) {
            act(() => {
                root.render(
                    <SSRProvider>
                        <IndexListFilterBar
                            filterText=""
                            quickFilters={quickFilters}
                            onFilterTextChange={vi.fn()}
                            onQuickFiltersChange={vi.fn()}
                            onClearFilters={vi.fn()}
                        />
                    </SSRProvider>,
                );
            });
            for (const [label, checked] of Object.entries({
                Hidden: quickFilters.hidden,
                Unused: quickFilters.unused,
            })) {
                const button = Array.from(host.querySelectorAll('button')).find((item) => item.textContent === label);
                expect(button?.getAttribute('aria-pressed')).toBe(String(checked));
                expect(Boolean(button?.querySelector('[data-checkmark]'))).toBe(checked);
            }
        }
    } finally {
        act(() => root.unmount());
        host.remove();
    }
});

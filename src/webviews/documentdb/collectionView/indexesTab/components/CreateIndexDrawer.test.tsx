/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client'; // eslint-disable-line import/no-internal-modules
import { expect, it, vi } from 'vitest';
import { CreateIndexDrawer } from './CreateIndexDrawer';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('announces the required vector field without changing ordinary field names', async () => {
    const root = createRoot(document.createElement('div'));
    try {
        await act(async () => {
            root.render(
                <CreateIndexDrawer
                    open
                    fieldSuggestions={['embedding']}
                    documentCount={1}
                    onCancel={vi.fn()}
                    onSubmit={vi.fn()}
                    onPrepareInTarget={vi.fn()}
                />,
            );
        });
        const ordinary = document.querySelector('input[role="combobox"][aria-label="Field name"]');
        expect(ordinary).not.toBeNull();
        expect(ordinary?.getAttribute('aria-required')).toBeNull();

        const vector = Array.from(document.querySelectorAll<HTMLElement>('[role="tab"]')).find((tab) =>
            tab.textContent?.includes('Vector'),
        );
        expect(vector).toBeDefined();
        await act(async () => vector?.click());

        const field = document.querySelector('input[role="combobox"][aria-label="Vector field"]');
        expect(field).not.toBeNull();
        expect(field?.getAttribute('aria-required')).toBe('true');
    } finally {
        await act(async () => root.unmount());
    }
});

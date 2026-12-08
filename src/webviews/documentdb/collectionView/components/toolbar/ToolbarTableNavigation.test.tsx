/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client'; // eslint-disable-line import/no-internal-modules
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    CollectionViewContext,
    DefaultCollectionViewContext,
    type CollectionViewContextType,
} from '../../collectionViewContext';
import { ToolbarTableNavigation } from './ToolbarTableNavigation';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@vscode/l10n', () => ({
    t: (message: string): string => message,
}));

let host: HTMLDivElement;
let root: Root;

function context(currentPath: string[]): CollectionViewContextType {
    return {
        ...DefaultCollectionViewContext,
        currentViewState: { currentPath },
    };
}

async function render(
    currentPath: string[],
    onNavigateToDepth: (depth: number) => void,
    navigationDisabled = false,
): Promise<void> {
    await act(async () => {
        root.render(
            <CollectionViewContext.Provider value={[context(currentPath), vi.fn()]}>
                <ToolbarTableNavigation
                    onLevelUp={vi.fn()}
                    onNavigateToDepth={onNavigateToDepth}
                    navigationDisabled={navigationDisabled}
                />
            </CollectionViewContext.Provider>,
        );
    });
}

async function click(element: HTMLElement): Promise<void> {
    await act(async () => {
        element.click();
    });
}

function breadcrumbButtons(): HTMLButtonElement[] {
    const breadcrumb = host.querySelector<HTMLElement>('[aria-label="Document field path"]');
    if (!breadcrumb) {
        throw new Error('Missing document field path');
    }
    return [...breadcrumb.querySelectorAll<HTMLButtonElement>('button')];
}

beforeEach((): void => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
});

afterEach(async (): Promise<void> => {
    await act(async () => root.unmount());
    host.remove();
    document.body.replaceChildren();
});

describe('ToolbarTableNavigation', () => {
    it('keeps all six short-path items visible in order and navigable by depth', async () => {
        const navigate = vi.fn();
        await render(['one', 'two', 'three', 'four', 'five'], navigate);

        const buttons = breadcrumbButtons();
        expect(buttons.map((button) => button.textContent)).toEqual([
            'Root Level',
            'one',
            'two',
            'three',
            'four',
            'five',
        ]);
        expect(buttons.some((button) => button.getAttribute('aria-label') === 'Show parent levels')).toBe(false);

        await click(buttons[0]);
        await click(buttons[4]);
        expect(navigate.mock.calls).toEqual([[0], [4]]);
        expect(buttons[5].getAttribute('aria-current')).toBe('page');
        await click(buttons[5]);
        expect(navigate).toHaveBeenCalledTimes(2);
    });

    it('puts omitted deep-path ancestors in menu order and retains their original depths', async () => {
        const navigate = vi.fn();
        const current = 'A long current field name that remains available in full';
        await render(['first', 'repeated', 'repeated', 'fourth', 'fifth', current], navigate);

        const buttons = breadcrumbButtons();
        expect(buttons).toHaveLength(3);
        expect(buttons[0].textContent).toBe('Root Level');
        expect(buttons[1].getAttribute('aria-label')).toBe('Show parent levels');
        expect(buttons[2].textContent).toBe(current);
        expect(buttons[2].getAttribute('aria-current')).toBe('page');
        expect(buttons[2].getAttribute('aria-label')).toBeNull();
        expect(buttons[2].querySelector('.tableNavigationBreadcrumbLabel')?.textContent).toBe(current);

        await click(buttons[1]);
        const menuItems = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
        expect(menuItems.map((item) => item.textContent)).toEqual([
            'first',
            'repeated',
            'repeated',
            'fourth',
            'fifth',
        ]);

        await click(menuItems[2]);
        expect(navigate).toHaveBeenCalledWith(3);
    });

    it('keeps ancestor navigation disabled', async () => {
        const navigate = vi.fn();
        await render(['first', 'second', 'third', 'fourth', 'fifth', 'current'], navigate, true);

        const buttons = breadcrumbButtons();
        expect(buttons[0].disabled).toBe(true);
        expect(buttons[1].disabled).toBe(true);
        expect(buttons[2].disabled).toBe(false);

        await click(buttons[0]);
        await click(buttons[1]);
        expect(navigate).not.toHaveBeenCalled();
        expect(document.querySelector('[role="menu"]')).toBeNull();
    });
});

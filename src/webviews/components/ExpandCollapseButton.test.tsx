/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client'; // eslint-disable-line import/no-internal-modules
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExpandCollapseButton } from './ExpandCollapseButton';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach((): void => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
});

afterEach(async (): Promise<void> => {
    await act(async () => root.unmount());
    host.remove();
});

function button(): HTMLButtonElement {
    const element = host.querySelector('button');
    if (!element) {
        throw new Error('Missing expand/collapse button');
    }
    return element;
}

describe('ExpandCollapseButton', (): void => {
    it('leaves expansion controlled by the parent and updates its accessible action', async (): Promise<void> => {
        const onClick = vi.fn();
        await act(async () => {
            root.render(<ExpandCollapseButton expanded={false} label="Expand fields" onClick={onClick} />);
        });

        expect(button().tabIndex).toBe(0);
        expect(button().getAttribute('aria-expanded')).toBe('false');
        expect(button().querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
        await act(async () => button().click());
        expect(onClick).toHaveBeenCalledTimes(1);
        expect(button().getAttribute('aria-expanded')).toBe('false');

        await act(async () => {
            root.render(<ExpandCollapseButton expanded label="Collapse fields" onClick={onClick} />);
        });
        expect(button().getAttribute('aria-expanded')).toBe('true');
        expect(button().getAttribute('aria-label')).toBe('Collapse fields');
    });

    it('lets a grid own focus and suppress pointer propagation without imposing that on other consumers', async (): Promise<void> => {
        const onParentMouseDown = vi.fn();
        const onParentClick = vi.fn();
        const onClick = vi.fn();
        await act(async () => {
            root.render(
                // This fixture models a non-interactive grid container with delegated pointer handlers.
                // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
                <div onMouseDown={onParentMouseDown} onClick={onParentClick}>
                    <ExpandCollapseButton
                        expanded={false}
                        label="Expand fields"
                        tabIndex={-1}
                        onMouseDown={(event): void => {
                            event.preventDefault();
                            event.stopPropagation();
                        }}
                        onClick={(event): void => {
                            event.stopPropagation();
                            onClick(event.currentTarget);
                        }}
                    />
                </div>,
            );
        });
        const mouseDown = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
        button().dispatchEvent(mouseDown);
        await act(async () => button().click());

        expect(button().tabIndex).toBe(-1);
        expect(mouseDown.defaultPrevented).toBe(true);
        expect(onParentMouseDown).not.toHaveBeenCalled();
        expect(onParentClick).not.toHaveBeenCalled();
        expect(onClick).toHaveBeenCalledWith(button());
    });
});

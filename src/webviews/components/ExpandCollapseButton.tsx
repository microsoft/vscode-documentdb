/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ChevronRight12Regular } from '@fluentui/react-icons';
import { type JSX, type MouseEventHandler } from 'react';
import './expandCollapseButton.scss';

interface ExpandCollapseButtonProps {
    readonly expanded: boolean;
    readonly label: string;
    readonly onClick?: MouseEventHandler<HTMLButtonElement>;
    readonly onMouseDown?: MouseEventHandler<HTMLButtonElement>;
    readonly tabIndex?: number;
}

export function ExpandCollapseButton({
    expanded,
    label,
    onClick,
    onMouseDown,
    tabIndex,
}: ExpandCollapseButtonProps): JSX.Element {
    return (
        <button
            className="expandCollapseButton"
            type="button"
            tabIndex={tabIndex}
            aria-label={label}
            aria-expanded={expanded}
            onMouseDown={onMouseDown}
            onClick={onClick}
        >
            <ChevronRight12Regular className="expandCollapseButtonIcon" aria-hidden="true" />
        </button>
    );
}

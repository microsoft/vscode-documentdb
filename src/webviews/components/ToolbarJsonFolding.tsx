/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Toolbar, ToolbarButton, Tooltip } from '@fluentui/react-components';
import { ArrowCollapseAllRegular, ArrowExpandAllRegular, TextCollapseRegular } from '@fluentui/react-icons';
import * as l10n from '@vscode/l10n';
import { type JSX } from 'react';
import { type JsonFolding } from './useJsonFolding';

interface ToolbarJsonFoldingProps {
    folding: JsonFolding | null;
    disabled: boolean;
}

export function JsonFoldingButtons({ folding, disabled }: ToolbarJsonFoldingProps): JSX.Element {
    const isDisabled = disabled || !folding;
    return (
        <>
            <Tooltip content={l10n.t('Collapse all')} relationship="label" withArrow>
                <ToolbarButton
                    icon={<ArrowCollapseAllRegular />}
                    disabled={isDisabled}
                    onClick={() => folding?.apply('documents')}
                />
            </Tooltip>
            <Tooltip content={l10n.t('Collapse nested fields')} relationship="label" withArrow>
                <ToolbarButton
                    icon={<TextCollapseRegular />}
                    disabled={isDisabled}
                    onClick={() => folding?.apply('nestedFields')}
                />
            </Tooltip>
            <Tooltip content={l10n.t('Expand all')} relationship="label" withArrow>
                <ToolbarButton
                    icon={<ArrowExpandAllRegular />}
                    disabled={isDisabled}
                    onClick={() => folding?.apply('expanded')}
                />
            </Tooltip>
        </>
    );
}

export function ToolbarJsonFolding(props: ToolbarJsonFoldingProps): JSX.Element {
    return (
        <Toolbar aria-label={l10n.t('JSON folding')} size="small">
            <JsonFoldingButtons {...props} />
        </Toolbar>
    );
}

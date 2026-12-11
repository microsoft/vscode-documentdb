/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Toolbar, ToolbarButton, ToolbarDivider, Tooltip } from '@fluentui/react-components';
import { ArrowClockwiseRegular, SaveRegular, TextGrammarCheckmarkRegular } from '@fluentui/react-icons';
import * as l10n from '@vscode/l10n';
import { type JSX, type RefObject } from 'react';
import { JsonFoldingButtons } from '../../../components/ToolbarJsonFolding';
import { type JsonFolding } from '../../../components/useJsonFolding';
import { ToolbarDividerTransparent } from '../../collectionView/components/toolbar/ToolbarDividerTransparent';

interface ToolbarDocumentsProps {
    disableSaveButton: boolean;
    disableRefreshButton: boolean;
    disableFoldingButtons: boolean;
    folding: JsonFolding;
    onValidateRequest: () => void;
    onRefreshRequest: () => void;
    onSaveRequest: () => void;
    // Must accept null because useRef<HTMLButtonElement>(null) creates RefObject<HTMLButtonElement | null>
    // See: https://react.dev/reference/react/useRef#typing-the-ref-with-an-initial-null-value
    saveButtonRef?: RefObject<HTMLButtonElement | null>;
    reloadButtonRef?: RefObject<HTMLButtonElement | null>;
}

export const ToolbarDocuments = ({
    disableSaveButton,
    disableRefreshButton,
    disableFoldingButtons,
    folding,
    onValidateRequest,
    onRefreshRequest,
    onSaveRequest,
    saveButtonRef,
    reloadButtonRef,
}: ToolbarDocumentsProps): JSX.Element => {
    return (
        <Toolbar aria-label={l10n.t('Document actions')} size="small">
            <Tooltip content={l10n.t('Save document to the database')} relationship="description" withArrow>
                <ToolbarButton
                    ref={saveButtonRef}
                    onClick={onSaveRequest}
                    aria-label={l10n.t('Save to the database')}
                    icon={<SaveRegular />}
                    appearance={'primary'}
                    disabled={disableSaveButton}
                >
                    {l10n.t('Save')}
                </ToolbarButton>
            </Tooltip>

            <ToolbarDividerTransparent />

            <Tooltip content={l10n.t('Validate document syntax')} relationship="description" withArrow>
                <ToolbarButton
                    onClick={onValidateRequest}
                    aria-label={l10n.t('Validate document syntax')}
                    icon={<TextGrammarCheckmarkRegular />}
                    disabled={true}
                >
                    {l10n.t('Validate')}
                </ToolbarButton>
            </Tooltip>

            <Tooltip content={l10n.t('Reload document from the database')} relationship="description" withArrow>
                <ToolbarButton
                    ref={reloadButtonRef}
                    onClick={onRefreshRequest}
                    aria-label={l10n.t('Reload document from the database')}
                    icon={<ArrowClockwiseRegular />}
                    disabled={disableRefreshButton}
                >
                    {l10n.t('Reload')}
                </ToolbarButton>
            </Tooltip>

            <ToolbarDivider />
            <JsonFoldingButtons folding={folding} disabled={disableFoldingButtons} />
        </Toolbar>
    );
};

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    Breadcrumb,
    BreadcrumbButton,
    BreadcrumbDivider,
    BreadcrumbItem,
    InfoLabel,
    Menu,
    MenuItem,
    MenuList,
    MenuPopover,
    MenuTrigger,
    Toolbar,
    ToolbarButton,
    ToolbarDivider,
    Tooltip,
    partitionBreadcrumbItems,
} from '@fluentui/react-components';
import { ArrowUp16Filled, MoreHorizontalRegular } from '@fluentui/react-icons';
import * as l10n from '@vscode/l10n';
import { Fragment, useContext } from 'react';
import { CollectionViewContext, Views } from '../../collectionViewContext';

interface ToolbarTableNavigationProps {
    readonly onLevelUp: () => void;
    readonly onNavigateToDepth: (depth: number) => void;
    readonly navigationDisabled: boolean;
}

export const ToolbarTableNavigation = ({
    onLevelUp,
    onNavigateToDepth,
    navigationDisabled,
}: ToolbarTableNavigationProps): React.JSX.Element => {
    const [currentContext] = useContext(CollectionViewContext);

    const items: { depth: number; label: string }[] = [
        { depth: 0, label: l10n.t('Root Level') },
        ...(currentContext.currentViewState?.currentPath.map(
            (label, index): { depth: number; label: string } => ({
                depth: index + 1,
                label,
            }),
        ) || []),
    ];
    const useOverflow = items.length > 6;
    const { startDisplayedItems, overflowItems, endDisplayedItems } = partitionBreadcrumbItems({
        items,
        ...(useOverflow ? { maxDisplayedItems: 2, overflowIndex: 1 } : {}),
    });

    const renderBreadcrumbButton = (item: {
        readonly depth: number;
        readonly label: string;
    }): React.JSX.Element => {
        const isLast = item.depth === items.length - 1;

        return (
            <BreadcrumbItem className="tableNavigationBreadcrumbItem">
                <BreadcrumbButton
                    className="tableNavigationBreadcrumbButton"
                    current={isLast}
                    disabled={navigationDisabled && !isLast}
                    onClick={isLast ? undefined : () => onNavigateToDepth(item.depth)}
                >
                    <span className="tableNavigationBreadcrumbLabel">{item.label}</span>
                </BreadcrumbButton>
            </BreadcrumbItem>
        );
    };

    return (
        <Toolbar aria-label={l10n.t('Table navigation')} size="small">
            <Tooltip content={l10n.t('Level up')} relationship="label" withArrow>
                <ToolbarButton
                    className="tableNavigationFixedControl"
                    onClick={onLevelUp}
                    icon={<ArrowUp16Filled />}
                    disabled={
                        navigationDisabled ||
                        currentContext.currentView !== Views.TABLE ||
                        currentContext.currentViewState?.currentPath === undefined ||
                        currentContext.currentViewState?.currentPath.length === 0
                    }
                />
            </Tooltip>

            <ToolbarDivider className="tableNavigationFixedControl" />

            <Breadcrumb
                className="tableNavigationBreadcrumb"
                aria-label={l10n.t('Document field path')}
                size="small"
            >
                {startDisplayedItems.map((item, index) => (
                    <Fragment key={item.depth}>
                        {renderBreadcrumbButton(item)}
                        {(index < startDisplayedItems.length - 1 || overflowItems || endDisplayedItems) && (
                            <BreadcrumbDivider />
                        )}
                    </Fragment>
                ))}
                {overflowItems && (
                    <>
                        <BreadcrumbItem className="tableNavigationBreadcrumbOverflowItem">
                            <Menu>
                                <MenuTrigger disableButtonEnhancement>
                                    <BreadcrumbButton
                                        icon={<MoreHorizontalRegular />}
                                        aria-label={l10n.t('Show parent levels')}
                                        disabled={navigationDisabled}
                                    />
                                </MenuTrigger>
                                <MenuPopover>
                                    <MenuList>
                                        {overflowItems.map((item) => (
                                            <MenuItem
                                                key={item.depth}
                                                disabled={navigationDisabled}
                                                onClick={() => onNavigateToDepth(item.depth)}
                                            >
                                                {item.label}
                                            </MenuItem>
                                        ))}
                                    </MenuList>
                                </MenuPopover>
                            </Menu>
                        </BreadcrumbItem>
                        {endDisplayedItems && <BreadcrumbDivider />}
                    </>
                )}
                {endDisplayedItems?.map((item, index) => (
                    <Fragment key={item.depth}>
                        {renderBreadcrumbButton(item)}
                        {index < endDisplayedItems.length - 1 && <BreadcrumbDivider />}
                    </Fragment>
                ))}
            </Breadcrumb>
            <InfoLabel
                className="tableNavigationFixedControl"
                info={
                    <>
                        {l10n.t(
                            'To step into an object field, focus its cell and press Enter, or double-click the cell.',
                        )}
                        <br />
                        {l10n.t('Use Level Up to return one level, or activate an ancestor breadcrumb to jump to it.')}
                        <br />
                        {l10n.t('Activate Root Level to return to the document root.')}
                    </>
                }
            />
        </Toolbar>
    );
};

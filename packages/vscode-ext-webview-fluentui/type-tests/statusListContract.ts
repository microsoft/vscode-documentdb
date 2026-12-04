/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    type StatusListItemProps,
    type StatusListProps,
    type StatusListRowHighlight,
} from '@microsoft/vscode-ext-webview-fluentui/components';
import { expectTypeOf } from 'vitest';

expectTypeOf<StatusListProps['rowHighlight']>().toEqualTypeOf<StatusListRowHighlight | undefined>();
expectTypeOf<Extract<'role', keyof StatusListProps>>().toBeNever();
expectTypeOf<Extract<'role', keyof StatusListItemProps>>().toBeNever();

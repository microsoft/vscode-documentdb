/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { settingsKeys } from '../../settingsKeys';

/** The path from the settings, or `undefined` when sharing is off in this window. */
export function getCliPath(): string | undefined {
    if (vscode.workspace.isTrusted === false) {
        return undefined;
    }
    const value = vscode.workspace.getConfiguration().get<string>(settingsKeys.cliPath)?.trim();
    // "Copy as path" in Windows Explorer adds quotes.
    return value?.replace(/^"(.*)"$/, '$1') || undefined;
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { z } from 'zod';
import { ClusterSession } from '../../../documentdb/ClusterSession';
import { type TableCellAddress } from '../../../utils/documentGrid/types';

export const tableCellAddressSchema = z.object({
    pageId: z.string().uuid(),
    rowIndex: z.number().int().nonnegative(),
    columnIndex: z.number().int().nonnegative(),
});

const menuContextSchema = tableCellAddressSchema.extend({
    collectionViewTableCell: z.literal(true),
    collectionViewSessionId: z.string(),
});

/** Copies one cached cell value without refetching; unresolvable addresses leave the clipboard unchanged. */
export async function copyTableCellValue(sessionId: string, address: TableCellAddress): Promise<void> {
    try {
        const text = ClusterSession._sessions.get(sessionId)?.getTableCellCopyText(address);
        if (text !== undefined) {
            await vscode.env.clipboard.writeText(text);
        }
    } catch {
        // A serialization or clipboard error must not expose document contents.
        void vscode.window.showErrorMessage(vscode.l10n.t('An unexpected error occurred'));
    }
}

/** Registers the native cell menu action, validating its webview-supplied address before copying. */
export function registerTableCellClipboardCommand(context: vscode.ExtensionContext): void {
    context.subscriptions.push(
        vscode.commands.registerCommand(
            'vscode-documentdb.command.collectionView.context.copyCellValue',
            async (menuContext: unknown): Promise<void> => {
                const parsed = menuContextSchema.safeParse(menuContext);
                if (parsed.success) {
                    await copyTableCellValue(parsed.data.collectionViewSessionId, parsed.data);
                }
            },
        ),
    );
}

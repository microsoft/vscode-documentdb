/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { z } from 'zod';
import { ClusterSession } from '../../../documentdb/ClusterSession';
import { GridValueNotCopyableError } from '../../../utils/documentGrid/formatGridValue';
import { type GridCellAddress, type GridValueCopyFormat } from '../../../utils/documentGrid/types';

const pageAddressSchema = z.object({
    pageId: z.string().uuid(),
});
const tableCellAddressSchema = pageAddressSchema.extend({
    view: z.literal('table'),
    rowIndex: z.number().int().nonnegative(),
    columnIndex: z.number().int().nonnegative(),
});
const treeCellAddressSchema = pageAddressSchema.extend({
    view: z.literal('tree'),
    nodeIndex: z.number().int().nonnegative(),
    column: z.enum(['field', 'value', 'type']),
});
export const gridCellAddressSchema = z.discriminatedUnion('view', [tableCellAddressSchema, treeCellAddressSchema]);
const menuSessionSchema = z.object({
    collectionViewSessionId: z.string(),
});
const columnMenuContextSchema = z.object({
    collectionViewColumnHeader: z.literal(true),
    collectionViewColumnLabel: z.string(),
});

/** Copies one cached cell value without refetching; unresolvable addresses leave the clipboard unchanged. */
export async function copyGridCell(
    sessionId: string,
    address: GridCellAddress,
    format?: GridValueCopyFormat,
): Promise<void> {
    await writeCopyText(() => ClusterSession._sessions.get(sessionId)?.getGridCellCopyText(address, format));
}

async function writeCopyText(resolveText: () => string | undefined): Promise<void> {
    try {
        const text = resolveText();
        if (text !== undefined) {
            await vscode.env.clipboard.writeText(text);
        }
    } catch (error) {
        // A serialization or clipboard error must not expose document contents.
        const message =
            error instanceof GridValueNotCopyableError
                ? vscode.l10n.t('Cannot copy a value that contains an invalid date.')
                : vscode.l10n.t('An unexpected error occurred');
        void vscode.window.showErrorMessage(message);
    }
}

export function registerGridClipboardCommands(context: vscode.ExtensionContext): void {
    const prefix = 'vscode-documentdb.command.collectionView.context';
    const commands = [
        { id: 'copyCellValue', kind: 'value', format: 'shell' },
        { id: 'copyShellLiteral', kind: 'value', format: 'shell' },
        { id: 'copyDisplayText', kind: 'value', format: 'display' },
        { id: 'copyCanonicalExtendedJson', kind: 'value', format: 'canonical' },
        { id: 'copyFieldName', kind: 'field' },
        { id: 'copyTypeName', kind: 'type' },
    ] as const;
    for (const command of commands) {
        context.subscriptions.push(
            vscode.commands.registerCommand(`${prefix}.${command.id}`, async (menuContext: unknown): Promise<void> => {
                const session = menuSessionSchema.safeParse(menuContext);
                const address = gridCellAddressSchema.safeParse(menuContext);
                if (session.success && address.success) {
                    const kind = address.data.view === 'table' ? 'value' : address.data.column;
                    if (kind === command.kind) {
                        await copyGridCell(
                            session.data.collectionViewSessionId,
                            address.data,
                            'format' in command ? command.format : undefined,
                        );
                    }
                }
            }),
        );
    }
    context.subscriptions.push(
        vscode.commands.registerCommand(`${prefix}.copyColumnName`, async (menuContext: unknown): Promise<void> => {
            const column = columnMenuContextSchema.safeParse(menuContext);
            if (column.success) {
                await writeCopyText(() => column.data.collectionViewColumnLabel);
            }
        }),
    );
}

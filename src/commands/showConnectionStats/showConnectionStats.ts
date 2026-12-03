/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type IActionContext } from '@microsoft/vscode-azext-utils';
import { AuthMethodId } from '../../documentdb/auth/AuthMethodId';
import { ClustersClient } from '../../documentdb/ClustersClient';
import { ext } from '../../extensionVariables';

function formatEntraExpiry(expiresAt: string | undefined, now: number): string {
    if (expiresAt === undefined) {
        return '(not available)';
    }

    const remainingMs = Date.parse(expiresAt) - now;
    if (remainingMs <= 0) {
        return `${expiresAt} (expired)`;
    }

    const seconds = Math.ceil(remainingMs / 1000);
    const remaining = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
        .map((part) => String(part).padStart(2, '0'))
        .join(':');
    return `${expiresAt} (in ${remaining})`;
}

export function showConnectionStats(_context: IActionContext): void {
    const snapshot = ClustersClient.getDiagnosticsSnapshot();
    const now = Date.now();
    const entryLabel = snapshot.length === 1 ? 'entry' : 'entries';
    const lines = [
        `CONNECTION CLIENT SESSIONS · ${String(snapshot.length)} ${entryLabel} · Extension host`,
        'Socket counts: (not available); each cached client can own multiple sockets.',
        'For workers, use DocumentDB Developer: Show Shell and Playground Sessions.',
    ];

    for (const [index, { client, pending, held, lastFailedStartupId }] of snapshot.entries()) {
        const clientState = client?.state ?? '(not available)';
        let status = clientState;
        if (!client && pending) {
            status = pending.superseded ? 'startup superseded' : 'startup pending';
        }
        lines.push('', `--- Connection ${String(index + 1)} · ${status} ---`, `   • Client state: ${clientState}`);
        if (client) {
            lines.push(
                `   • Generation: ${String(client.generation)}`,
                `   • Age (ms): ${String(client.ageMs)}`,
                `   • Auth method: ${client.authMethod ?? '(not available)'}`,
                `   • Startup ID: ${client.startupId ?? '(not available)'}`,
                `   • Socket trace: ${String(client.socketTrace)}`,
            );
        }
        if (client?.authMethod === AuthMethodId.MicrosoftEntraID) {
            lines.push(`   • Last Entra token expires at: ${formatEntraExpiry(client.lastEntraTokenExpiresAt, now)}`);
        }
        if (pending) {
            lines.push(
                `   • Pending state: ${pending.superseded ? 'superseded' : 'current'}`,
                `   • Pending startup ID: ${pending.startupId}`,
            );
        }
        if (held) {
            lines.push(`   • Held reason: ${held}`);
        }
        if (lastFailedStartupId) {
            lines.push(`   • Last failed startup ID: ${lastFailedStartupId}`);
        }
    }
    ext.outputChannel.appendLog(lines.join('\n'));
    ext.outputChannel.show();
}

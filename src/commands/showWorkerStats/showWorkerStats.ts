/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type IActionContext } from '@microsoft/vscode-azext-utils';
import { getRegisteredShellTerminals } from '../../documentdb/shell/ShellTerminalLinkProvider';
import { ext } from '../../extensionVariables';
import { getPlaygroundEvaluators } from '../playground/executePlaygroundCode';

/**
 * Command handler: Show worker thread statistics in the output channel.
 * Displays all playground workers (one per cluster) and all active interactive shell sessions.
 */
export function showWorkerStats(_context: IActionContext): void {
    const evaluators = getPlaygroundEvaluators();
    const shellTerminals = getRegisteredShellTerminals();
    const lines = [
        `SHELL AND PLAYGROUND SESSIONS · ${String(shellTerminals.length)} Shell · ${String(evaluators.size)} Playground`,
    ];

    for (const [index, { terminal, info }] of shellTerminals.entries()) {
        lines.push(
            '',
            `--- Shell ${String(index + 1)} · ${info.workerState} ---`,
            `   • Terminal: ${terminal.name}`,
            `   • Cluster: ${info.clusterDisplayName}`,
            `   • Cluster ID: ${info.clusterId}`,
            `   • Database: ${info.activeDatabase || '(not available)'}`,
            `   • Worker state: ${info.workerState}`,
            `   • Initialized: ${info.isInitialized ? 'yes' : 'no'}`,
            `   • Evaluating: ${info.isEvaluating ? 'yes' : 'no'}`,
            `   • Auth method: ${info.authMethod ?? '(not available)'}`,
            `   • Username: ${info.username ?? '(not available)'}`,
        );
    }

    for (const [index, [clusterId, evaluator]] of Array.from(evaluators).entries()) {
        const workerState = evaluator.workerState;
        lines.push(
            '',
            `--- Playground ${String(index + 1)} · ${workerState} ---`,
            `   • Cluster ID: ${clusterId}`,
            `   • Worker alive: ${evaluator.isAlive ? 'yes' : 'no'}`,
            `   • Worker state: ${workerState}`,
            `   • Session ID: ${evaluator.sessionId ?? '(not available)'}`,
            `   • Evaluations this session: ${String(evaluator.sessionEvalCount)}`,
            `   • Auth method: ${evaluator.sessionAuthMethod ?? '(not available)'}`,
            `   • Last init duration (ms): ${String(evaluator.lastInitDurationMs)}`,
        );
    }

    ext.outputChannel.appendLog(lines.join('\n'));
    ext.outputChannel.show();
}

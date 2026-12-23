/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type Share } from './CliSharingService';

/** Texts that leave the extension: command lines for terminals and the prompt for an agent. */

/** One line of plain text from a name that someone else may have chosen. */
export function toPlainText(text: string, maxLength = 100): string {
    const line = text.replace(/[\p{C}\p{Zl}\p{Zp}\s]+/gu, ' ').trim();
    return line.length > maxLength ? `${line.slice(0, maxLength - 1)}…` : line;
}

/** The same for a VS Code message, which would turn `[text](command:...)` into a link. */
export function toMessageText(text: string, maxLength = 80): string {
    return toPlainText(text, maxLength).replace(/\]\(/g, '] (');
}

/**
 * A program path that PowerShell and Bash both run as written. Both read `C:/'Program Files'/x.exe`
 * as one word, while a path quoted as a whole is only a string in PowerShell.
 */
export function toCommandWord(programPath: string, platform: NodeJS.Platform = process.platform): string {
    const normalized = platform === 'win32' ? programPath.replace(/\\/g, '/') : programPath;
    return normalized
        .split('/')
        .map((segment) =>
            /^[\w.:+-]*$/.test(segment)
                ? segment
                : // PowerShell also ends a string at a curly quote.
                  segment.replace(/['\u2018-\u201b]+|[^'\u2018-\u201b]+/g, (part) =>
                      /['\u2018-\u201b]/.test(part) ? `"${part}"` : `'${part}'`,
                  ),
        )
        .join('/');
}

export function quoteForPowerShell(text: string): string {
    return `'${text.replace(/['\u2018-\u201b]/g, '$&$&')}'`;
}

export function quoteForSh(text: string): string {
    return `'${text.replace(/'/g, "'\\''")}'`;
}

/** English on purpose: agents and the CLI's own guide use it. */
export function buildAgentPrompt(share: Share, command: string): string {
    const session = `--session ${share.sessionName} --agent-mode`;
    const quoted = (text: string): string => `"${toPlainText(text).replace(/["`]/g, "'")}"`;
    return [
        `Use my DocumentDB session ${share.sessionName}. It is the connection ${quoted(share.connectionName)}: server ${quoted(share.target)}, user ${quoted(share.user)}.`,
        '',
        `The command is: ${command}`,
        `First run it with --skill and read the guide. Add ${session} to every command except --skill.`,
        'Where the guide or a reply says documentdb, use the command above. Keep the rest of next.argv unchanged.',
        share.writesAllowed
            ? 'Some changes run without asking me. Any other change waits until I approve it.'
            : 'Each change waits until I approve it.',
        'When a change waits, do what next says, but do not send me its message or command line. Only tell me to select "Review in Terminal" in VS Code.',
        'If the session has ended, or a reply names another server or user, stop and tell me. Never start another session and never sign in.',
        '',
        'Task: ',
    ].join('\n');
}

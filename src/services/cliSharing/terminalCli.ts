/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { type CliProgram } from './cliProgram';
import { quoteForPowerShell, quoteForSh, toCommandWord } from './shareTexts';

/**
 * The CLI as a person or an agent runs it in a terminal. A script needs a Node.js there: VS Code's
 * own on macOS and Linux, and `node` on Windows, where VS Code's cannot read from a terminal.
 */
export interface TerminalCli {
    /** Runs as written in PowerShell and in Bash. */
    readonly command: string;
    /** Folder in which a program called `documentdb` runs the CLI. */
    readonly directory: string;
    readonly shell: { readonly path: string; readonly argsFor: (args: readonly string[]) => string[] };
}

interface Shim {
    readonly name: string;
    readonly content: string;
}

function windowsShims(words: readonly string[]): Shim[] {
    const cmd = words.map((word) => `"${word.replace(/%/g, '%%')}"`).join(' ');
    // Command Prompt reads a batch file in the code page of its window.
    const codePage = /[^\x20-\x7e]/.test(cmd) ? 'chcp 65001 >nul\r\n' : '';
    const ps = `& ${words.map(quoteForPowerShell).join(' ')} @args`;
    const sh = words.map((word) => quoteForSh(word.replace(/\\/g, '/'))).join(' ');
    return [
        { name: 'documentdb.cmd', content: `@echo off\r\n${codePage}${cmd} %*\r\n` },
        {
            name: 'documentdb.ps1',
            // The mark lets Windows PowerShell read a path with letters outside ASCII.
            content: `\ufeffif ($MyInvocation.ExpectingInput) { $input | ${ps} } else { ${ps} }\r\nexit $LASTEXITCODE\r\n`,
        },
        { name: 'documentdb', content: `#!/bin/sh\nexec ${sh} "$@"\n` },
    ];
}

async function writeShims(directory: string, shims: readonly Shim[]): Promise<void> {
    await fs.mkdir(directory, { recursive: true });
    for (const { name, content } of shims) {
        await fs.writeFile(path.join(directory, name), content, { mode: 0o755 });
    }
}

export async function prepareTerminalCli(
    program: CliProgram,
    storageDirectory: string,
    platform: NodeJS.Platform = process.platform,
): Promise<TerminalCli> {
    const windows = platform === 'win32';
    const shimDirectory = path.join(storageDirectory, 'cli');
    let directory = shimDirectory;
    let words = [program.path];

    if (!program.isScript && /^documentdb(\.exe)?$/i.test(path.basename(program.path))) {
        directory = path.dirname(program.path);
    } else if (windows) {
        words = program.isScript ? ['node', program.path] : [program.path];
        await writeShims(shimDirectory, windowsShims(words));
    } else {
        const variables = Object.entries(program.env).map(([name, value]) => `${name}=${quoteForSh(value)} `);
        const command = [program.file, ...program.args].map(quoteForSh).join(' ');
        await writeShims(shimDirectory, [
            { name: 'documentdb', content: `#!/bin/sh\n${variables.join('')}exec ${command} "$@"\n` },
        ]);
        words = [path.join(shimDirectory, 'documentdb')];
    }

    return {
        command: words.map((word) => toCommandWord(word, platform)).join(' '),
        directory,
        shell: windows ? powerShell(words) : posixShell(words),
    };
}

/** Shells that skip the person's profile, so that nothing there changes what runs. */
function powerShell(words: readonly string[]): TerminalCli['shell'] {
    const root = process.env.SystemRoot ?? 'C:\\Windows';
    return {
        path: path.win32.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
        argsFor: (args) => [
            '-NoLogo',
            '-NoProfile',
            '-NoExit',
            '-Command',
            `& ${[...words, ...args].map(quoteForPowerShell).join(' ')}`,
        ],
    };
}

function posixShell(words: readonly string[]): TerminalCli['shell'] {
    return {
        path: '/bin/sh',
        argsFor: (args) => ['-c', `${[...words, ...args].map(quoteForSh).join(' ')}; exec "\${SHELL:-/bin/sh}"`],
    };
}

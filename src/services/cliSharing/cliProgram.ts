/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

/** How to run the CLI named by `documentDB.cli.path`. */
export interface CliProgram {
    /** The path from the setting. */
    readonly path: string;
    /** A `.cjs` or `.js` file, which needs a Node.js to run it. */
    readonly isScript: boolean;
    readonly file: string;
    readonly args: readonly string[];
    readonly env: Readonly<Record<string, string>>;
    /** Changes when the file is replaced, so that a new build is checked again. */
    readonly version: string;
}

export type CliProgramResult =
    | { readonly kind: 'found'; readonly program: CliProgram }
    | { readonly kind: 'notAbsolute' }
    | { readonly kind: 'missing' };

export async function resolveCliProgram(cliPath: string): Promise<CliProgramResult> {
    if (!path.isAbsolute(cliPath)) {
        return { kind: 'notAbsolute' };
    }
    let version: string;
    try {
        const stats = await fs.stat(cliPath);
        if (!stats.isFile()) {
            return { kind: 'missing' };
        }
        version = `${stats.mtimeMs}:${stats.size}`;
    } catch {
        return { kind: 'missing' };
    }
    const isScript = /\.c?js$/i.test(cliPath);
    return {
        kind: 'found',
        program: {
            path: cliPath,
            isScript,
            file: isScript ? process.execPath : cliPath,
            args: isScript ? [cliPath] : [],
            env: isScript ? { ELECTRON_RUN_AS_NODE: '1' } : {},
            version,
        },
    };
}

/** Variables that would change how the CLI runs or which session it uses. */
const DROPPED_VARIABLES = /^(ELECTRON_|VSCODE_|DOCUMENTDB_(AGENT|SESSION|CLIENT|UI)$)/i;

function cliEnvironment(program: CliProgram): NodeJS.ProcessEnv {
    const inherited = Object.entries(process.env).filter(([name]) => !DROPPED_VARIABLES.test(name));
    return { ...Object.fromEntries(inherited), ...program.env };
}

export type CliReply =
    | { readonly kind: 'json'; readonly value: unknown }
    | { readonly kind: 'notRunnable' }
    | { readonly kind: 'timeout' }
    | { readonly kind: 'malformed' };

export interface CliRunOptions {
    readonly timeoutMs: number;
    /** Written to stdin and nowhere else. */
    readonly stdin?: string;
}

export type CliRunner = (program: CliProgram, args: readonly string[], options: CliRunOptions) => Promise<CliReply>;

const MAX_OUTPUT_BYTES = 32 * 1024 * 1024;

/** Runs one CLI command without a shell and returns its JSON reply. Its other output is dropped. */
export const runCli: CliRunner = async (program, args, options) =>
    new Promise<CliReply>((resolve) => {
        let child: ReturnType<typeof spawn>;
        try {
            child = spawn(program.file, [...program.args, ...args], {
                cwd: os.homedir(),
                env: cliEnvironment(program),
                shell: false,
                stdio: ['pipe', 'pipe', 'ignore'],
                windowsHide: true,
            });
        } catch {
            resolve({ kind: 'notRunnable' });
            return;
        }

        const chunks: Buffer[] = [];
        let size = 0;
        const finish = (reply: CliReply): void => {
            clearTimeout(timer);
            resolve(reply);
        };
        const timer = setTimeout(() => {
            finish({ kind: 'timeout' });
            child.kill();
        }, options.timeoutMs);

        child.on('error', () => finish({ kind: 'notRunnable' }));
        child.stdout?.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > MAX_OUTPUT_BYTES) {
                finish({ kind: 'malformed' });
                child.kill();
                return;
            }
            chunks.push(chunk);
        });
        child.on('close', () => {
            try {
                finish({ kind: 'json', value: JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown });
            } catch {
                finish({ kind: 'malformed' });
            }
        });
        // The CLI may exit before it reads its input.
        child.stdin?.on('error', () => undefined);
        child.stdin?.end(options.stdin ?? '');
    });

/** Repeats a stop until it has ended the session, or until no start could still open one. */
const STOP_SCRIPT = `
const { spawnSync } = require('node:child_process');
const [file, ...args] = process.argv.slice(1);
const until = Date.now() + 75000;
(function stop() {
    const { stdout } = spawnSync(file, args, { encoding: 'utf8', timeout: 15000, windowsHide: true });
    try {
        if (JSON.parse(stdout).result.ended === true) return;
    } catch {}
    if (Date.now() < until) setTimeout(stop, 1000);
})();
`;

/** Ends a session that may still be opening, from a process that outlives this window. */
export function stopInBackground(program: CliProgram, stopArgs: readonly string[]): void {
    try {
        const child = spawn(process.execPath, ['-e', STOP_SCRIPT, program.file, ...program.args, ...stopArgs], {
            cwd: os.homedir(),
            env: { ...cliEnvironment(program), ELECTRON_RUN_AS_NODE: '1' },
            detached: true,
            stdio: 'ignore',
            windowsHide: true,
        });
        child.on('error', () => undefined);
        child.unref();
    } catch {
        // Best effort: the session still ends by its idle limit.
    }
}

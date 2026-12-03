/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Captures the `--vscode-*` webview variables of real VS Code themes from an installed VS Code.
//
//   node capture-themes.mjs --code "<path to Code.exe>" --out captures/vscode-<version>
//
// Each theme runs in its own throwaway user-data and extensions directory, so the operator's own
// profile and `workbench.colorTheme` are never read or changed. See README.md for the recipe.

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const probe = path.join(here, 'probe-extension');

// label -> the exact `workbench.colorTheme` value (theme id/label as VS Code stores it).
const themes = {
    'light-2026': 'Light 2026',
    'dark-2026': 'Dark 2026',
    'hc-dark': 'Default High Contrast',
    'hc-light': 'Default High Contrast Light',
};

function arg(name) {
    const i = process.argv.indexOf(`--${name}`);
    return i >= 0 ? process.argv[i + 1] : undefined;
}

const code =
    arg('code') ??
    (process.platform === 'win32'
        ? path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Microsoft VS Code', 'Code.exe')
        : undefined);
const out = arg('out');
const only = arg('only');
if (!code || !fs.existsSync(code) || !out) {
    console.error(
        'Usage: node capture-themes.mjs --code <path to VS Code executable> --out <output dir> [--only <label>]',
    );
    process.exit(2);
}
fs.mkdirSync(out, { recursive: true });

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'a11y-theme-capture-'));

async function capture(label, theme) {
    const userData = path.join(work, label, 'user-data');
    const extensions = path.join(work, label, 'extensions');
    fs.mkdirSync(path.join(userData, 'User'), { recursive: true });
    fs.mkdirSync(extensions, { recursive: true });
    fs.writeFileSync(
        path.join(userData, 'User', 'settings.json'),
        JSON.stringify(
            {
                'workbench.colorTheme': theme,
                'workbench.startupEditor': 'none',
                'update.mode': 'none',
                'telemetry.telemetryLevel': 'off',
                // Keep the OS appearance from replacing the theme under test.
                'window.autoDetectColorScheme': false,
                'window.autoDetectHighContrast': false,
                'extensions.autoUpdate': 'off',
                'security.workspace.trust.enabled': false,
            },
            null,
            4,
        ),
    );

    const done = path.join(out, `${label}.done`);
    fs.rmSync(done, { force: true });

    const env = { ...process.env, PROBE_OUT: path.resolve(out), PROBE_LABEL: label };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(
        code,
        [
            '--user-data-dir',
            userData,
            '--extensions-dir',
            extensions,
            '--extensionDevelopmentPath',
            probe,
            '--new-window',
        ],
        { env, stdio: 'ignore' },
    );

    try {
        const deadline = Date.now() + 120_000;
        while (!fs.existsSync(done)) {
            if (Date.now() > deadline) {
                throw new Error(`Timed out waiting for the ${label} capture.`);
            }
            await new Promise((resolve) => setTimeout(resolve, 500));
        }
    } finally {
        if (child.pid) {
            // Kill only the process tree we started.
            spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
        }
    }
    fs.rmSync(done, { force: true });
    console.log(`captured ${label} (${theme})`);
}

try {
    for (const [label, theme] of Object.entries(themes)) {
        if (!only || only === label) {
            await capture(label, theme);
        }
    }
} finally {
    fs.rmSync(work, { recursive: true, force: true });
}

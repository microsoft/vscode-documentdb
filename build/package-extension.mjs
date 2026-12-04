/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'dist');

function run(label, cli, args, cwd) {
    const { error, signal, status } = spawnSync(process.execPath, [cli, ...args], {
        cwd,
        shell: false,
        stdio: 'inherit',
    });
    if (error) {
        throw new Error(`Could not start ${label}: ${error.message}`, { cause: error });
    }
    if (signal) {
        console.error(`${label} terminated by ${signal}`);
        return 1;
    }
    if (status !== 0) {
        console.error(`${label} exited with code ${status}`);
    }
    return status ?? 1;
}

function packageExtension(args) {
    const npmCli = process.env.npm_execpath;
    if (!npmCli) {
        throw new Error('Use npm run package or npm run package-prerelease.');
    }
    const prerelease = args.length === 1 && args[0] === '--pre-release';
    if (args.length > 0 && !prerelease) {
        throw new Error(`Unexpected packaging arguments: ${args.join(' ')}`);
    }
    const vsceCli = createRequire(import.meta.url).resolve('@vscode/vsce/vsce');
    const buildStatus = run('npm run build-prod', npmCli, ['run', 'build-prod'], root);
    if (buildStatus !== 0) {
        return buildStatus;
    }

    const manifestFile = path.join(dist, 'package.json');
    const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
    delete manifest.scripts?.['vscode:prepublish'];
    writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);

    const suffix = prerelease ? '-pre-release' : '';
    const output = path.join(root, `${manifest.name}-${manifest.version}${suffix}.vsix`);
    const vsceArgs = ['package', ...(prerelease ? ['--pre-release'] : []), '--no-dependencies', '--out', output];
    return run('vsce package', vsceCli, vsceArgs, dist);
}

try {
    process.exitCode = packageExtension(process.argv.slice(2));
} catch (error) {
    console.error(`VSIX packaging failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as path from 'path';
import { type Logger, type Plugin, type ResolvedConfig } from 'vite';
import { defineConfig } from 'vitest/config';

const repoRoot = __dirname;

// Some dependencies (the ESM build of @microsoft/vscode-azext-utils) reference source maps they do
// not ship, and Vite warns once per inlined file. Vitest replaces `customLogger`, so this plugin
// wraps the resolved logger instead. It drops only that warning, and only for node_modules files.
const quietMissingDependencySourceMaps: Plugin = {
    name: 'documentdb:quiet-missing-dependency-source-maps',
    configResolved(config: ResolvedConfig): void {
        const warn = config.logger.warn.bind(config.logger) as Logger['warn'];
        config.logger.warn = (message, options): void => {
            if (message.startsWith('Failed to load source map for') && message.includes('/node_modules/')) {
                return;
            }
            warn(message, options);
        };
    },
};

// Jest's 5 s default never applied to synchronous tests, and Vite's first transform of a large
// import (the fluentui component tree) costs seconds that Jest did not. 15 s, as in Cosmos DB.
// Inline projects do not inherit root `test` options, so every project sets it.
const testTimeout = 15_000;

// Vitest 4's defaults, pinned: test/vitest/setup.ts patches Node's CommonJS loader, which stays per
// test file only because each file gets a fresh child process. Not inherited either, as above.
const pool = 'forks';
const isolate = true;

const packageRoot = (name: string): string => path.join(repoRoot, 'packages', name);

export default defineConfig({
    test: {
        // Every CPU in CI, where the Unit tests job has the runner to itself (decision 0014); a
        // quarter locally, the former Jest cap, so the machine stays usable.
        maxWorkers: process.env.CI ? '100%' : '25%',
        projects: [
            {
                plugins: [quietMissingDependencySourceMaps],
                // Replaces the Jest `extension` and `extension-webview` projects. Node is the default;
                // React component tests opt into a DOM with a `// @vitest-environment jsdom` docblock.
                resolve: {
                    alias: [
                        { find: /^vscode$/, replacement: path.join(repoRoot, 'test/vitest/vscode.ts') },
                        // `bson` ships separate ESM and CommonJS builds. CommonJS dependencies (the
                        // driver, shell-bson-parser, our packages' dist) `require` the CommonJS one, so
                        // ESM importers are pointed at it too: one copy, and `instanceof` holds, as
                        // under Jest. Node shares the module between `import` and `require`.
                        { find: /^bson$/, replacement: require.resolve('bson') },
                    ],
                },
                test: {
                    name: 'extension',
                    root: repoRoot,
                    testTimeout,
                    pool,
                    isolate,
                    environment: 'node',
                    include: ['src/**/*.test.{ts,tsx}'],
                    // Lets CommonJS dependencies `require('vscode')` and get the aliased mock above.
                    setupFiles: [path.join(repoRoot, 'test/vitest/setup.ts')],
                    server: {
                        deps: {
                            // Our workspace packages need no entry here: their symlinks resolve to
                            // `packages/*`, outside `node_modules`, and Vitest inlines such files. That
                            // matters for `@microsoft/vscode-ext-webview-fluentui` with older supported
                            // Fluent versions, which plain Node cannot load. A copy installed from the
                            // registry may need `inline`; see the package README.
                            //
                            // `@azure/identity` and `@azure/msal-node` are inlined so `vi.resetModules()`
                            // reloads them, as `jest.resetModules()` did: the managed-identity endpoint
                            // harness re-imports them per test to pick up new IDENTITY_* variables, and
                            // modules Node loads directly survive a reset.
                            inline: ['@azure/identity', '@azure/msal-node'],
                        },
                    },
                },
            },
            {
                resolve: {
                    alias: [{ find: /^vscode$/, replacement: path.join(repoRoot, 'test/vitest/vscode.ts') }],
                },
                test: {
                    name: 'vscode-ext-tasks',
                    root: packageRoot('vscode-ext-tasks'),
                    testTimeout,
                    pool,
                    isolate,
                    environment: 'node',
                    include: ['src/**/*.test.{ts,tsx}'],
                },
            },
            {
                test: {
                    name: 'vscode-ext-tasks-data-transfer',
                    root: packageRoot('vscode-ext-tasks-data-transfer'),
                    testTimeout,
                    pool,
                    isolate,
                    environment: 'node',
                    include: ['src/**/*.test.{ts,tsx}'],
                },
            },
            {
                test: {
                    name: 'documentdb-js-schema-analyzer',
                    root: packageRoot('documentdb-js-schema-analyzer'),
                    testTimeout,
                    pool,
                    isolate,
                    environment: 'node',
                    include: ['test/**/*.test.{ts,tsx}'],
                },
            },
            {
                test: {
                    name: 'documentdb-js-operator-registry',
                    root: packageRoot('documentdb-js-operator-registry'),
                    testTimeout,
                    pool,
                    isolate,
                    environment: 'node',
                    include: ['src/**/*.test.{ts,tsx}'],
                },
            },
            {
                // Not part of the former Jest root projects (it only ran through the package's own `npm test`).
                test: {
                    name: 'documentdb-js-shell-api-types',
                    root: packageRoot('documentdb-js-shell-api-types'),
                    testTimeout,
                    pool,
                    isolate,
                    environment: 'node',
                    include: ['src/**/*.test.{ts,tsx}'],
                },
            },
            {
                test: {
                    name: 'documentdb-js-shell-runtime',
                    root: packageRoot('documentdb-js-shell-runtime'),
                    testTimeout,
                    pool,
                    isolate,
                    environment: 'node',
                    include: ['src/**/*.test.{ts,tsx}'],
                },
            },
            {
                test: {
                    name: 'documentdb-js-srv-resolver',
                    root: packageRoot('documentdb-js-srv-resolver'),
                    testTimeout,
                    pool,
                    isolate,
                    environment: 'node',
                    include: ['src/**/*.test.{ts,tsx}'],
                },
            },
            {
                test: {
                    name: 'documentdb-js-connection-diagnostics',
                    root: packageRoot('documentdb-js-connection-diagnostics'),
                    testTimeout,
                    pool,
                    isolate,
                    environment: 'node',
                    include: ['src/**/*.test.{ts,tsx}'],
                },
            },
            {
                // The host facade imports `vscode` at runtime; the package keeps its own minimal stub.
                resolve: {
                    alias: [
                        {
                            find: /^vscode$/,
                            replacement: path.join(packageRoot('vscode-ext-webview'), 'src/testing/vscodeStub.ts'),
                        },
                    ],
                },
                test: {
                    name: 'vscode-ext-webview',
                    root: packageRoot('vscode-ext-webview'),
                    testTimeout,
                    pool,
                    isolate,
                    environment: 'node',
                    include: ['src/**/*.test.{ts,tsx}'],
                },
            },
            {
                // Every test in this package needs a DOM (theming reads `document.body`), so the whole
                // project runs under jsdom, as its Jest project did.
                test: {
                    name: 'vscode-ext-webview-fluentui',
                    root: packageRoot('vscode-ext-webview-fluentui'),
                    testTimeout,
                    pool,
                    isolate,
                    environment: 'jsdom',
                    include: ['src/**/*.test.{ts,tsx}'],
                },
            },
        ],
    },
});

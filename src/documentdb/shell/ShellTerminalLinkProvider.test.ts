/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createTestActionContext } from '@microsoft/vscode-azext-utils';
import { EJSON } from 'bson';
import { createTextDocument } from 'jest-mock-vscode';
import * as vscode from 'vscode';
import { HelpProvider } from '../../../packages/documentdb-js-shell-runtime/src/HelpProvider';
import { newPlaygroundWithContent, type NewPlaygroundWithContentParams } from '../../commands/playground/newPlayground';
import { ClustersClient } from '../ClustersClient';
import { PlaygroundService } from '../playground/PlaygroundService';
import { PLAYGROUND_LANGUAGE_ID } from '../playground/constants';
import { ShellOutputFormatter } from './ShellOutputFormatter';
import {
    ACTION_LINE_PREFIX,
    HELP_SETTINGS_QUERIES,
    PLAYGROUND_ACTION_PREFIX,
    registerShellTerminal,
    SETTINGS_ACTION_PREFIX,
    ShellTerminalLinkProvider,
    unregisterShellTerminal,
    type ShellTerminalInfo,
} from './ShellTerminalLinkProvider';

/** Build a mock ShellTerminalInfo with sensible defaults. */
function mockShellInfo(clusterId: string): ShellTerminalInfo {
    return {
        clusterId,
        clusterDisplayName: 'TestCluster',
        activeDatabase: 'testdb',
        isInitialized: true,
        isEvaluating: false,
        workerState: 'ready',
        authMethod: 'NativeAuth',
        username: 'admin',
    };
}

describe('ShellTerminalLinkProvider', () => {
    let provider: ShellTerminalLinkProvider;
    let mockTerminal: vscode.Terminal;

    beforeEach(() => {
        vi.clearAllMocks();
        provider = new ShellTerminalLinkProvider();

        // Create a mock terminal
        mockTerminal = {
            name: 'DocumentDB: TestCluster/testdb',
        } as unknown as vscode.Terminal;
    });

    afterEach(() => {
        unregisterShellTerminal(mockTerminal);
    });

    describe('provideTerminalLinks', () => {
        it('should return empty array for non-shell terminals', () => {
            const context = {
                terminal: { name: 'bash' } as unknown as vscode.Terminal,
                line: `${ACTION_LINE_PREFIX}[mydb.users]`,
            } as vscode.TerminalLinkContext;

            const links = provider.provideTerminalLinks(context);
            expect(links).toEqual([]);
        });

        it('should return empty array when line does not match action pattern', () => {
            registerShellTerminal(mockTerminal, () => mockShellInfo('test-id'));

            const context = {
                terminal: mockTerminal,
                line: '  "name": "Alice"',
            } as vscode.TerminalLinkContext;

            const links = provider.provideTerminalLinks(context);
            expect(links).toEqual([]);
        });

        it('should detect action line and return a link', () => {
            registerShellTerminal(mockTerminal, () => mockShellInfo('test-cluster-id'));

            const actionLine = `${ACTION_LINE_PREFIX}[mydb.users]`;
            const context = {
                terminal: mockTerminal,
                line: actionLine,
            } as vscode.TerminalLinkContext;

            const links = provider.provideTerminalLinks(context);
            expect(links).toHaveLength(1);
            expect(links[0]).toMatchObject({
                linkType: 'collectionView',
                databaseName: 'mydb',
                collectionName: 'users',
                clusterId: 'test-cluster-id',
            });
        });

        it('should handle collection names with dots', () => {
            registerShellTerminal(mockTerminal, () => mockShellInfo('test-id'));

            const actionLine = `${ACTION_LINE_PREFIX}[analytics.events.2024]`;
            const context = {
                terminal: mockTerminal,
                line: actionLine,
            } as vscode.TerminalLinkContext;

            const links = provider.provideTerminalLinks(context);
            expect(links).toHaveLength(1);
            // First dot separates db from collection; rest belongs to collection name
            expect(links[0]).toMatchObject({
                linkType: 'collectionView',
                databaseName: 'analytics',
                collectionName: 'events.2024',
            });
        });

        it('should handle collection names with parentheses', () => {
            registerShellTerminal(mockTerminal, () => mockShellInfo('test-id'));

            const actionLine = `${ACTION_LINE_PREFIX}[mydb.stores (10)]`;
            const context = {
                terminal: mockTerminal,
                line: actionLine,
            } as vscode.TerminalLinkContext;

            const links = provider.provideTerminalLinks(context);
            expect(links).toHaveLength(1);
            expect(links[0]).toMatchObject({
                linkType: 'collectionView',
                databaseName: 'mydb',
                collectionName: 'stores (10)',
            });
        });

        it('should handle collection names with spaces', () => {
            registerShellTerminal(mockTerminal, () => mockShellInfo('test-id'));

            const actionLine = `${ACTION_LINE_PREFIX}[mydb.my collection]`;
            const context = {
                terminal: mockTerminal,
                line: actionLine,
            } as vscode.TerminalLinkContext;

            const links = provider.provideTerminalLinks(context);
            expect(links).toHaveLength(1);
            expect(links[0]).toMatchObject({
                linkType: 'collectionView',
                databaseName: 'mydb',
                collectionName: 'my collection',
            });
        });

        it('should handle ANSI-wrapped action line (gray color)', () => {
            registerShellTerminal(mockTerminal, () => mockShellInfo('test-id'));

            // Gray ANSI wrapping: \x1b[90m ... \x1b[0m
            const actionLine = `\x1b[90m${ACTION_LINE_PREFIX}[mydb.users]\x1b[0m`;
            const context = {
                terminal: mockTerminal,
                line: actionLine,
            } as vscode.TerminalLinkContext;

            const links = provider.provideTerminalLinks(context);
            expect(links).toHaveLength(1);
            expect(links[0]).toMatchObject({
                linkType: 'collectionView',
                databaseName: 'mydb',
                collectionName: 'users',
            });
        });

        it('should handle underline-wrapped action line', () => {
            registerShellTerminal(mockTerminal, () => mockShellInfo('test-id'));

            // Underline wrapping: \x1b[4m ... \x1b[24m
            const actionLine = `\x1b[4m${ACTION_LINE_PREFIX}[mydb.users]\x1b[24m`;
            const context = {
                terminal: mockTerminal,
                line: actionLine,
            } as vscode.TerminalLinkContext;

            const links = provider.provideTerminalLinks(context);
            expect(links).toHaveLength(1);
            expect(links[0]).toMatchObject({
                linkType: 'collectionView',
                startIndex: 0,
                length: actionLine.length,
                databaseName: 'mydb',
                collectionName: 'users',
            });
        });

        it('should handle gray + underline wrapped action line', () => {
            registerShellTerminal(mockTerminal, () => mockShellInfo('test-id'));

            // Gray wrapping outside, underline inside (matches real output)
            const actionLine = `\x1b[90m\x1b[4m${ACTION_LINE_PREFIX}[mydb.users]\x1b[24m\x1b[0m`;
            const context = {
                terminal: mockTerminal,
                line: actionLine,
            } as vscode.TerminalLinkContext;

            const links = provider.provideTerminalLinks(context);
            expect(links).toHaveLength(1);
            expect(links[0]).toMatchObject({
                linkType: 'collectionView',
                startIndex: 0,
                length: actionLine.length,
                databaseName: 'mydb',
                collectionName: 'users',
            });
        });

        it('should not match partial action line text', () => {
            registerShellTerminal(mockTerminal, () => mockShellInfo('test-id'));

            const context = {
                terminal: mockTerminal,
                line: '[mydb.users]', // Missing � prefix
            } as vscode.TerminalLinkContext;

            const links = provider.provideTerminalLinks(context);
            expect(links).toEqual([]);
        });
    });

    describe('handleTerminalLink', () => {
        it('should execute the open collection view command', () => {
            const spy = vi.spyOn(vscode.commands, 'executeCommand').mockResolvedValue(undefined);

            const link = {
                linkType: 'collectionView' as const,
                startIndex: 0,
                length: 50,
                clusterId: 'my-cluster',
                databaseName: 'mydb',
                collectionName: 'users',
            };

            provider.handleTerminalLink(link as Parameters<typeof provider.handleTerminalLink>[0]);

            // callWithTelemetryAndErrorHandling is async — give it a tick
            return new Promise<void>((resolve) => {
                setTimeout(() => {
                    expect(spy).toHaveBeenCalledWith(
                        'vscode-documentdb.command.internal.containerView.open',
                        expect.objectContaining({
                            clusterId: 'my-cluster',
                            databaseName: 'mydb',
                            collectionName: 'users',
                        }),
                    );
                    spy.mockRestore();
                    resolve();
                }, 50);
            });
        });
    });

    describe('settings links', () => {
        it('should detect settings action line and return a settings link', () => {
            registerShellTerminal(mockTerminal, () => mockShellInfo('test-id'));

            const actionLine = `${SETTINGS_ACTION_PREFIX}[documentDB.connectionTimeout]`;
            const context = {
                terminal: mockTerminal,
                line: actionLine,
            } as vscode.TerminalLinkContext;

            const links = provider.provideTerminalLinks(context);
            expect(links).toHaveLength(1);
            expect(links[0]).toMatchObject({
                linkType: 'settings',
                settingsQuery: 'documentDB.connectionTimeout',
            });
        });

        it('should resolve every generated help marker to a Settings query', () => {
            registerShellTerminal(mockTerminal, () => mockShellInfo('test-id'));
            const helpText = new HelpProvider('shell').getHelpText();
            const markers = [...helpText.matchAll(/⚙ \[([^\]]+)\]/gu)].map((match) => match[1]);

            expect(markers).toEqual(['shellSettings']);
            for (const marker of markers) {
                const settingsQuery = HELP_SETTINGS_QUERIES[marker];
                expect(settingsQuery).toBe('@ext:ms-azuretools.vscode-documentdb documentDB.shell');

                const context = {
                    terminal: mockTerminal,
                    line: `  ${SETTINGS_ACTION_PREFIX}[${marker}] Toggle this setting`,
                } as vscode.TerminalLinkContext;
                expect(provider.provideTerminalLinks(context)).toEqual([
                    expect.objectContaining({ linkType: 'settings', settingsQuery }),
                ]);
            }
        });

        it('should detect the settings marker in formatted structured help', () => {
            registerShellTerminal(mockTerminal, () => mockShellInfo('test-id'));
            const helpResult = new HelpProvider('shell').getHelpResult(120);
            const formattedHelp = new ShellOutputFormatter().formatResult({
                type: helpResult.type,
                printable: EJSON.stringify(helpResult.printable, { relaxed: false }),
                durationMs: helpResult.durationMs,
            });
            const settingsLine = formattedHelp.split('\r\n').find((line) => line.includes('[shellSettings]'));
            expect(settingsLine).toBeDefined();

            const context = {
                terminal: mockTerminal,
                line: settingsLine,
            } as vscode.TerminalLinkContext;

            expect(provider.provideTerminalLinks(context)).toEqual([
                expect.objectContaining({
                    linkType: 'settings',
                    settingsQuery: '@ext:ms-azuretools.vscode-documentdb documentDB.shell',
                }),
            ]);
        });

        it('should leave an unknown compact marker as plain text', () => {
            registerShellTerminal(mockTerminal, () => mockShellInfo('test-id'));

            const context = {
                terminal: mockTerminal,
                line: `  ${SETTINGS_ACTION_PREFIX}[unknownSetting] Unknown setting`,
            } as vscode.TerminalLinkContext;

            expect(provider.provideTerminalLinks(context)).toEqual([]);
        });

        it('should handle ANSI-wrapped settings action line', () => {
            registerShellTerminal(mockTerminal, () => mockShellInfo('test-id'));

            const actionLine = `\x1b[90m${SETTINGS_ACTION_PREFIX}[documentDB.connectionTimeout]\x1b[0m`;
            const context = {
                terminal: mockTerminal,
                line: actionLine,
            } as vscode.TerminalLinkContext;

            const links = provider.provideTerminalLinks(context);
            expect(links).toHaveLength(1);
            expect(links[0]).toMatchObject({
                linkType: 'settings',
                settingsQuery: 'documentDB.connectionTimeout',
            });
        });

        it('should handle underline-wrapped settings action line', () => {
            registerShellTerminal(mockTerminal, () => mockShellInfo('test-id'));

            const actionLine = `\x1b[90m\x1b[4m${SETTINGS_ACTION_PREFIX}[documentDB.connectionTimeout]\x1b[24m\x1b[0m`;
            const context = {
                terminal: mockTerminal,
                line: actionLine,
            } as vscode.TerminalLinkContext;

            const links = provider.provideTerminalLinks(context);
            expect(links).toHaveLength(1);
            expect(links[0]).toMatchObject({
                linkType: 'settings',
                startIndex: 0,
                length: actionLine.length,
                settingsQuery: 'documentDB.connectionTimeout',
            });
        });

        it('should not match settings line for non-shell terminals', () => {
            const context = {
                terminal: { name: 'bash' } as unknown as vscode.Terminal,
                line: `${SETTINGS_ACTION_PREFIX}[documentDB.connectionTimeout]`,
            } as vscode.TerminalLinkContext;

            const links = provider.provideTerminalLinks(context);
            expect(links).toEqual([]);
        });

        it('should execute openSettings command for settings links', () => {
            const spy = vi.spyOn(vscode.commands, 'executeCommand').mockResolvedValue(undefined);

            const link = {
                linkType: 'settings' as const,
                startIndex: 0,
                length: 40,
                settingsQuery: '@ext:ms-azuretools.vscode-documentdb documentDB.shell',
            };

            provider.handleTerminalLink(link as Parameters<typeof provider.handleTerminalLink>[0]);

            return new Promise<void>((resolve) => {
                setTimeout(() => {
                    expect(spy).toHaveBeenCalledWith(
                        'workbench.action.openSettings',
                        '@ext:ms-azuretools.vscode-documentdb documentDB.shell',
                    );
                    spy.mockRestore();
                    resolve();
                }, 50);
            });
        });
    });

    describe('playground links', () => {
        it('should detect playground action line and return a playground link', () => {
            registerShellTerminal(mockTerminal, () => mockShellInfo('test-cluster-id'));

            const actionLine = `${PLAYGROUND_ACTION_PREFIX}[mydb.users]`;
            const context = {
                terminal: mockTerminal,
                line: actionLine,
            } as vscode.TerminalLinkContext;

            const links = provider.provideTerminalLinks(context);
            expect(links).toHaveLength(1);
            expect(links[0]).toMatchObject({
                linkType: 'playground',
                databaseName: 'mydb',
                collectionName: 'users',
                clusterId: 'test-cluster-id',
            });
        });

        it('should detect both collection view and playground links on the same line', () => {
            registerShellTerminal(mockTerminal, () => mockShellInfo('test-cluster-id'));

            const actionLine = `${ACTION_LINE_PREFIX}[mydb.orders]  ${PLAYGROUND_ACTION_PREFIX}[mydb.orders]`;
            const context = {
                terminal: mockTerminal,
                line: actionLine,
            } as vscode.TerminalLinkContext;

            const links = provider.provideTerminalLinks(context);
            expect(links).toHaveLength(2);
            expect(links[0]).toMatchObject({
                linkType: 'collectionView',
                databaseName: 'mydb',
                collectionName: 'orders',
            });
            expect(links[1]).toMatchObject({
                linkType: 'playground',
                databaseName: 'mydb',
                collectionName: 'orders',
            });
        });

        it('should detect both links when each is individually underline-wrapped', () => {
            registerShellTerminal(mockTerminal, () => mockShellInfo('test-cluster-id'));

            // Matches real output: gray wraps the whole line, each link segment is underlined separately
            const collectionPart = `\x1b[90m\x1b[4m${ACTION_LINE_PREFIX}[mydb.orders]\x1b[24m`;
            const playgroundPart = `\x1b[4m${PLAYGROUND_ACTION_PREFIX}[mydb.orders]\x1b[24m\x1b[0m`;
            const actionLine = `${collectionPart}  ${playgroundPart}`;
            const context = {
                terminal: mockTerminal,
                line: actionLine,
            } as vscode.TerminalLinkContext;

            const links = provider.provideTerminalLinks(context);
            expect(links).toHaveLength(2);
            expect(links[0]).toMatchObject({
                linkType: 'collectionView',
                startIndex: 0,
                length: collectionPart.length,
                databaseName: 'mydb',
                collectionName: 'orders',
            });
            expect(links[1]).toMatchObject({
                linkType: 'playground',
                startIndex: collectionPart.length + 2, // +2 for "  " separator
                length: playgroundPart.length,
                databaseName: 'mydb',
                collectionName: 'orders',
            });
        });

        it('should execute the open playground command for playground links', () => {
            const spy = vi.spyOn(vscode.commands, 'executeCommand').mockResolvedValue(undefined);

            const link = {
                linkType: 'playground' as const,
                startIndex: 0,
                length: 50,
                clusterId: 'my-cluster',
                databaseName: 'mydb',
                collectionName: 'users',
            };

            provider.handleTerminalLink(link as Parameters<typeof provider.handleTerminalLink>[0]);

            return new Promise<void>((resolve) => {
                setTimeout(() => {
                    expect(spy).toHaveBeenCalledWith(
                        'vscode-documentdb.command.playground.new.withContent',
                        expect.objectContaining({
                            clusterId: 'my-cluster',
                            databaseName: 'mydb',
                            content: "db.getCollection('users').find({ })",
                            origin: { kind: 'none' },
                        }),
                    );
                    spy.mockRestore();
                    resolve();
                }, 50);
            });
        });
    });

    describe('Playground origin effects', () => {
        let sequence = 0;
        let service: PlaygroundService;
        let document: vscode.TextDocument;
        const identity = {
            kind: 'entra',
            providerId: 'microsoft',
            accountId: 'original-account',
            accountLabel: 'Original account',
            tenantId: 'tenant',
        } as const;

        beforeEach((): void => {
            sequence++;
            const uri = vscode.Uri.parse(`untitled:shell-handoff-${sequence}.documentdb.js`);
            document = createTextDocument(uri, "db.getCollection('users').find({})", PLAYGROUND_LANGUAGE_ID);
            vi.spyOn(vscode.Uri, 'file').mockReturnValue(uri);
            vi.spyOn(vscode.workspace, 'applyEdit').mockClear().mockResolvedValue(true);
            vi.spyOn(vscode.workspace, 'openTextDocument').mockClear().mockResolvedValue(document);
            vi.spyOn(vscode.window, 'showTextDocument')
                .mockClear()
                .mockResolvedValue({ document } as vscode.TextEditor);
            vi.spyOn(vscode.window, 'showWarningMessage').mockClear().mockResolvedValue(undefined);
            vi.spyOn(ClustersClient, 'getBinding').mockReturnValue(undefined);
            vi.spyOn(ClustersClient, 'getExpectedFingerprint').mockReturnValue('original');
            service = PlaygroundService.getInstance();
            vi.spyOn(service, 'setConnectionFromHost');
            vi.spyOn(service, 'removeConnection');
            vi.spyOn(vscode.commands, 'executeCommand')
                .mockClear()
                .mockImplementation(async (_command, ...args) => {
                    await newPlaygroundWithContent(
                        await createTestActionContext(),
                        args[0] as NewPlaygroundWithContentParams,
                    );
                    return undefined;
                });
        });

        afterEach((): void => {
            service.dispose();
            vi.restoreAllMocks();
        });

        it.each(['open', 'show'] as const)(
            'leaves a retained Shell draft unbound when %s pauses across password-only teardown',
            async (boundary): Promise<void> => {
                let current = true;
                let release!: () => void;
                const pause = new Promise<void>((resolve): void => {
                    release = resolve;
                });
                if (boundary === 'open') {
                    vi.mocked(vscode.workspace.openTextDocument).mockImplementationOnce(async () => {
                        await pause;
                        return document;
                    });
                } else {
                    vi.mocked(vscode.window.showTextDocument).mockImplementationOnce(async () => {
                        await pause;
                        return { document } as vscode.TextEditor;
                    });
                }
                const getOrigin = vi.fn(() => ({
                    kind: 'shell' as const,
                    fingerprint: 'original',
                    entraIdentity: identity,
                    isCurrent: () => current,
                }));
                registerShellTerminal(mockTerminal, () => ({
                    ...mockShellInfo('shell-cluster'),
                    getPlaygroundOrigin: getOrigin,
                }));
                const [link] = provider.provideTerminalLinks({
                    terminal: mockTerminal,
                    line: `${PLAYGROUND_ACTION_PREFIX}[mydb.users]`,
                } as vscode.TerminalLinkContext);
                expect(getOrigin).not.toHaveBeenCalled();
                provider.handleTerminalLink(link);
                expect(getOrigin).toHaveBeenCalledOnce();
                await vi.waitFor(() =>
                    expect(
                        boundary === 'open' ? vscode.workspace.openTextDocument : vscode.window.showTextDocument,
                    ).toHaveBeenCalledOnce(),
                );
                current = false;
                release();
                await vi.waitFor(() => expect(vscode.window.showWarningMessage).toHaveBeenCalledOnce());

                expect(service.setConnectionFromHost).not.toHaveBeenCalled();
                expect(service.getConnection(document.uri)).toBeUndefined();
                expect(vscode.window.showTextDocument).toHaveBeenCalledWith(document, { preview: true });
                expect(vscode.commands.executeCommand).toHaveBeenCalledOnce();
            },
        );

        it('captures an old link at click time and never falls back to saved authentication', async (): Promise<void> => {
            let ended = false;
            registerShellTerminal(mockTerminal, () => ({
                ...mockShellInfo('shell-cluster'),
                getPlaygroundOrigin: () =>
                    ended
                        ? { kind: 'none' }
                        : { kind: 'shell', fingerprint: 'original', entraIdentity: identity, isCurrent: () => !ended },
            }));
            const [link] = provider.provideTerminalLinks({
                terminal: mockTerminal,
                line: `${PLAYGROUND_ACTION_PREFIX}[mydb.users]`,
            } as vscode.TerminalLinkContext);
            ended = true;
            provider.handleTerminalLink(link);
            await vi.waitFor(() => expect(vscode.window.showTextDocument).toHaveBeenCalledOnce());
            await vi.waitFor(() => expect(service.removeConnection).toHaveBeenCalledExactlyOnceWith(document.uri));
            expect(service.getConnection(document.uri)).toBeUndefined();
            expect(service.setConnectionFromHost).not.toHaveBeenCalled();
            expect(ClustersClient.getExpectedFingerprint).not.toHaveBeenCalled();
            expect(vscode.commands.executeCommand).toHaveBeenCalledOnce();
        });

        it('preserves the original Shell pin through host-only repair during display', async (): Promise<void> => {
            let release!: () => void;
            const pause = new Promise<void>((resolve): void => {
                release = resolve;
            });
            vi.mocked(vscode.window.showTextDocument).mockImplementationOnce(async () => {
                await pause;
                return { document } as vscode.TextEditor;
            });
            registerShellTerminal(mockTerminal, () => ({
                ...mockShellInfo('shell-cluster'),
                getPlaygroundOrigin: () => ({
                    kind: 'shell',
                    fingerprint: 'original',
                    entraIdentity: identity,
                    isCurrent: () => true,
                }),
            }));
            const [link] = provider.provideTerminalLinks({
                terminal: mockTerminal,
                line: `${PLAYGROUND_ACTION_PREFIX}[mydb.users]`,
            } as vscode.TerminalLinkContext);
            provider.handleTerminalLink(link);
            await vi.waitFor(() => expect(vscode.window.showTextDocument).toHaveBeenCalledOnce());
            ClustersClient.invalidate('shell-cluster');
            vi.mocked(ClustersClient.getBinding).mockReturnValue({
                clusterId: 'shell-cluster',
                fingerprint: 'original',
                generation: 2,
            });
            release();
            await vi.waitFor(() => expect(service.setConnectionFromHost).toHaveBeenCalledOnce());
            expect(service.getConnection(document.uri)).toMatchObject({
                fingerprint: 'original',
                entraIdentity: identity,
            });
            expect(vscode.commands.executeCommand).toHaveBeenCalledOnce();
        });
    });

    describe('registry', () => {
        it('should not match after terminal is unregistered', () => {
            registerShellTerminal(mockTerminal, () => mockShellInfo('test-id'));
            unregisterShellTerminal(mockTerminal);

            const actionLine = `${ACTION_LINE_PREFIX}[mydb.users]`;
            const context = {
                terminal: mockTerminal,
                line: actionLine,
            } as vscode.TerminalLinkContext;

            const links = provider.provideTerminalLinks(context);
            expect(links).toEqual([]);
        });
    });
});

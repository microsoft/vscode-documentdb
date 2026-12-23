/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { UserCancelledError, type IActionContext } from '@microsoft/vscode-azext-utils';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import { AuthMethodId } from '../../documentdb/auth/AuthMethod';
import { ClustersClient } from '../../documentdb/ClustersClient';
import { Views } from '../../documentdb/Views';
import { API, DocumentDBExperience } from '../../DocumentDBExperiences';
import { ext } from '../../extensionVariables';
import { type CliReply, type CliRunOptions, type CliRunner } from '../../services/cliSharing/cliProgram';
import { CliSharingService, type Share } from '../../services/cliSharing/CliSharingService';
import { ConnectionStorageService, ItemType, type ConnectionItem } from '../../services/connectionStorageService';
import { DocumentDBClusterItem } from '../../tree/connections-view/DocumentDBClusterItem';
import { resolveConnectionsClusterTreeId } from '../../tree/connections-view/resolveConnectionsClusterTreeId';
import { readOnlyJsonDocumentProvider } from '../../utils/readOnlyJsonDocumentProvider';
import { describeEnd, registerCliSharing } from './registerCliSharing';
import { shareConnection } from './shareConnection';
import { describeWaitingWrites, openCliTerminal, reviewWaitingChange } from './sharedConnectionCommands';

const SECRET = 'canary-0f9e8d7c';
const CLUSTER = 'cluster-1';

const { runCli, telemetry } = vi.hoisted(() => ({
    runCli: vi.fn(),
    telemetry: [] as unknown[],
}));

vi.mock('@microsoft/vscode-azext-utils', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    registerCommandWithTreeNodeUnwrapping: vi.fn(),
    callWithTelemetryAndErrorHandling: async (
        name: string,
        callback: (context: IActionContext) => unknown,
    ): Promise<unknown> => {
        const context = { telemetry: { properties: {}, measurements: {} }, errorHandling: {}, valuesToMask: [] };
        telemetry.push({ name, properties: context.telemetry.properties });
        return callback(context as unknown as IActionContext);
    },
}));
vi.mock('../../services/cliSharing/cliProgram', () => ({
    runCli: async (...args: unknown[]): Promise<unknown> => runCli(...args) as Promise<unknown>,
    resolveCliProgram: async (path: string) => ({
        kind: 'found',
        program: { path, isScript: false, file: path, args: [], env: {}, version: '1' },
    }),
}));
vi.mock('../../services/connectionStorageService', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    ConnectionStorageService: { get: vi.fn() },
}));
vi.mock('../../documentdb/ClustersClient', () => ({
    ClustersClient: { exists: vi.fn(() => false), getLatchReason: vi.fn(), getEpoch: vi.fn(() => 0) },
}));
vi.mock('../../tree/connections-view/resolveConnectionsClusterTreeId', () => ({
    resolveConnectionsClusterTreeId: vi.fn(),
}));
vi.mock('../../extensionVariables', () => ({
    ext: {
        state: { notifyChildrenChanged: vi.fn() },
        outputChannel: { appendLine: vi.fn(), append: vi.fn(), debug: vi.fn(), info: vi.fn(), error: vi.fn() },
        connectionsBranchDataProvider: { refresh: vi.fn(), findClusterNodeByClusterId: vi.fn() },
        context: { globalStorageUri: { fsPath: '/storage' } },
    },
}));

type ShowMessage = (message: string, ...rest: unknown[]) => Promise<string | undefined>;
const showInformation = vi.mocked(vscode.window.showInformationMessage as unknown as ShowMessage);
const showWarning = vi.mocked(vscode.window.showWarningMessage as unknown as ShowMessage);
const showError = vi.mocked(vscode.window.showErrorMessage as unknown as ShowMessage);
const createTerminal = vi.fn((_options: vscode.TerminalOptions) => ({ show: vi.fn(), dispose: vi.fn() }));

function node(treeId = `connectionsView/${CLUSTER}`, name = 'Shop'): DocumentDBClusterItem {
    return new DocumentDBClusterItem({
        treeId,
        clusterId: CLUSTER,
        storageId: CLUSTER,
        name,
        dbExperience: DocumentDBExperience,
        viewId: Views.ConnectionsView,
        connectionUser: 'admin',
        hasSavedPassword: true,
        selectedAuthMethod: AuthMethodId.NativeAuth,
    });
}

function saved(url = 'mongodb://127.0.0.1:10260/?tls=true&tlsAllowInvalidCertificates=true'): ConnectionItem {
    return {
        id: CLUSTER,
        name: 'Shop',
        properties: {
            type: ItemType.Connection,
            api: API.DocumentDB,
            availableAuthMethods: [AuthMethodId.NativeAuth],
            selectedAuthMethod: AuthMethodId.NativeAuth,
        },
        secrets: {
            connectionString: url,
            nativeAuthConfig: { connectionUser: 'admin', connectionPassword: SECRET },
        },
    };
}

function actionContext(): IActionContext {
    return {
        telemetry: { properties: {}, measurements: {} },
        errorHandling: {},
        valuesToMask: [],
    } as unknown as IActionContext;
}

function json(value: unknown): CliReply {
    return { kind: 'json', value };
}

let writeRequests: unknown[];
let startReply: (name: string) => CliReply;

const cli: CliRunner = async (_program, args: readonly string[], _options: CliRunOptions) => {
    const name = args[args.indexOf('--session') + 1];
    switch (args[1]) {
        case 'start':
            return args.includes('--password-stdin')
                ? startReply(name)
                : json({ ok: false, error: { code: 'USAGE', usage: 'documentdb share start <address>' } });
        case 'list':
            return json({ ok: true, result: { sessions: [{ name, writeRequests }] } });
        case 'show':
            return json({ requestId: args[2], kind: 'delete', ns: 'shop.orders', filter: { status: 'old' } });
        default:
            return json({ ok: true, result: { ended: true } });
    }
};

describe('Share with Agents and Terminals', () => {
    beforeAll(() => {
        vi.mocked(vscode.window.onDidCloseTerminal).mockReturnValue({ dispose: vi.fn() });
        registerCliSharing({ subscriptions: [] } as unknown as vscode.ExtensionContext);
    });

    beforeEach(async () => {
        vi.useRealTimers();
        await CliSharingService.stopAll('command');
        vi.clearAllMocks();
        telemetry.length = 0;
        writeRequests = [];
        startReply = (name) => json({ ok: true, result: { name, target: '127.0.0.1:10260', user: 'admin' } });
        runCli.mockImplementation(cli);
        vi.spyOn(vscode.workspace, 'getConfiguration').mockReturnValue({
            get: () => '/tools/documentdb',
        } as unknown as vscode.WorkspaceConfiguration);
        vi.spyOn(vscode.window, 'withProgress').mockImplementation(async (_options, task) =>
            task({ report: vi.fn() }, { isCancellationRequested: false, onCancellationRequested: vi.fn() }),
        );
        Object.assign(vscode.window, { createTerminal });
        vi.mocked(ConnectionStorageService.get).mockResolvedValue(saved());
        vi.mocked(ClustersClient.getLatchReason).mockReturnValue(undefined);
        vi.mocked(resolveConnectionsClusterTreeId).mockResolvedValue(`connectionsView/${CLUSTER}`);
        showInformation.mockImplementation(async (_message, options, ...items) =>
            (options as vscode.MessageOptions | undefined)?.modal ? (items[0] as string) : undefined,
        );
        showWarning.mockResolvedValue(undefined);
        showError.mockResolvedValue(undefined);
    });

    it('says what is shared before it starts, and shares a connection that is not expanded', async () => {
        const context = actionContext();
        await shareConnection(context, node());

        const [message, options] = showInformation.mock.calls[0];
        expect(message).toBe('Share "Shop" with agents and terminals?');
        expect((options as vscode.MessageOptions).detail).toContain('everything admin can read on 127.0.0.1:10260');
        expect((options as vscode.MessageOptions).detail).toContain('Certificate checks are off');
        expect(CliSharingService.isSharing(CLUSTER)).toBe(true);
        expect(node().getTreeItem()).toMatchObject({
            description: 'shared',
            contextValue: expect.stringContaining('cliSharing_shared') as string,
        });
        expect(context.telemetry.properties).toEqual({ shareResult: 'started' });
        expect(context.valuesToMask).toContain(SECRET);
        expect(ext.state.notifyChildrenChanged).toHaveBeenCalledWith(`connectionsView/${CLUSTER}`);
    });

    it('shares nothing when the person cancels', async () => {
        showInformation.mockResolvedValue(undefined);
        await expect(shareConnection(actionContext(), node())).rejects.toBeInstanceOf(UserCancelledError);
        expect(runCli).not.toHaveBeenCalled();
    });

    it('does not sign in to another server than the person agreed to', async () => {
        vi.mocked(ConnectionStorageService.get)
            .mockResolvedValueOnce(saved())
            .mockResolvedValueOnce(saved('mongodb://elsewhere.example.com/'));
        await shareConnection(actionContext(), node());

        expect(runCli.mock.calls.filter(([, args]) => (args as string[]).includes('--password-stdin'))).toEqual([]);
        expect(showError).toHaveBeenCalledOnce();
        expect(CliSharingService.get(CLUSTER)).toBeUndefined();
    });

    it.each(['credentialsUpdating', 'connectionRemoved'] as const)('does not start while %s', async (reason) => {
        vi.mocked(ClustersClient.getLatchReason).mockReturnValue(reason);
        await expect(shareConnection(actionContext(), node())).rejects.toThrow('already being updated or removed');
        expect(runCli).not.toHaveBeenCalled();
    });

    it.each<[CliReply, string, string]>([
        [
            json({ ok: false, error: { code: 'AUTH_FAILED', message: 'sign-in failed' } }),
            'The saved password for "Shop" was not accepted. Nothing was shared.',
            'Update Credentials…',
        ],
        [
            json({ ok: false, error: { code: 'CONNECTION_FAILED', message: 'connection refused' } }),
            'Could not share "Shop": connection refused',
            'Diagnose Connection',
        ],
        [{ kind: 'notRunnable' }, 'The DocumentDB CLI at /tools/documentdb could not be run.', 'Open Settings'],
    ])('explains a failed start %#', async (reply, message, action) => {
        startReply = () => reply;
        await shareConnection(actionContext(), node());
        expect(showError).toHaveBeenCalledExactlyOnceWith(message, action);
        expect(node().getTreeItem().description).toBeUndefined();
    });

    it('follows a connection that was moved to a folder', async () => {
        await shareConnection(actionContext(), node());
        vi.mocked(resolveConnectionsClusterTreeId).mockResolvedValue(`connectionsView/folder/${CLUSTER}`);
        const moved = node(`connectionsView/folder/${CLUSTER}`);
        expect(moved.getTreeItem().description).toBe('shared');

        await CliSharingService.stop(CLUSTER, 'command');

        await vi.waitFor(() =>
            expect(ext.state.notifyChildrenChanged).toHaveBeenLastCalledWith(`connectionsView/folder/${CLUSTER}`),
        );
        expect(moved.getTreeItem().description).toBeUndefined();
    });

    it('announces a held write, shows it, and opens the review of exactly that write', async () => {
        vi.useFakeTimers();
        await shareConnection(actionContext(), node());
        const sessionName = CliSharingService.get(CLUSTER)?.sessionName ?? '';
        const openDocument = vi.spyOn(readOnlyJsonDocumentProvider, 'openDocument').mockResolvedValue(undefined);
        writeRequests = [{ request: 'delete shop.orders', requestId: 'r1', outcome: 'pending' }];
        showWarning.mockResolvedValueOnce('Show Change').mockResolvedValueOnce('Review in Terminal');

        await vi.advanceTimersByTimeAsync(2_000);

        const text = 'An agent or terminal wants to delete from shop.orders in "Shop". Nothing has changed.';
        expect(showWarning.mock.calls).toEqual([
            [text, 'Review in Terminal', 'Show Change'],
            [text, 'Review in Terminal'],
        ]);
        expect(node().getTreeItem()).toMatchObject({
            description: 'shared: 1 change waiting',
            contextValue: expect.stringContaining('cliSharing_waiting') as string,
        });
        expect(openDocument).toHaveBeenCalledExactlyOnceWith(
            'delete shop.orders',
            expect.stringContaining('"status": "old"'),
        );
        expect(createTerminal).toHaveBeenCalledOnce();
        const command = (createTerminal.mock.calls[0][0].shellArgs as string[]).join(' ');
        expect(command).toContain(`'share' 'allow' 'r1' '--session' '${sessionName}'`);
        await reviewWaitingChange(CLUSTER, 'menu');
        expect(createTerminal.mock.results[0].value.dispose).toHaveBeenCalledOnce();
        expect(createTerminal).toHaveBeenCalledTimes(2);
        expect(JSON.stringify(telemetry)).not.toMatch(/shop|r1|admin|127/i);
        await CliSharingService.stopAll('command');
    });

    it('opens a terminal for this session only', async () => {
        await shareConnection(actionContext(), node());
        await openCliTerminal(CLUSTER);

        const { env } = createTerminal.mock.calls[0][0];
        expect(env).toMatchObject({
            DOCUMENTDB_SESSION: CliSharingService.get(CLUSTER)?.sessionName,
            DOCUMENTDB_AGENT: null,
        });
        expect(JSON.stringify(createTerminal.mock.calls)).not.toContain(SECRET);
    });

    it('hides the feature when no path is set, except for a share that is still open', async () => {
        await shareConnection(actionContext(), node());
        vi.spyOn(vscode.workspace, 'getConfiguration').mockReturnValue({
            get: () => '  ',
        } as unknown as vscode.WorkspaceConfiguration);
        expect(node().getTreeItem().contextValue).toContain('cliSharing_shared');

        await CliSharingService.stop(CLUSTER, 'command');
        expect(node().getTreeItem().contextValue).not.toContain('cliSharing');
    });
});

describe('messages about a share', () => {
    const share = { connectionName: '[Shop](command:evil)\nx' } as unknown as Share;

    it('names what each write wants without a link from a hostile name', () => {
        const write = { id: 'r1', namespace: 'shop.[a](command:evil)' };
        expect(describeWaitingWrites(share, [{ ...write, kind: 'insert' }])).toBe(
            'An agent or terminal wants to insert into shop.[a] (command:evil) in "[Shop] (command:evil) x". Nothing has changed.',
        );
        expect(
            describeWaitingWrites(share, [
                { ...write, kind: 'update' },
                { ...write, kind: 'delete' },
            ]),
        ).toMatch(/^Agents or terminals want to make 2 changes/);
    });

    it.each([
        ['idle', /ended at .* after 30 minutes without use/],
        ['limit', /ended at .* after 8 hours/],
        ['stopped', /was stopped at/],
        ['unexpected', /ended unexpectedly/],
    ] as const)('says when and why a share ended: %s', (cause, text) => {
        expect(describeEnd(share, cause, '2026-01-01T09:00:00.000Z')).toMatch(text);
        expect(describeEnd(share, cause, 'not a date')).toMatch(text);
    });
});

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    registerCommandWithTreeNodeUnwrapping,
    UserCancelledError,
    type IActionContext,
} from '@microsoft/vscode-azext-utils';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import * as packageJson from '../../../package.json';
import { AuthMethodId } from '../../documentdb/auth/AuthMethod';
import { ClustersClient } from '../../documentdb/ClustersClient';
import { refusedEditMessage } from '../../documentdb/connectionTeardown';
import { Views } from '../../documentdb/Views';
import { API, DocumentDBExperience } from '../../DocumentDBExperiences';
import { ext } from '../../extensionVariables';
import { type CliReply, type CliRunner, type CliRunOptions } from '../../services/cliSharing/cliProgram';
import { getCliPath } from '../../services/cliSharing/cliSetting';
import { CliSharingService, type Share } from '../../services/cliSharing/CliSharingService';
import {
    ConnectionStorageService,
    ConnectionType,
    ItemType,
    type ConnectionItem,
} from '../../services/connectionStorageService';
import { ConnectionsBranchDataProvider } from '../../tree/connections-view/ConnectionsBranchDataProvider';
import { DocumentDBClusterItem } from '../../tree/connections-view/DocumentDBClusterItem';
import { FolderItem } from '../../tree/connections-view/FolderItem';
import type * as LocalEmulators from '../../tree/connections-view/LocalEmulators/LocalEmulatorsItem';
import { resolveConnectionsClusterTreeId } from '../../tree/connections-view/resolveConnectionsClusterTreeId';
import { readOnlyJsonDocumentProvider } from '../../utils/readOnlyJsonDocumentProvider';
import { ExecuteStep as RenameStep } from '../connections-view/renameConnection/ExecuteStep';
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
    stopInBackground: vi.fn(),
}));
vi.mock('../../services/connectionStorageService', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    ConnectionStorageService: { get: vi.fn(), getAll: vi.fn(), getChildren: vi.fn() },
}));
vi.mock('../../documentdb/ClustersClient', () => ({
    ClustersClient: { exists: vi.fn(() => false), getLatchReason: vi.fn(), getEpoch: vi.fn(() => 0) },
}));
vi.mock('../../tree/connections-view/resolveConnectionsClusterTreeId', () => ({
    resolveConnectionsClusterTreeId: vi.fn(),
}));
vi.mock('../../tree/connections-view/LocalEmulators/LocalEmulatorsItem', () => ({ LocalEmulatorsItem: class {} }));
vi.mock('../../tree/connections-view/LocalQuickStart/LocalQuickStartItem', () => ({
    LocalQuickStartItem: class {},
}));
vi.mock('../../extensionVariables', () => ({
    ext: {
        state: { notifyChildrenChanged: vi.fn(), wrapItemInStateHandling: (item: unknown): unknown => item },
        outputChannel: { appendLine: vi.fn(), append: vi.fn(), debug: vi.fn(), trace: vi.fn(), error: vi.fn() },
        connectionsBranchDataProvider: { refresh: vi.fn(), findClusterNodeByClusterId: vi.fn() },
        context: { globalStorageUri: { fsPath: '/storage' }, globalState: { get: vi.fn() } },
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

const commands = new Map<string, (...args: unknown[]) => unknown>();
let onConfigurationChange: (event: vscode.ConfigurationChangeEvent) => void;

/** The titles of the sharing commands that the manifest shows for this row. */
function menuFor(item: DocumentDBClusterItem): string[] {
    const contextValue = item.getTreeItem().contextValue ?? '';
    return packageJson.contributes.menus['view/item/context']
        .filter((entry) => {
            if (!entry.command?.includes('.cliSharing.')) {
                return false;
            }
            const tag = /viewItem =~ \/(.+)\/i/.exec(entry.when)?.[1];
            return tag !== undefined && new RegExp(tag, 'i').test(contextValue);
        })
        .map((entry) => entry.command.split('.').at(-1) ?? '');
}

function setCliPath(value: string): void {
    vi.spyOn(vscode.workspace, 'getConfiguration').mockReturnValue({
        get: () => value,
    } as unknown as vscode.WorkspaceConfiguration);
}

describe('Share with Agents and Terminals', () => {
    beforeAll(() => {
        vi.mocked(registerCommandWithTreeNodeUnwrapping).mockImplementation((id, callback) => {
            commands.set(id.split('.').at(-1) ?? '', callback as (...args: unknown[]) => unknown);
        });
        vi.spyOn(vscode.workspace, 'onDidChangeConfiguration').mockImplementation((listener) => {
            onConfigurationChange = listener as typeof onConfigurationChange;
            return { dispose: vi.fn() };
        });
        vi.mocked(vscode.window.onDidCloseTerminal).mockReturnValue({ dispose: vi.fn() });
        setCliPath('/tools/documentdb');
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
        setCliPath('/tools/documentdb');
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

        const text =
            'An agent or terminal wants to delete from shop.orders in "Shop". Nothing changes until you approve it.';
        expect(showWarning.mock.calls).toEqual([
            [text, 'Review in Terminal', 'Show Change'],
            [text, 'Review in Terminal'],
        ]);
        expect(node().getTreeItem()).toMatchObject({
            description: '1 change waiting',
            contextValue: expect.stringContaining('cliSharing_waiting') as string,
        });
        expect(openDocument).toHaveBeenCalledExactlyOnceWith(
            'Shop: delete shop.orders',
            expect.stringContaining('"status": "old"'),
        );
        expect(createTerminal).toHaveBeenCalledOnce();
        expect(createTerminal.mock.calls[0][0].name).toBe('Review: Shop');
        expect(createTerminal.mock.calls[0][0].location).toBe(vscode.TerminalLocation.Editor);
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
        setCliPath('  ');
        expect(node().getTreeItem().contextValue).toContain('cliSharing_shared');

        await CliSharingService.stop(CLUSTER, 'command');
        expect(node().getTreeItem().contextValue).not.toContain('cliSharing');
    });

    it('offers the entries that fit the state of the connection', async () => {
        expect(menuFor(node())).toEqual(['share']);
        vi.useFakeTimers();
        await shareConnection(actionContext(), node());
        expect(menuFor(node())).toEqual(['copyPrompt', 'openTerminal', 'stop']);

        writeRequests = [{ request: 'delete shop.orders', requestId: 'r1', outcome: 'pending' }];
        await vi.advanceTimersByTimeAsync(2_000);
        expect(menuFor(node())).toEqual(['review', 'copyPrompt', 'openTerminal', 'stop']);

        await commands.get('stop')?.(actionContext(), node());
        expect(menuFor(node())).toEqual(['share']);
    });

    it('offers sharing for a saved password at the root and in a folder', async () => {
        vi.mocked(ConnectionStorageService.getAll).mockResolvedValue([saved()]);
        vi.mocked(ConnectionStorageService.getChildren).mockImplementation(async (parent, zone, type) =>
            zone === ConnectionType.Clusters && (parent !== undefined || type === ItemType.Connection) ? [saved()] : [],
        );
        const folder = { ...saved(), id: 'folder', properties: { ...saved().properties, type: ItemType.Folder } };
        const inFolder = await new FolderItem(folder, Views.ConnectionsView, ConnectionType.Clusters).getChildren();
        const atRoot = await new ConnectionsBranchDataProvider().getChildren();

        for (const items of [inFolder, atRoot]) {
            const item = items?.find((child) => child instanceof DocumentDBClusterItem);
            expect(item && menuFor(item)).toEqual(['share']);
        }
    });

    it('offers sharing for a saved password under the local connections row', async () => {
        const { LocalEmulatorsItem } = await vi.importActual<typeof LocalEmulators>(
            '../../tree/connections-view/LocalEmulators/LocalEmulatorsItem',
        );
        vi.mocked(ConnectionStorageService.getChildren).mockImplementation(async (_parent, zone, type) =>
            zone === ConnectionType.Emulators && type === ItemType.Connection ? [saved()] : [],
        );
        Object.assign(ext.context, { asAbsolutePath: (file: string) => file });
        const items = await new LocalEmulatorsItem(Views.ConnectionsView).getChildren();
        const item = items.find((child) => child instanceof DocumentDBClusterItem);
        expect(item && menuFor(item)).toEqual(['share']);
    });

    it('says why an edit is refused while the connection is still shared', async () => {
        expect(refusedEditMessage(CLUSTER)).toContain('This connection changed.');
        await shareConnection(actionContext(), node());
        expect(refusedEditMessage(CLUSTER)).toContain('Stop sharing, then try again.');
    });

    it('is off in a workspace that is not trusted', () => {
        Object.assign(vscode.workspace, { isTrusted: false });
        try {
            expect(menuFor(node())).toEqual([]);
        } finally {
            Object.assign(vscode.workspace, { isTrusted: true });
        }
    });

    it('accepts a path that was pasted with quotes', () => {
        setCliPath(' "C:\\my tools\\documentdb.exe" ');
        expect(getCliPath()).toBe('C:\\my tools\\documentdb.exe');
    });

    it('ends every share when the path is cleared', async () => {
        await shareConnection(actionContext(), node());
        setCliPath('');
        onConfigurationChange({ affectsConfiguration: () => true });
        await vi.waitFor(() => expect(CliSharingService.get(CLUSTER)).toBeUndefined());
        expect(ext.connectionsBranchDataProvider.refresh).toHaveBeenCalledOnce();
        setCliPath('/tools/documentdb');
        onConfigurationChange({ affectsConfiguration: () => true });
    });

    it('ends the share when its progress message is cancelled', async () => {
        vi.spyOn(vscode.window, 'withProgress').mockImplementation(async (_options, task) =>
            task(
                { report: vi.fn() },
                {
                    isCancellationRequested: false,
                    onCancellationRequested: (cancel: (event: unknown) => unknown) => {
                        setTimeout(() => cancel(undefined));
                        return { dispose: vi.fn() };
                    },
                },
            ),
        );
        let answer: (reply: CliReply) => void = () => undefined;
        runCli.mockImplementation(async (program, args: string[], options) =>
            args.includes('--password-stdin')
                ? new Promise<CliReply>((resolve) => (answer = resolve))
                : cli(program as never, args, options as never),
        );
        const sharing = shareConnection(actionContext(), node());
        await vi.waitFor(() => expect(CliSharingService.get(CLUSTER)?.state).toBe('stopping'));
        answer(json({ ok: false, error: { code: 'CANCELLED' } }));

        await expect(sharing).rejects.toBeInstanceOf(UserCancelledError);
        await vi.waitFor(() => expect(CliSharingService.get(CLUSTER)).toBeUndefined());
    });

    it('offers to share again after the session ended by itself', async () => {
        vi.useFakeTimers();
        await shareConnection(actionContext(), node());
        const again = node();
        vi.mocked(ext.connectionsBranchDataProvider.findClusterNodeByClusterId).mockResolvedValue(again);
        const execute = vi.spyOn(vscode.commands, 'executeCommand').mockResolvedValue(undefined);
        showInformation.mockResolvedValue('Share Again…');
        runCli.mockResolvedValue(json({ ok: false, error: { code: 'NO_SESSION', lastSession: { reason: 'idle' } } }));

        await vi.advanceTimersByTimeAsync(2_000);

        expect(showInformation).toHaveBeenLastCalledWith(
            expect.stringMatching(/^Sharing "Shop" ended at/),
            'Share Again…',
        );
        expect(execute).toHaveBeenCalledExactlyOnceWith('vscode-documentdb.command.cliSharing.share', again);
    });

    it('says that a stop failed, and tries again when asked', async () => {
        await shareConnection(actionContext(), node());
        let failures = 1;
        runCli.mockImplementation(async (program, args: string[], options) =>
            args[1] === 'stop' && failures-- > 0 ? { kind: 'timeout' } : cli(program as never, args, options as never),
        );
        showError.mockResolvedValueOnce('Try Again');

        await commands.get('stop')?.(actionContext(), node());

        await vi.waitFor(() => expect(CliSharingService.get(CLUSTER)).toBeUndefined());
        expect(showError).toHaveBeenCalledExactlyOnceWith(
            'Could not stop sharing "Shop". Agents and terminals may still be able to read it.',
            'Try Again',
        );
    });

    it('announces writes that come one after another with one repeated text, and asks which to review', async () => {
        vi.useFakeTimers();
        await shareConnection(actionContext(), node());
        const pick = vi.fn(async (items: { write: unknown }[]) => items[2]);
        Object.assign(vscode.window, { showQuickPick: pick });
        for (const id of ['r1', 'r2', 'r3']) {
            writeRequests = [...writeRequests, { request: 'update shop.orders', requestId: id, outcome: 'pending' }];
            showWarning.mockResolvedValue(id === 'r3' ? 'Review in Terminal' : undefined);
            await vi.advanceTimersByTimeAsync(2_000);
        }

        const texts = showWarning.mock.calls.map(([text]) => text);
        expect(texts).toHaveLength(3);
        expect(texts[1]).toBe(
            'Several changes in "Shop" wait for your approval. Nothing changes until you approve them.',
        );
        expect(texts[2]).toBe(texts[1]);
        expect(pick.mock.calls[0][0]).toHaveLength(3);
        expect((createTerminal.mock.calls[0][0].shellArgs as string[]).join(' ')).toContain("'r3'");
        await CliSharingService.stopAll('command');
    });

    it('opens the change that waits now when the message is about one that was decided', async () => {
        vi.useFakeTimers();
        await shareConnection(actionContext(), node());
        let select: (action: string) => void = () => undefined;
        showWarning.mockImplementationOnce(async () => new Promise((resolve) => (select = resolve)));
        writeRequests = [{ request: 'update shop.orders', requestId: 'r1', outcome: 'pending' }];
        await vi.advanceTimersByTimeAsync(2_000);
        await reviewWaitingChange(CLUSTER, 'menu');
        writeRequests = [{ request: 'update shop.items', requestId: 'r2', outcome: 'pending' }];
        await vi.advanceTimersByTimeAsync(2_000);

        select('Review in Terminal');
        await vi.advanceTimersByTimeAsync(0);

        expect(createTerminal).toHaveBeenCalledTimes(2);
        expect((createTerminal.mock.calls[1][0].shellArgs as string[]).join(' ')).toContain("'r2'");
        // The review of the decided change makes room for the new one.
        expect(createTerminal.mock.results[0].value.dispose).toHaveBeenCalledOnce();
        await CliSharingService.stopAll('command');
    });

    it('says when some writes are allowed, also while another change waits', async () => {
        vi.useFakeTimers();
        await shareConnection(actionContext(), node());
        const name = CliSharingService.get(CLUSTER)?.sessionName;
        const session = { name, writes: true };
        runCli.mockResolvedValue(json({ ok: true, result: { sessions: [session] } }));
        await vi.advanceTimersByTimeAsync(2_000);
        expect(node().getTreeItem().description).toBe('writes allowed');
        await openCliTerminal(CLUSTER);
        expect(createTerminal.mock.calls[0][0].message).toContain('Some changes run without asking.');

        const writes = [{ request: 'delete a.b', requestId: 'r1', outcome: 'pending' }];
        runCli.mockResolvedValue(json({ ok: true, result: { sessions: [{ ...session, writeRequests: writes }] } }));
        await vi.advanceTimersByTimeAsync(2_000);
        const { description, tooltip } = node().getTreeItem();
        expect(description).toBe('1 change waiting');
        expect((tooltip as vscode.MarkdownString).value).toContain(
            '**Sharing:** with agents and terminals, writes allowed, 1 change waiting',
        );
        runCli.mockImplementation(cli);
        await CliSharingService.stopAll('command');
    });

    it('uses the new name of a renamed connection', async () => {
        await shareConnection(actionContext(), node());
        const storage = saved();
        Object.assign(ConnectionStorageService, { save: vi.fn() });
        vi.mocked(ConnectionStorageService.get).mockResolvedValue(storage);
        await new RenameStep().execute({
            ...actionContext(),
            storageId: CLUSTER,
            storageZone: ConnectionType.Clusters,
            newConnectionName: 'Shop 2',
            treeItemPath: `connectionsView/${CLUSTER}`,
        } as unknown as Parameters<RenameStep['execute']>[0]);
        expect(CliSharingService.get(CLUSTER)?.connectionName).toBe('Shop 2');
    });
});

describe('messages about a share', () => {
    const share = { connectionName: '[Shop](command:evil)\nx' } as unknown as Share;

    it('names what each write wants without a link from a hostile name', () => {
        const write = { id: 'r1', namespace: 'shop.[a](command:evil)' };
        expect(describeWaitingWrites(share, [{ ...write, kind: 'insert' }])).toBe(
            'An agent or terminal wants to insert into shop.[a] (command:evil) in "[Shop] (command:evil) x". Nothing changes until you approve it.',
        );
        expect(
            describeWaitingWrites(share, [
                { ...write, kind: 'update' },
                { ...write, kind: 'delete' },
            ]),
        ).toMatch(/^Several changes in "\[Shop\] \(command:evil\) x" wait/);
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

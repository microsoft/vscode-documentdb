/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveCliProgram, type CliProgram, type CliReply, type CliRunner, type CliRunOptions } from './cliProgram';
import { CliSharingServiceImpl, type CliSharingEvent } from './CliSharingService';
import { type ShareTarget } from './shareTarget';

const SECRET = 'canary-0f9e8d7c';
const program: CliProgram = { path: '/cli', isScript: false, file: '/cli', args: [], env: {}, version: '1' };
const supported: CliReply = {
    kind: 'json',
    value: { ok: false, error: { code: 'USAGE', usage: 'documentdb share start <address>' } },
};

function target(overrides: Partial<ShareTarget> = {}): ShareTarget {
    return { address: 'mongodb://h:1/', hosts: 'h:1', user: 'admin', password: SECRET, tlsFlags: [], ...overrides };
}

function json(value: unknown): CliReply {
    return { kind: 'json', value };
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
    let resolve: (value: T) => void = () => undefined;
    const promise = new Promise<T>((done) => (resolve = done));
    return { promise, resolve };
}

/** A CLI in memory. Each command can be replaced for a test. */
class FakeCli {
    public readonly calls: { command: string; session: string; options: CliRunOptions }[] = [];
    public readonly open = new Set<string>();
    public writeRequests: unknown[] = [];
    public start = async (session: string): Promise<CliReply> => {
        this.open.add(session);
        return json({ ok: true, result: { name: session, target: 'h:1', user: 'admin' } });
    };
    public list = async (session: string): Promise<CliReply> =>
        this.open.has(session)
            ? json({ ok: true, result: { sessions: [{ name: session, writeRequests: this.writeRequests }] } })
            : json({ ok: false, error: { code: 'NO_SESSION', lastSession: { reason: 'after 30 minutes idle' } } });
    public stop = async (session: string): Promise<CliReply> => {
        this.open.delete(session);
        return json({ ok: true, result: { session, ended: true } });
    };

    public readonly run: CliRunner = async (_program, args, options) => {
        const session = args[args.indexOf('--session') + 1];
        const command = args[1] === 'start' && !args.includes('--password-stdin') ? 'probe' : args[1];
        this.calls.push({ command, session, options });
        switch (command) {
            case 'probe':
                return supported;
            case 'start':
                return this.start(session);
            case 'list':
                return this.list(session);
            default:
                return this.stop(session);
        }
    };

    public count(command: string): number {
        return this.calls.filter((call) => call.command === command).length;
    }
}

describe('sharing connections', () => {
    let cli: FakeCli;
    let service: CliSharingServiceImpl;
    let events: CliSharingEvent[];

    beforeEach(() => {
        vi.useFakeTimers();
        cli = new FakeCli();
        service = new CliSharingServiceImpl({ run: cli.run });
        events = [];
        service.onEvent((event) => events.push(event));
    });

    afterEach(() => vi.useRealTimers());

    const ofKind = (kind: CliSharingEvent['kind']): CliSharingEvent[] => events.filter((event) => event.kind === kind);

    it('keeps two connections with the same name apart', async () => {
        await Promise.all([
            service.start('a', 'Shop', program, async () => target()),
            service.start('b', 'Shop', program, async () => target()),
        ]);
        const [a, b] = [service.get('a'), service.get('b')];
        expect(a?.sessionName).not.toBe(b?.sessionName);
        expect(cli.open.size).toBe(2);

        await service.stop('a', 'command');

        expect(service.isSharing('a')).toBe(false);
        expect(service.isSharing('b')).toBe(true);
        expect([...cli.open]).toEqual([b?.sessionName]);
    });

    it('does not start a second session for a connection that is starting', async () => {
        const first = service.start('a', 'Shop', program, async () => target());
        await expect(service.start('a', 'Shop', program, async () => target())).resolves.toEqual({
            kind: 'alreadyShared',
        });
        await first;
        expect(cli.count('start')).toBe(1);
    });

    it('ends the new session when the connection is disconnected during the start', async () => {
        const gate = deferred<void>();
        const open = cli.start;
        cli.start = async (session) => {
            await gate.promise;
            return open(session);
        };
        const starting = service.start('a', 'Shop', program, async () => target());
        await vi.waitFor(() => expect(cli.count('start')).toBe(1));
        expect(service.isSharing('a')).toBe(true);

        const stopping = service.stop('a', 'disconnected');
        expect(service.isSharing('a')).toBe(false);
        gate.resolve();

        await expect(starting).resolves.toEqual({ kind: 'cancelled' });
        await expect(stopping).resolves.toBe(true);
        expect(cli.open.size).toBe(0);
        expect(service.get('a')).toBeUndefined();
    });

    it('never hands over the password when the stop comes before the sign-in', async () => {
        const loadTarget = vi.fn(async () => target());
        const starting = service.start('a', 'Shop', program, loadTarget);
        void service.stop('a', 'edited');

        await expect(starting).resolves.toEqual({ kind: 'cancelled' });
        expect(loadTarget).not.toHaveBeenCalled();
        expect(cli.count('start')).toBe(0);
    });

    it.each([{ kind: 'timeout' }, { kind: 'malformed' }, json({ ok: true })] as CliReply[])(
        'ends a session that may have opened without a readable reply %#',
        async (reply) => {
            cli.start = async (session) => {
                cli.open.add(session);
                return reply;
            };
            await service.start('a', 'Shop', program, async () => target());
            expect(cli.open.size).toBe(0);
            expect(service.get('a')).toBeUndefined();
        },
    );

    it('does not repeat an error text that contains the password', async () => {
        cli.start = async () => json({ ok: false, error: { code: 'CONNECTION_FAILED', message: `bad ${SECRET}` } });
        const result = await service.start('a', 'Shop', program, async () => target());
        expect(result).toEqual({ kind: 'failed', code: 'CONNECTION_FAILED', reason: 'CONNECTION_FAILED' });
    });

    it('checks a program once, and again after it was replaced', async () => {
        await service.start('a', 'Shop', program, async () => target());
        await service.start('b', 'Shop', program, async () => target());
        expect(cli.count('probe')).toBe(1);
        await service.start('c', 'Shop', { ...program, version: '2' }, async () => target());
        expect(cli.count('probe')).toBe(2);
    });

    it('never overlaps two polls', async () => {
        await service.start('a', 'Shop', program, async () => target());
        const gate = deferred<CliReply>();
        const list = cli.list;
        cli.list = async () => gate.promise;

        await vi.advanceTimersByTimeAsync(10_000);
        expect(cli.count('list')).toBe(1);

        cli.list = list;
        gate.resolve(await list(service.get('a')?.sessionName ?? ''));
        await vi.advanceTimersByTimeAsync(2_000);
        expect(cli.count('list')).toBe(2);
    });

    it('announces each held write once and forgets it when it is decided', async () => {
        await service.start('a', 'Shop', program, async () => target());
        cli.writeRequests = [{ request: 'delete shop.orders', requestId: 'r1', outcome: 'pending' }];
        await vi.advanceTimersByTimeAsync(6_000);

        expect(ofKind('newWrites')).toHaveLength(1);
        const share = service.get('a');
        expect(share && service.isWaiting(share, 'r1')).toBe(true);

        cli.writeRequests = [{ request: 'delete shop.orders', requestId: 'r1', outcome: 'refused' }];
        await vi.advanceTimersByTimeAsync(2_000);
        expect(share?.waiting).toEqual([]);
    });

    it('backs off on unreadable replies and keeps the share', async () => {
        await service.start('a', 'Shop', program, async () => target());
        cli.list = async () => ({ kind: 'malformed' });
        await vi.advanceTimersByTimeAsync(60_000);

        expect(cli.count('list')).toBeLessThan(7);
        expect(service.isSharing('a')).toBe(true);
        expect(ofKind('ended')).toEqual([]);
    });

    it('reports a session that ended by itself', async () => {
        await service.start('a', 'Shop', program, async () => target());
        cli.open.clear();
        await vi.advanceTimersByTimeAsync(2_000);

        expect(ofKind('ended')).toMatchObject([{ cause: 'idle', share: { connectionName: 'Shop' } }]);
        expect(service.get('a')).toBeUndefined();
        await vi.advanceTimersByTimeAsync(10_000);
        expect(cli.count('list')).toBe(1);
    });

    it('keeps a share whose stop failed visible, and can stop it again', async () => {
        await service.start('a', 'Shop', program, async () => target());
        const stop = cli.stop;
        cli.stop = async () => ({ kind: 'timeout' });

        await expect(service.stop('a', 'removed')).resolves.toBe(false);
        expect(ofKind('stopFailed')).toHaveLength(1);
        expect(service.get('a')?.state).toBe('shared');

        cli.stop = stop;
        await expect(service.stop('a', 'command')).resolves.toBe(true);
        expect(service.get('a')).toBeUndefined();
    });

    it('ends every share when the window closes, also one that is starting', async () => {
        await service.start('a', 'Shop', program, async () => target());
        const starting = service.start('b', 'Other', program, async () => target());
        await service.stopAll('windowClosed');
        await starting;
        expect(cli.open.size).toBe(0);
    });
});

/** Writes everything it was given to a file, then answers like the CLI. */
const RECORDING_CLI = `
const fs = require('node:fs');
const args = process.argv.slice(2);
const stdin = fs.readFileSync(0, 'utf8');
fs.appendFileSync(process.env.STUB_LOG, JSON.stringify({ args, env: process.env, cwd: process.cwd(), stdin }) + '\\n');
process.stderr.write('noise on stderr\\n');
const name = args[args.indexOf('--session') + 1];
const reply = !args.includes('--password-stdin') && args[1] === 'start'
    ? { ok: false, error: { code: 'USAGE', usage: 'documentdb share start <address>' } }
    : args[1] === 'stop'
      ? { ok: true, result: { ended: true } }
      : { ok: true, result: { name, target: 'h:1', user: 'admin' } };
process.stdout.write(JSON.stringify(reply));
`;

describe('the password', () => {
    let folder: string;

    beforeEach(() => {
        folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cli sharing '));
        vi.stubEnv('STUB_LOG', path.join(folder, 'log.jsonl'));
        vi.stubEnv('DOCUMENTDB_SESSION', 'someone-elses');
        vi.stubEnv('DOCUMENTDB_AGENT', '1');
    });

    afterEach(() => {
        vi.unstubAllEnvs();
        fs.rmSync(folder, { recursive: true, force: true });
    });

    it('reaches a real process only through its stdin', async () => {
        const script = path.join(folder, 'stub.cjs');
        fs.writeFileSync(script, RECORDING_CLI);
        const found = await resolveCliProgram(script);
        if (found.kind !== 'found') {
            throw new Error(found.kind);
        }
        const service = new CliSharingServiceImpl();
        const events: CliSharingEvent[] = [];
        service.onEvent((event) => events.push(event));

        const result = await service.start('a', '$(calc) "Shop"', found.program, async () => target());
        expect(result.kind).toBe('started');
        await service.stop('a', 'command');

        const calls = fs
            .readFileSync(path.join(folder, 'log.jsonl'), 'utf8')
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line) as { args: string[]; env: Record<string, string>; stdin: string });
        expect(calls.map((call) => call.stdin)).toEqual(['', `${SECRET}\n`, '']);
        for (const call of calls) {
            expect(JSON.stringify({ args: call.args, env: call.env })).not.toContain(SECRET);
            expect(call.env.DOCUMENTDB_SESSION).toBeUndefined();
            expect(call.env.DOCUMENTDB_AGENT).toBeUndefined();
        }
        expect(JSON.stringify([result, events])).not.toContain(SECRET);
    }, 30_000);

    it('goes nowhere when the program does not answer like the CLI', async () => {
        const script = path.join(folder, 'other.cjs');
        fs.writeFileSync(script, `${RECORDING_CLI.split('process.stderr')[0]} process.stdout.write('hello');`);
        const found = await resolveCliProgram(script);
        if (found.kind !== 'found') {
            throw new Error(found.kind);
        }
        const result = await new CliSharingServiceImpl().start('a', 'Shop', found.program, async () => target());

        expect(result).toEqual({ kind: 'notCli' });
        expect(fs.readFileSync(path.join(folder, 'log.jsonl'), 'utf8')).not.toContain(SECRET);
    }, 30_000);
});

describe('the CLI path', () => {
    it.each([
        ['documentdb', 'notAbsolute'],
        ['./documentdb.exe', 'notAbsolute'],
        [path.join(os.tmpdir(), 'no-such-documentdb.exe'), 'missing'],
        [os.tmpdir(), 'missing'],
    ])('refuses %s', async (cliPath, kind) => {
        await expect(resolveCliProgram(cliPath)).resolves.toEqual({ kind });
    });
});

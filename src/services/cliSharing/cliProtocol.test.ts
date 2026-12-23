/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from 'vitest';
import {
    createSessionName,
    isStopped,
    parseListReply,
    parseProbeReply,
    parseShowReply,
    parseStartReply,
    shareStartArgs,
} from './cliProtocol';

const session = {
    name: 'my-db-a1b2',
    user: 'admin',
    target: '127.0.0.1:10260',
    writes: false,
    eval: false,
    agents: 'read',
    startedAt: '2026-01-01T08:00:00.000Z',
    endsAt: '2026-01-01T16:00:00.000Z',
};
const pending = { request: 'delete shop.orders', requestId: 'r16f0432786b15460-1', outcome: 'pending' };

function listed(extra: object): unknown {
    return { ok: true, result: { sessions: [{ ...session, ...extra }] } };
}

function noSession(lastSession?: object): unknown {
    return { ok: false, error: { code: 'NO_SESSION', message: 'No session.', lastSession, sessions: [] } };
}

describe('session names', () => {
    it.each([
        ['Shop (dev)', 'shop-dev-0a1b2c3d'],
        ['Café / Orders', 'cafe-orders-0a1b2c3d'],
        ['--password-stdin', 'password-stdin-0a1b2c3d'],
        ['数据库', 'connection-0a1b2c3d'],
        ['$(calc) & "x"\n', 'calc-x-0a1b2c3d'],
        ['a'.repeat(200), `${'a'.repeat(23)}-0a1b2c3d`],
        [`${'a'.repeat(22)} b`, `${'a'.repeat(22)}-0a1b2c3d`],
    ])('makes %j safe', (name, expected) => {
        expect(createSessionName(name, '0a1b2c3d')).toBe(expected);
        expect(createSessionName(name)).toMatch(/^[a-z0-9][a-z0-9_-]{0,31}$/);
    });

    it('never repeats a name', () => {
        expect(createSessionName('Shop')).not.toBe(createSessionName('Shop'));
    });
});

describe('CLI arguments', () => {
    it('keeps a user name that looks like an option in one argument', () => {
        expect(
            shareStartArgs({
                sessionName: 's-1',
                address: 'mongodb://h/',
                user: '--eval',
                tlsFlags: ['--tlsAllowInvalidCertificates'],
            }),
        ).toEqual([
            'share',
            'start',
            'mongodb://h/',
            '--username=--eval',
            '--tlsAllowInvalidCertificates',
            '--password-stdin',
            '--session',
            's-1',
            '--idle',
            '30m',
            '--max',
            '8h',
            '--agent-mode',
        ]);
    });
});

describe('CLI replies', () => {
    it.each([
        [{ ok: false, error: { code: 'USAGE', usage: 'documentdb share start <address> [options]' } }, 'supported'],
        [{ ok: false, error: { code: 'USAGE', message: '1 unexpected argument' } }, 'tooOld'],
        [{ hello: 'world' }, 'notCli'],
        [undefined, 'notCli'],
    ])('reads the probe reply %#', (reply, expected) => {
        expect(parseProbeReply(reply)).toBe(expected);
    });

    it('reads a started session', () => {
        expect(parseStartReply({ ok: true, result: session }, session.name)).toEqual({
            kind: 'started',
            status: {
                target: '127.0.0.1:10260',
                user: 'admin',
                endsAt: session.endsAt,
                writesAllowed: false,
                waiting: [],
            },
        });
    });

    it.each([
        ['another session', { ok: true, result: { ...session, name: 'other' } }, 'malformed'],
        ['no session', { ok: true }, 'malformed'],
        ['a wrong password', { ok: false, error: { code: 'AUTH_FAILED', message: 'sign-in failed' } }, 'authFailed'],
        ['text', 'started', 'malformed'],
    ])('reads a start reply with %s', (_name, reply, kind) => {
        expect(parseStartReply(reply, session.name).kind).toBe(kind);
    });

    it('keeps the reason of a failed start', () => {
        const reply = { ok: false, error: { code: 'CONNECTION_FAILED', message: 'connection refused' } };
        expect(parseStartReply(reply, session.name)).toEqual({
            kind: 'failed',
            code: 'CONNECTION_FAILED',
            reason: 'connection refused',
        });
    });

    it('lists only writes that still wait, and drops an id that could reach a shell', () => {
        const reply = listed({
            writeRequests: [
                pending,
                { ...pending, requestId: 'r2', outcome: 'refused' },
                { ...pending, requestId: "x'; calc" },
                { ...pending, requestId: '--session' },
                'garbage',
                { request: 'create-index shop.my orders', requestId: 'r3', outcome: 'pending' },
                { request: 'something-new', requestId: 'r4', outcome: 'pending' },
            ],
        });
        expect(parseListReply(reply, session.name)).toMatchObject({
            kind: 'open',
            status: {
                waiting: [
                    { id: pending.requestId, kind: 'delete', namespace: 'shop.orders' },
                    { id: 'r3', kind: 'createIndex', namespace: 'shop.my orders' },
                    { id: 'r4', kind: 'other', namespace: '' },
                ],
            },
        });
    });

    it.each([{ writes: true }, { eval: true }, { inserts: ['shop.orders'] }])('sees raised access in %j', (extra) => {
        expect(parseListReply(listed(extra), session.name)).toMatchObject({ status: { writesAllowed: true } });
    });

    it.each([
        ['after 30 minutes idle', 'idle'],
        ['after reaching its time limit of 8 hours', 'limit'],
        ['after share stop', 'stopped'],
        [undefined, 'unexpected'],
    ])('reads the end reason %j', (reason, cause) => {
        expect(parseListReply(noSession({ reason, endedAt: '2026-01-01T09:00:00.000Z' }), session.name)).toEqual({
            kind: 'ended',
            cause,
            endedAt: '2026-01-01T09:00:00.000Z',
        });
    });

    it.each([
        ['a session that does not answer', listed({ answering: false })],
        ['another session', { ok: true, result: { sessions: [{ ...session, name: 'other' }] } }],
        ['another error', { ok: false, error: { code: 'INTERNAL' } }],
        ['nothing', undefined],
    ])('does not take %s for an ended session', (_name, reply) => {
        expect(parseListReply(reply, session.name)).toEqual({ kind: 'unknown' });
    });

    it.each([
        [{ ok: true, result: { session: session.name, ended: true } }, true],
        [noSession(), true],
        [{ ok: true, result: {} }, false],
        [undefined, false],
    ])('knows whether the session is stopped %#', (reply, expected) => {
        expect(isStopped(reply)).toBe(expected);
    });

    it('returns a held write whole, and nothing for one that is no longer held', () => {
        const change = { requestId: 'r1', kind: 'delete', ns: 'shop.orders', filter: { status: 'old' } };
        expect(parseShowReply(change)).toEqual(change);
        expect(parseShowReply({ ok: false, error: { code: 'REQUEST_NOT_HELD' } })).toBeUndefined();
    });
});

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomBytes } from 'node:crypto';
import { z } from 'zod';

/** The arguments and JSON replies of the DocumentDB CLI. Pure: no VS Code, no processes. */

export const SHARE_IDLE = '30m';
export const SHARE_MAX = '8h';

const MAX_SESSION_NAME = 32;

/** A readable name that no other session has had. The CLI allows 1 to 32 of `[a-z0-9_-]`. */
export function createSessionName(connectionName: string, suffix: string = randomBytes(4).toString('hex')): string {
    const slug = connectionName
        .normalize('NFKD')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .slice(0, MAX_SESSION_NAME - suffix.length - 1)
        .replace(/^-+|-+$/g, '');
    return `${slug || 'connection'}-${suffix}`;
}

export interface ShareStartRequest {
    readonly sessionName: string;
    /** Connection string without user, password or TLS exception. */
    readonly address: string;
    readonly user: string;
    readonly tlsFlags: readonly string[];
}

export function shareStartArgs(request: ShareStartRequest): string[] {
    return [
        'share',
        'start',
        request.address,
        // One argument, so that a user name starting with a dash is not read as an option.
        `--username=${request.user}`,
        ...request.tlsFlags,
        '--password-stdin',
        '--session',
        request.sessionName,
        '--idle',
        SHARE_IDLE,
        '--max',
        SHARE_MAX,
        '--agent-mode',
    ];
}

/** Without an address the CLI only answers with its usage, which tells whether it has `share start`. */
export function probeArgs(sessionName: string): string[] {
    return ['share', 'start', '--session', sessionName, '--agent-mode'];
}

export function shareListArgs(sessionName: string): string[] {
    return ['share', 'list', '--session', sessionName, '--json'];
}

export function shareStopArgs(sessionName: string): string[] {
    return ['share', 'stop', '--session', sessionName, '--agent-mode'];
}

export function shareShowArgs(requestId: string, sessionName: string): string[] {
    return ['share', 'show', requestId, '--session', sessionName, '--json'];
}

export function shareAllowArgs(requestId: string, sessionName: string): string[] {
    return ['share', 'allow', requestId, '--session', sessionName];
}

const errorReplySchema = z.object({
    ok: z.literal(false),
    error: z.object({
        code: z.string(),
        message: z.string().optional(),
        usage: z.string().optional(),
        lastSession: z.object({ endedAt: z.string().optional(), reason: z.string().optional() }).optional(),
    }),
});

const writeRequestSchema = z.object({
    // The id reaches a terminal command line, so its characters are limited here.
    requestId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/),
    request: z.string(),
    outcome: z.string(),
});

const sessionSchema = z.object({
    name: z.string(),
    target: z.string().optional(),
    user: z.string().nullish(),
    answering: z.boolean().optional(),
    writes: z.boolean().optional(),
    eval: z.boolean().optional(),
    inserts: z.array(z.string()).optional(),
    endsAt: z.string().optional(),
    idleEndsAt: z.string().nullish(),
    writeRequests: z.array(z.unknown()).optional(),
});

const startedReplySchema = z.object({ ok: z.literal(true), result: sessionSchema });
const listReplySchema = z.object({ ok: z.literal(true), result: z.object({ sessions: z.array(sessionSchema) }) });
const stoppedReplySchema = z.object({ ok: z.literal(true), result: z.object({ ended: z.literal(true) }) });

export type WriteKind = 'insert' | 'update' | 'delete' | 'createIndex' | 'other';

export interface WaitingWrite {
    readonly id: string;
    readonly kind: WriteKind;
    /** `<database>.<collection>`, as the CLI reports it. */
    readonly namespace: string;
}

export interface SessionStatus {
    readonly target: string;
    readonly user: string;
    readonly endsAt: string | undefined;
    readonly idleEndsAt: string | undefined;
    /** Someone raised access in a terminal, so some changes run without a question. */
    readonly writesAllowed: boolean;
    readonly waiting: readonly WaitingWrite[];
}

const WRITE_KINDS: Readonly<Record<string, WriteKind>> = {
    insert: 'insert',
    update: 'update',
    delete: 'delete',
    'create-index': 'createIndex',
};

function toWaitingWrites(requests: readonly unknown[] | undefined): WaitingWrite[] {
    return (requests ?? []).flatMap((item): WaitingWrite[] => {
        const parsed = writeRequestSchema.safeParse(item);
        if (!parsed.success || parsed.data.outcome !== 'pending') {
            return [];
        }
        const [, command = '', namespace = ''] = /^(\S+)\s*([^]*)$/.exec(parsed.data.request) ?? [];
        return [{ id: parsed.data.requestId, kind: WRITE_KINDS[command] ?? 'other', namespace }];
    });
}

function toStatus(session: z.infer<typeof sessionSchema>): SessionStatus {
    return {
        target: session.target ?? '',
        user: session.user ?? '',
        endsAt: session.endsAt,
        idleEndsAt: session.idleEndsAt ?? undefined,
        writesAllowed: session.writes === true || session.eval === true || (session.inserts?.length ?? 0) > 0,
        waiting: toWaitingWrites(session.writeRequests),
    };
}

export type ProbeReply = 'supported' | 'tooOld' | 'notCli';

export function parseProbeReply(value: unknown): ProbeReply {
    const reply = errorReplySchema.safeParse(value);
    if (!reply.success) {
        return 'notCli';
    }
    return /\bshare start\b/.test(reply.data.error.usage ?? '') ? 'supported' : 'tooOld';
}

export type StartReply =
    | { readonly kind: 'started'; readonly status: SessionStatus }
    | { readonly kind: 'authFailed' }
    | { readonly kind: 'failed'; readonly code: string; readonly reason: string }
    | { readonly kind: 'malformed' };

export function parseStartReply(value: unknown, sessionName: string): StartReply {
    const started = startedReplySchema.safeParse(value);
    if (started.success) {
        return started.data.result.name === sessionName
            ? { kind: 'started', status: toStatus(started.data.result) }
            : { kind: 'malformed' };
    }
    const failed = errorReplySchema.safeParse(value);
    if (!failed.success) {
        return { kind: 'malformed' };
    }
    const { code, message } = failed.data.error;
    return code === 'AUTH_FAILED' ? { kind: 'authFailed' } : { kind: 'failed', code, reason: message ?? code };
}

export type EndCause = 'idle' | 'limit' | 'stopped' | 'unexpected';

export type ListReply =
    | { readonly kind: 'open'; readonly status: SessionStatus }
    | { readonly kind: 'ended'; readonly cause: EndCause; readonly endedAt: string | undefined }
    | { readonly kind: 'unknown' };

function endCause(reason: string | undefined): EndCause {
    if (!reason) {
        return 'unexpected';
    }
    if (/\bidle\b/i.test(reason)) {
        return 'idle';
    }
    return /\blimit\b/i.test(reason) ? 'limit' : 'stopped';
}

export function parseListReply(value: unknown, sessionName: string): ListReply {
    const listed = listReplySchema.safeParse(value);
    if (listed.success) {
        const session = listed.data.result.sessions.find((item) => item.name === sessionName);
        return session && session.answering !== false
            ? { kind: 'open', status: toStatus(session) }
            : { kind: 'unknown' };
    }
    const failed = errorReplySchema.safeParse(value);
    if (failed.success && failed.data.error.code === 'NO_SESSION') {
        const last = failed.data.error.lastSession;
        return { kind: 'ended', cause: endCause(last?.reason), endedAt: last?.endedAt };
    }
    return { kind: 'unknown' };
}

/** A session that no longer exists counts as stopped. */
export function isStopped(value: unknown): boolean {
    if (stoppedReplySchema.safeParse(value).success) {
        return true;
    }
    const failed = errorReplySchema.safeParse(value);
    return failed.success && failed.data.error.code === 'NO_SESSION';
}

/** The held write as the CLI describes it, or `undefined` when it is no longer held. */
export function parseShowReply(value: unknown): Record<string, unknown> | undefined {
    const parsed = z.looseObject({ requestId: z.string(), kind: z.string(), ns: z.string() }).safeParse(value);
    return parsed.success ? parsed.data : undefined;
}

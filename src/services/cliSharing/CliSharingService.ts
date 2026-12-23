/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type CliProgram, type CliRunner, runCli } from './cliProgram';
import {
    type EndCause,
    type ListReply,
    type SessionStatus,
    type WaitingWrite,
    createSessionName,
    isStopped,
    parseListReply,
    parseProbeReply,
    parseShowReply,
    parseStartReply,
    probeArgs,
    shareListArgs,
    shareShowArgs,
    shareStartArgs,
    shareStopArgs,
} from './cliProtocol';
import { type ShareTarget } from './shareTarget';

/** Why the extension itself ends a share. */
export type StopReason =
    | 'command'
    | 'cancelled'
    | 'disconnected'
    | 'removed'
    | 'edited'
    | 'windowClosed'
    | 'settingCleared';

export interface Share {
    readonly clusterId: string;
    readonly connectionName: string;
    readonly program: CliProgram;
    readonly sessionName: string;
    readonly state: 'starting' | 'shared' | 'stopping';
    /** The server as the CLI names it, so that an agent can compare it with a reply. */
    readonly target: string;
    readonly user: string;
    readonly writesAllowed: boolean;
    readonly waiting: readonly WaitingWrite[];
}

export type StartResult =
    | { readonly kind: 'started'; readonly share: Share }
    | { readonly kind: 'alreadyShared' }
    /** The share was ended (stop, disconnect, edit, removal) before it was ready. */
    | { readonly kind: 'cancelled' }
    /** `loadTarget` found nothing to share; it has told the person why. */
    | { readonly kind: 'noTarget' }
    | { readonly kind: 'authFailed' }
    | { readonly kind: 'failed'; readonly code: string; readonly reason: string }
    | { readonly kind: 'timeout' }
    | { readonly kind: 'notRunnable' }
    | { readonly kind: 'notCli' }
    | { readonly kind: 'tooOld' };

export type CliSharingEvent =
    | { readonly kind: 'changed'; readonly clusterId: string }
    | { readonly kind: 'newWrites'; readonly share: Share; readonly writes: readonly WaitingWrite[] }
    | { readonly kind: 'ended'; readonly share: Share; readonly cause: EndCause; readonly endedAt: string | undefined }
    | { readonly kind: 'stopped'; readonly share: Share; readonly reason: StopReason }
    | { readonly kind: 'stopFailed'; readonly share: Share; readonly reason: StopReason };

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

interface Entry extends Mutable<Share> {
    /** Set as soon as the share has to end, whatever the CLI is doing at that moment. */
    stopReason?: StopReason;
    stopping?: Promise<boolean>;
    started: Promise<unknown>;
    endsAt?: string;
    announced: Set<string>;
    timer?: NodeJS.Timeout;
}

export interface CliSharingOptions {
    readonly run?: CliRunner;
    readonly pollMs?: number;
    readonly maxPollMs?: number;
}

const PROBE_TIMEOUT_MS = 30_000;
const START_TIMEOUT_MS = 60_000;
const COMMAND_TIMEOUT_MS = 15_000;

/**
 * The CLI sessions this window has started, by stable `clusterId`. Knows nothing of VS Code: the
 * tree, the messages and the telemetry follow its events.
 */
export class CliSharingServiceImpl {
    private readonly entries = new Map<string, Entry>();
    private readonly listeners = new Set<(event: CliSharingEvent) => void>();
    private readonly checkedPrograms = new Set<string>();
    private readonly run: CliRunner;
    private readonly pollMs: number;
    private readonly maxPollMs: number;

    constructor(options: CliSharingOptions = {}) {
        this.run = options.run ?? runCli;
        this.pollMs = options.pollMs ?? 2_000;
        this.maxPollMs = options.maxPollMs ?? 30_000;
    }

    public onEvent(listener: (event: CliSharingEvent) => void): { dispose(): void } {
        this.listeners.add(listener);
        return { dispose: (): void => void this.listeners.delete(listener) };
    }

    public get(clusterId: string): Share | undefined {
        return this.entries.get(clusterId);
    }

    /** Whether this write still waits for a decision. A `Share` is live: its fields follow the session. */
    public isWaiting(share: Share, writeId: string): boolean {
        return this.get(share.clusterId) === share && share.waiting.some((write) => write.id === writeId);
    }

    /** Whether a disconnect or an edit has a session to end. One that is already ending does not count. */
    public isSharing(clusterId: string): boolean {
        const entry = this.entries.get(clusterId);
        return entry !== undefined && entry.stopReason === undefined;
    }

    /** Follows a rename, for the messages that come later. */
    public rename(clusterId: string, connectionName: string): void {
        const entry = this.entries.get(clusterId);
        if (entry) {
            entry.connectionName = connectionName;
        }
    }

    /**
     * `loadTarget` runs after the share is registered, so an edit that comes later ends this session
     * and one that came earlier is what it reads.
     */
    public async start(
        clusterId: string,
        connectionName: string,
        program: CliProgram,
        loadTarget: () => Promise<ShareTarget | undefined>,
    ): Promise<StartResult> {
        if (this.entries.has(clusterId)) {
            return { kind: 'alreadyShared' };
        }
        const entry: Entry = {
            clusterId,
            connectionName,
            program,
            sessionName: createSessionName(connectionName),
            state: 'starting',
            target: '',
            user: '',
            writesAllowed: false,
            waiting: [],
            announced: new Set(),
            started: Promise.resolve(),
        };
        this.entries.set(clusterId, entry);
        this.changed(entry);
        const starting = this.signIn(entry, loadTarget);
        entry.started = starting.catch(() => undefined);
        try {
            const result = await starting;
            // A stop that came in between owns the entry and removes it.
            if (entry.stopReason !== undefined) {
                return { kind: 'cancelled' };
            }
            if (result.kind === 'started') {
                entry.state = 'shared';
                this.changed(entry);
                this.schedule(entry, this.pollMs);
            } else {
                this.remove(entry);
            }
            return result;
        } catch (error) {
            this.remove(entry);
            throw error;
        }
    }

    private async signIn(entry: Entry, loadTarget: () => Promise<ShareTarget | undefined>): Promise<StartResult> {
        const problem = await this.checkProgram(entry);
        if (problem) {
            return problem;
        }
        const target = entry.stopReason === undefined ? await loadTarget() : undefined;
        if (!target || entry.stopReason !== undefined) {
            return { kind: entry.stopReason === undefined ? 'noTarget' : 'cancelled' };
        }
        entry.target = target.hosts;
        entry.user = target.user;
        const args = shareStartArgs({ ...target, sessionName: entry.sessionName });
        const reply = await this.run(entry.program, args, {
            timeoutMs: START_TIMEOUT_MS,
            stdin: `${target.password}\n`,
        });
        if (reply.kind === 'notRunnable') {
            return { kind: 'notRunnable' };
        }
        const started = parseStartReply(reply.kind === 'json' ? reply.value : undefined, entry.sessionName);
        if (started.kind === 'started') {
            this.apply(entry, started.status);
            return { kind: 'started', share: entry };
        }
        if (started.kind === 'authFailed') {
            return started;
        }
        // The session may have opened although its reply was lost or could not be read.
        if (reply.kind !== 'json' || started.kind === 'malformed') {
            await this.stopSession(entry);
            return { kind: reply.kind === 'timeout' ? 'timeout' : 'notCli' };
        }
        // An error text that repeats the password must not reach a message.
        const reason = started.reason.includes(target.password) ? started.code : started.reason;
        return { kind: 'failed', code: started.code, reason };
    }

    /** Before the password goes to a program, that program has to answer like the CLI. */
    private async checkProgram(entry: Entry): Promise<StartResult | undefined> {
        const key = `${entry.program.path}\n${entry.program.version}`;
        if (this.checkedPrograms.has(key)) {
            return undefined;
        }
        const reply = await this.run(entry.program, probeArgs(entry.sessionName), { timeoutMs: PROBE_TIMEOUT_MS });
        if (reply.kind === 'notRunnable' || reply.kind === 'timeout') {
            return { kind: reply.kind };
        }
        const probe = parseProbeReply(reply.kind === 'json' ? reply.value : undefined);
        if (probe !== 'supported') {
            return { kind: probe };
        }
        this.checkedPrograms.add(key);
        return undefined;
    }

    /** Ends the share. Resolves to `false` when the session could not be ended; it can be tried again. */
    public async stop(clusterId: string, reason: StopReason): Promise<boolean> {
        const entry = this.entries.get(clusterId);
        if (!entry) {
            return true;
        }
        entry.stopping ??= this.stopEntry(entry, reason);
        return entry.stopping;
    }

    private async stopEntry(entry: Entry, reason: StopReason): Promise<boolean> {
        const wasShared = entry.state === 'shared';
        entry.stopReason = reason;
        entry.state = 'stopping';
        clearTimeout(entry.timer);
        this.changed(entry);
        await entry.started;
        if (await this.stopSession(entry)) {
            this.remove(entry);
            if (wasShared) {
                this.emit({ kind: 'stopped', share: entry, reason });
            }
            return true;
        }
        entry.state = 'shared';
        entry.stopping = undefined;
        this.changed(entry);
        this.schedule(entry, this.pollMs);
        this.emit({ kind: 'stopFailed', share: entry, reason });
        return false;
    }

    public async stopAll(reason: StopReason): Promise<void> {
        await Promise.all([...this.entries.keys()].map((clusterId) => this.stop(clusterId, reason)));
    }

    private async stopSession(entry: Entry): Promise<boolean> {
        const reply = await this.run(entry.program, shareStopArgs(entry.sessionName), {
            timeoutMs: COMMAND_TIMEOUT_MS,
        });
        return reply.kind === 'json' && isStopped(reply.value);
    }

    /** The full held write, or `undefined` when it is no longer waiting or cannot be read. */
    public async showWrite(share: Share, writeId: string): Promise<Record<string, unknown> | undefined> {
        const reply = await this.run(share.program, shareShowArgs(writeId, share.sessionName), {
            timeoutMs: COMMAND_TIMEOUT_MS,
        });
        return reply.kind === 'json' ? parseShowReply(reply.value) : undefined;
    }

    private schedule(entry: Entry, delayMs: number): void {
        clearTimeout(entry.timer);
        entry.timer = setTimeout(() => {
            void this.poll(entry, delayMs);
        }, delayMs);
        entry.timer.unref();
    }

    /** The next poll is set only after this one, so two never overlap. */
    private async poll(entry: Entry, delayMs: number): Promise<void> {
        const reply = await this.run(entry.program, shareListArgs(entry.sessionName), {
            timeoutMs: COMMAND_TIMEOUT_MS,
        });
        if (entry.state !== 'shared') {
            return;
        }
        const list: ListReply =
            reply.kind === 'json' ? parseListReply(reply.value, entry.sessionName) : { kind: 'unknown' };
        if (list.kind === 'open') {
            this.update(entry, list.status);
            this.schedule(entry, this.pollMs);
            return;
        }
        if (list.kind === 'ended') {
            this.end(entry, list.cause, list.endedAt);
            return;
        }
        // Without an answer the session is over once its own time limit has passed.
        if (entry.endsAt !== undefined && Date.now() > Date.parse(entry.endsAt)) {
            this.end(entry, 'limit', entry.endsAt);
            return;
        }
        this.schedule(entry, Math.min(delayMs * 2, this.maxPollMs));
    }

    private end(entry: Entry, cause: EndCause, endedAt: string | undefined): void {
        this.remove(entry);
        // An earlier stop that failed has already told its reason.
        if (entry.stopReason === undefined) {
            this.emit({ kind: 'ended', share: entry, cause, endedAt });
        }
    }

    private apply(entry: Entry, status: SessionStatus): void {
        entry.writesAllowed = status.writesAllowed;
        entry.waiting = status.waiting;
        entry.target = status.target || entry.target;
        entry.endsAt = status.endsAt;
    }

    private update(entry: Entry, status: SessionStatus): void {
        const before = `${entry.writesAllowed}:${entry.waiting.length}`;
        this.apply(entry, status);
        if (before !== `${entry.writesAllowed}:${entry.waiting.length}`) {
            this.changed(entry);
        }
        const writes = entry.waiting.filter((write) => !entry.announced.has(write.id));
        if (writes.length > 0) {
            writes.forEach((write) => entry.announced.add(write.id));
            this.emit({ kind: 'newWrites', share: entry, writes });
        }
    }

    private remove(entry: Entry): void {
        clearTimeout(entry.timer);
        if (this.entries.get(entry.clusterId) === entry) {
            this.entries.delete(entry.clusterId);
            this.changed(entry);
        }
    }

    private changed(entry: Entry): void {
        this.emit({ kind: 'changed', clusterId: entry.clusterId });
    }

    private emit(event: CliSharingEvent): void {
        this.listeners.forEach((listener) => listener(event));
    }
}

export const CliSharingService = new CliSharingServiceImpl();

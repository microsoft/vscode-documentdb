/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { UserCancelledError } from '@microsoft/vscode-azext-utils';
import * as l10n from '@vscode/l10n';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import * as vscode from 'vscode';
import { CliSharingService } from '../services/cliSharing/CliSharingService';
import {
    getBindingLifetimeSignal,
    getRetiredBindingReason,
    retireConnectionBindings,
} from './connectionBindingRetirement';
import { getConnectionSurfaces, registerConnectionSurface, type ConnectionSurface } from './connectionSurfaces';
import {
    canSaveEdit,
    commitTeardown,
    confirmTeardown,
    ensureDisconnectedForEdit,
    latchForTeardown,
    teardownConnection,
    withConnectionRemoval,
} from './connectionTeardown';
import { type ConnectionUnavailableReason } from './ConnectionUnavailableError';

const mocks = vi.hoisted(() => ({
    getSetting: vi.fn(),
    getConflictingTasks: vi.fn(),
    getLatchReason: vi.fn(),
    getEpoch: vi.fn(),
    latch: vi.fn(),
    unlatch: vi.fn(),
    deleteClient: vi.fn(),
    exists: vi.fn(),
    hasPendingStartup: vi.fn(),
    retireBoundViews: vi.fn(),
    clearLastVerifiedIdentity: vi.fn(),
    deleteCredentials: vi.fn(),
    clearEntraTokenFailure: vi.fn(),
    getRegisteredShellTerminals: vi.fn(),
    getPlaygroundEvaluators: vi.fn(),
    stopPlaygroundEvaluator: vi.fn(),
    clearRemovedPlaygroundConnections: vi.fn(),
    event: vi.fn(),
}));

vi.mock('@microsoft/vscode-azext-utils', () => ({
    UserCancelledError: class UserCancelledError extends Error {},
    callWithTelemetryAndErrorHandling: async (
        event: string,
        callback: (context: { telemetry: object; errorHandling: object }) => Promise<void>,
    ): Promise<void> => {
        const telemetry = { properties: {}, measurements: {} };
        try {
            await callback({ telemetry, errorHandling: {} });
        } catch (error) {
            if (!(error instanceof UserCancelledError)) {
                throw error;
            }
        } finally {
            mocks.event(event, telemetry);
        }
    },
}));
vi.mock('../services/SettingsService', () => ({ SettingsService: { getSetting: mocks.getSetting } }));
vi.mock('../services/taskService/taskService', () => ({
    TaskService: { getConflictingTasks: mocks.getConflictingTasks },
}));
vi.mock('./ClustersClient', () => ({ ClustersClient: mocks }));
vi.mock('./CredentialCache', () => ({ CredentialCache: { deleteCredentials: mocks.deleteCredentials } }));
vi.mock('./auth/entraErrors/entraTokenFailures', () => ({ clearEntraTokenFailure: mocks.clearEntraTokenFailure }));
vi.mock('./shell/ShellTerminalLinkProvider', () => ({
    getRegisteredShellTerminals: mocks.getRegisteredShellTerminals,
}));
vi.mock('../commands/playground/executePlaygroundCode', () => ({
    getPlaygroundEvaluators: mocks.getPlaygroundEvaluators,
    stopPlaygroundEvaluator: mocks.stopPlaygroundEvaluator,
    clearRemovedPlaygroundConnections: mocks.clearRemovedPlaygroundConnections,
}));

const clusterId = 'example-cluster';
const otherId = 'other-cluster';
const refreshTree = vi.fn();
const showWarningMessage: (
    message: string,
    options: vscode.MessageOptions,
    ...items: string[]
) => Thenable<string | undefined> = vscode.window.showWarningMessage;
const showWarning = vi.mocked(showWarningMessage);
const showError = vi.mocked(vscode.window.showErrorMessage);
const registrations: vscode.Disposable[] = [];

function register(
    kind: ConnectionSurface['kind'],
    dirty = false,
    target = clusterId,
    editable = kind === 'documentView',
): ConnectionSurface {
    const surface = { clusterId: target, kind, editable, isDirty: () => dirty, disable: vi.fn(), dispose: vi.fn() };
    registrations.push(registerConnectionSurface(surface));
    return surface;
}

describe('connection teardown', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        mocks.getConflictingTasks.mockReturnValue([]);
        mocks.exists.mockReturnValue(true);
        mocks.hasPendingStartup.mockReturnValue(false);
        mocks.retireBoundViews.mockReturnValue(1);
        mocks.getRegisteredShellTerminals.mockReturnValue([]);
        mocks.getPlaygroundEvaluators.mockReturnValue(new Map());
        vi.spyOn(vscode.l10n, 't').mockImplementation(l10n.t);
    });

    afterEach(() => {
        for (const registration of registrations.splice(0)) {
            registration.dispose();
        }
        vi.restoreAllMocks();
    });

    it.each([false, true])(
        'does not remove connections when the user cancels (chose Close all: %s)',
        async (choseClose) => {
            const draft = register('documentView', true);
            const remove = vi.fn();
            if (choseClose) {
                showWarning.mockImplementationOnce(async (_title, _options, ...items) => items[0]);
            }

            await expect(withConnectionRemoval([clusterId, otherId], remove)).rejects.toBeInstanceOf(
                UserCancelledError,
            );

            expect(showWarning).toHaveBeenCalledTimes(choseClose ? 2 : 1);
            expect(mocks.latch).not.toHaveBeenCalled();
            expect(draft.dispose).not.toHaveBeenCalled();
            expect(draft.disable).not.toHaveBeenCalled();
            expect(remove).not.toHaveBeenCalled();
            expect(mocks.clearRemovedPlaygroundConnections).not.toHaveBeenCalled();
        },
    );

    it('fences the whole batch before removal and leaves a surviving connection reconnectable', async () => {
        const latches = new Map<string, string>();
        const epochs = new Map<string, number>();
        mocks.getLatchReason.mockImplementation((id: string) => latches.get(id));
        mocks.getEpoch.mockImplementation((id: string) => epochs.get(id) ?? 0);
        mocks.latch.mockImplementation((id: string, reason: string) => {
            latches.set(id, reason);
            epochs.set(id, (epochs.get(id) ?? 0) + 1);
        });
        mocks.unlatch.mockImplementation((id: string) => {
            latches.delete(id);
        });
        mocks.getSetting.mockReturnValue('keepOpenDisabled');
        const draft = register('documentView', true);
        const binding = { clusterId, fingerprint: 'same-account', generation: 1 };
        const signal = getBindingLifetimeSignal(binding);
        mocks.retireBoundViews.mockImplementation((id: string): number => {
            retireConnectionBindings(id, binding.generation);
            return binding.generation;
        });
        const untouchedView = register('documentView', true, otherId);
        const failedDelete = new Error('Storage write failed');
        let fresh: ConnectionSurface | undefined;

        await expect(
            withConnectionRemoval([clusterId, otherId], async (remove) => {
                await remove(clusterId, async () => {
                    expect(latches.get(otherId)).toBe('connectionRemoved');
                    expect(draft.disable).toHaveBeenCalledExactlyOnceWith('sessionEnded');
                    fresh = register('collectionView');
                    throw failedDelete;
                });
            }),
        ).rejects.toBe(failedDelete);

        expect(latches.get(clusterId)).toBe('userDisconnected');
        expect(draft.disable).toHaveBeenCalledExactlyOnceWith('sessionEnded');
        expect(getRetiredBindingReason(binding)).toBe('sessionEnded');
        expect(signal.aborted).toBe(true);
        expect(getBindingLifetimeSignal(binding).aborted).toBe(true);
        expect(getBindingLifetimeSignal({ ...binding, generation: 2 }).aborted).toBe(false);
        expect(getConnectionSurfaces(clusterId)).toEqual([fresh]);
        expect(fresh?.disable).not.toHaveBeenCalled();
        expect(draft.isDirty?.()).toBe(true);
        expect(draft.dispose).not.toHaveBeenCalled();
        expect(latches.has(otherId)).toBe(false);
        expect(untouchedView.disable).not.toHaveBeenCalled();
        expect(mocks.clearRemovedPlaygroundConnections).not.toHaveBeenCalled();
    });

    it('skips the choice modal when there are no surfaces and leaves preflight read-only', async () => {
        await expect(confirmTeardown(clusterId, 'userDisconnected')).resolves.toEqual({
            outcome: 'confirmed',
            choice: 'close',
        });
        expect(showWarning).not.toHaveBeenCalled();
        expect(mocks.latch).not.toHaveBeenCalled();
        expect(mocks.deleteClient).not.toHaveBeenCalled();
    });

    it.each(['userDisconnected', 'connectionRemoved'] as const)(
        'always asks before discarding dirty editors for %s, even with closeAll configured',
        async (reason) => {
            const draft = register('documentView', true);
            mocks.getSetting.mockReturnValue('closeAll');
            await expect(confirmTeardown(clusterId, reason)).resolves.toEqual({ outcome: 'cancelled' });
            expect(showWarning).toHaveBeenCalledExactlyOnceWith(
                'Discard unsaved document changes?',
                expect.objectContaining({ modal: true }),
                'Discard changes',
            );
            expect(draft.dispose).not.toHaveBeenCalled();
            expect(mocks.latch).not.toHaveBeenCalled();
        },
    );

    it('closes read-only Document Views without discard confirmation', async (): Promise<void> => {
        const readOnly = register('documentView', false, clusterId, false);
        mocks.getSetting.mockReturnValue('closeAll');

        await teardownConnection(clusterId, 'userDisconnected', refreshTree);

        expect(readOnly.dispose).toHaveBeenCalledOnce();
        expect(readOnly.disable).not.toHaveBeenCalled();
        expect(showWarning).not.toHaveBeenCalled();
    });

    it.each(['disconnect', 'remove'] as const)(
        'cancels %s before mutation while a dirty report is delayed',
        async (route): Promise<void> => {
            const draft = register('documentView');
            const hostDraft = { contents: 'original', dirty: false };
            const editedDraft = { contents: 'unsaved draft', dirty: true };
            vi.spyOn(draft, 'isDirty').mockImplementation(() => hostDraft.dirty);
            let deliverReport!: (report: typeof hostDraft) => void;
            const report = new Promise<typeof hostDraft>((resolve) => {
                deliverReport = resolve;
            }).then((value): void => {
                Object.assign(hostDraft, value);
            });
            showWarning.mockImplementationOnce(async () => {
                expect(draft.isDirty?.()).toBe(false);
                expect(hostDraft.contents).toBe('original');
                return undefined;
            });
            mocks.getSetting.mockReturnValue('closeAll');
            const remove = vi.fn();
            const pending =
                route === 'remove'
                    ? withConnectionRemoval([clusterId, otherId], remove)
                    : teardownConnection(clusterId, 'userDisconnected', refreshTree);
            await expect(pending).rejects.toBeInstanceOf(UserCancelledError);

            expect(draft.isDirty?.()).toBe(false);
            expect(hostDraft.contents).toBe('original');
            expect(getConnectionSurfaces(clusterId)).toEqual([draft]);
            expect(showWarning).toHaveBeenCalledExactlyOnceWith(
                'Discard unsaved document changes?',
                expect.objectContaining({ modal: true }),
                'Discard changes',
            );
            expect(draft.dispose).not.toHaveBeenCalled();
            expect(draft.disable).not.toHaveBeenCalled();
            expect(mocks.latch).not.toHaveBeenCalled();
            expect(mocks.retireBoundViews).not.toHaveBeenCalled();
            expect(mocks.deleteClient).not.toHaveBeenCalled();
            expect(mocks.deleteCredentials).not.toHaveBeenCalled();
            expect(refreshTree).not.toHaveBeenCalled();
            expect(remove).not.toHaveBeenCalled();
            expect(mocks.clearRemovedPlaygroundConnections).not.toHaveBeenCalled();

            deliverReport(editedDraft);
            await report;
            expect(hostDraft.contents).toBe('unsaved draft');
            expect(draft.isDirty?.()).toBe(true);
            expect(getConnectionSurfaces(clusterId)).toEqual([draft]);
        },
    );

    it.each(['disconnect', 'batch'] as const)(
        'only closes the exact editable surfaces confirmed before the discard modal for %s',
        async (route): Promise<void> => {
            const draft = register('documentView');
            const readOnly = register('documentView', false, clusterId, false);
            const collection = register('collectionView');
            const dashboard = register('clusterDashboard');
            const otherDraft = route === 'batch' ? register('documentView', false, otherId) : undefined;
            const latches = new Map<string, ConnectionUnavailableReason>();
            mocks.getLatchReason.mockImplementation((id: string) => latches.get(id));
            mocks.getEpoch.mockReturnValue(1);
            mocks.latch.mockImplementation((id: string, reason: ConnectionUnavailableReason): void => {
                latches.set(id, reason);
            });
            mocks.getSetting.mockReturnValue('closeAll');
            let late!: ConnectionSurface;
            showWarning.mockImplementationOnce(async (_title, _options, ...items) => {
                late = register('documentView');
                return items[0];
            });
            let afterLatch: ConnectionSurface | undefined;
            const deleteStored = vi.fn(async (): Promise<void> => {
                afterLatch = register('documentView', false, otherId);
            });
            if (route === 'batch') {
                await withConnectionRemoval([clusterId, otherId], async (remove) => {
                    await remove(clusterId, deleteStored);
                    await remove(otherId, async () => {});
                });
            } else {
                await teardownConnection(clusterId, 'userDisconnected', refreshTree);
            }

            expect(showWarning).toHaveBeenCalledExactlyOnceWith(
                'Discard unsaved document changes?',
                expect.objectContaining({ modal: true }),
                'Discard changes',
            );
            for (const surface of [draft, readOnly, collection, dashboard]) {
                expect(surface.dispose).toHaveBeenCalledOnce();
                expect(surface.disable).not.toHaveBeenCalled();
            }
            expect(late.dispose).not.toHaveBeenCalled();
            expect(late.disable).toHaveBeenCalledExactlyOnceWith('sessionEnded');
            if (route === 'batch') {
                expect(otherDraft?.dispose).toHaveBeenCalledOnce();
                expect(otherDraft?.disable).not.toHaveBeenCalled();
                expect(afterLatch?.dispose).not.toHaveBeenCalled();
                expect(afterLatch?.disable).toHaveBeenCalledExactlyOnceWith('sessionEnded');
                expect(deleteStored).toHaveBeenCalledOnce();
                expect(mocks.latch.mock.calls.map(([id]) => id)).toEqual([clusterId, otherId]);
            }
        },
    );

    it('honors modal cancellation without changing the connection', async () => {
        const draft = register('documentView', true);
        await expect(teardownConnection(clusterId, 'userDisconnected', refreshTree)).rejects.toBeInstanceOf(
            UserCancelledError,
        );
        expect(showWarning).toHaveBeenCalledExactlyOnceWith(
            'Disconnect?',
            expect.objectContaining({ modal: true }),
            'Close all',
            'Keep open',
        );
        expect(draft.dispose).not.toHaveBeenCalled();
        expect(draft.disable).not.toHaveBeenCalled();
        expect(mocks.latch).not.toHaveBeenCalled();
    });

    it('names a task before asking what to do with tabs', async () => {
        register('collectionView');
        mocks.getConflictingTasks.mockReturnValue([{ taskName: 'Copy orders', taskType: 'copy' }]);
        await expect(confirmTeardown(clusterId, 'userDisconnected')).resolves.toEqual({ outcome: 'blockedByTask' });
        expect(showError).toHaveBeenCalledWith(
            expect.any(String),
            expect.objectContaining({ modal: true, detail: expect.stringContaining('Copy orders') }),
        );
        expect(showWarning).not.toHaveBeenCalled();
        expect(mocks.latch).not.toHaveBeenCalled();
    });

    it('blocks a lease started during the modal without mutating surfaces, cache or workers', async () => {
        const draft = register('documentView', true);
        showWarning.mockImplementationOnce(async (_title, _options, ...items) => {
            mocks.getConflictingTasks.mockReturnValue([{ taskName: 'Export documents', taskType: 'export' }]);
            return items[1];
        });

        await expect(teardownConnection(clusterId, 'userDisconnected', refreshTree)).rejects.toBeInstanceOf(
            UserCancelledError,
        );
        expect(showError).toHaveBeenCalledWith(
            expect.any(String),
            expect.objectContaining({ modal: true, detail: expect.stringContaining('Export documents') }),
        );
        expect(mocks.latch).not.toHaveBeenCalled();
        expect(draft.disable).not.toHaveBeenCalled();
        expect(mocks.stopPlaygroundEvaluator).not.toHaveBeenCalled();
        expect(mocks.deleteClient).not.toHaveBeenCalled();
        expect(refreshTree).not.toHaveBeenCalled();
        expect(mocks.clearRemovedPlaygroundConnections).not.toHaveBeenCalled();
        expect(mocks.event).toHaveBeenCalledExactlyOnceWith(
            'connection.disconnect',
            expect.objectContaining({ properties: expect.objectContaining({ blockedByTask: 'true' }) }),
        );
    });

    it('fences once, disables all matching surfaces, stops only matching workers, and keeps credentials and pin', async () => {
        const surfaces = [register('documentView', true), register('collectionView'), register('clusterDashboard')];
        const unrelated = register('documentView', true, otherId);
        const disconnect = vi.fn();
        const otherShell = vi.fn();
        mocks.getRegisteredShellTerminals.mockReturnValue([
            { info: { clusterId }, disconnect },
            { info: { clusterId: otherId }, disconnect: otherShell },
        ]);
        mocks.getPlaygroundEvaluators.mockReturnValue(new Map([[clusterId, {}]]));
        mocks.getSetting.mockReturnValue('keepOpenDisabled');

        await teardownConnection(clusterId, 'userDisconnected', refreshTree);

        expect(showWarning).not.toHaveBeenCalled();
        expect(mocks.latch).toHaveBeenCalledExactlyOnceWith(clusterId, 'userDisconnected');
        for (const surface of surfaces) {
            expect(mocks.latch).toHaveBeenCalledBefore(vi.mocked(surface.disable));
            expect(surface.disable).toHaveBeenCalledExactlyOnceWith('sessionEnded');
            expect(surface.dispose).not.toHaveBeenCalled();
        }
        expect(unrelated.disable).not.toHaveBeenCalled();
        expect(disconnect).toHaveBeenCalledOnce();
        expect(otherShell).not.toHaveBeenCalled();
        expect(mocks.stopPlaygroundEvaluator).toHaveBeenCalledExactlyOnceWith(clusterId);
        expect(mocks.deleteClient).toHaveBeenCalledExactlyOnceWith(clusterId, { alreadyInvalidated: true });
        expect(mocks.deleteCredentials).not.toHaveBeenCalled();
        expect(mocks.clearLastVerifiedIdentity).not.toHaveBeenCalled();
        expect(mocks.clearEntraTokenFailure).toHaveBeenCalledExactlyOnceWith(clusterId);
        expect(mocks.clearRemovedPlaygroundConnections).not.toHaveBeenCalled();
        expect(refreshTree).toHaveBeenCalledOnce();
        expect(mocks.event).toHaveBeenCalledExactlyOnceWith('connection.disconnect', {
            properties: { source: 'command', surfacesChoice: 'keepOpenDisabled', blockedByTask: 'false' },
            measurements: { surfaceCount: 3, shellCount: 1, playgroundCount: 1 },
            maskEntireErrorMessage: true,
        });
    });

    it('closes surfaces and drops credentials only when requested, without latching a fenced target again', async () => {
        const draft = register('documentView', true);
        mocks.getLatchReason.mockReturnValue('connectionRemoved');
        await expect(
            commitTeardown(clusterId, {
                reason: 'connectionRemoved',
                choice: 'close',
                discardConfirmed: new Set([draft]),
                alreadyLatched: true,
                dropCredentials: true,
                refreshTree,
            }),
        ).resolves.toBe('committed');
        expect(showWarning).not.toHaveBeenCalled();
        expect(draft.dispose).toHaveBeenCalledOnce();
        expect(mocks.latch).not.toHaveBeenCalled();
        expect(mocks.deleteCredentials).toHaveBeenCalledExactlyOnceWith(clusterId);
        expect(mocks.clearLastVerifiedIdentity).toHaveBeenCalledExactlyOnceWith(clusterId);
    });

    it('does not partially latch a batch when a descendant is blocked', () => {
        mocks.getConflictingTasks.mockImplementation(({ clusterId: id }: { clusterId: string }) =>
            id === otherId ? [{ taskName: 'Import', taskType: 'import' }] : [],
        );
        expect(latchForTeardown([clusterId, otherId], 'connectionRemoved')).toBe(false);
        expect(mocks.latch).not.toHaveBeenCalled();
    });

    it.each([false, true])(
        'retires and detaches the lifetime before any surface, worker or asynchronous close (already latched: %s)',
        async (alreadyLatched): Promise<void> => {
            const target = `ordered-teardown-${alreadyLatched}`;
            const binding = { clusterId: target, fingerprint: 'same-account', generation: 1 };
            const signal = getBindingLifetimeSignal(binding);
            const draft = register('documentView', true, target);
            if (alreadyLatched) {
                mocks.getLatchReason.mockReturnValue('connectionRemoved');
            }
            mocks.retireBoundViews.mockImplementation((id: string): number => {
                expect(alreadyLatched || mocks.latch.mock.calls.length === 1).toBe(true);
                retireConnectionBindings(id, 1);
                return 1;
            });
            const onRetired = vi.fn((generation: number): void => {
                expect(generation).toBe(1);
                expect(signal.aborted).toBe(true);
                expect(getConnectionSurfaces(target)).toEqual([]);
                expect(draft.disable).not.toHaveBeenCalled();
            });
            vi.mocked(draft.disable).mockImplementation((): void => {
                expect(signal.aborted).toBe(true);
                expect(getConnectionSurfaces(target)).toEqual([]);
            });
            const disconnect = vi.fn((): void => {
                expect(signal.aborted).toBe(true);
                expect(draft.disable).toHaveBeenCalledOnce();
            });
            mocks.getRegisteredShellTerminals.mockReturnValue([{ info: { clusterId: target }, disconnect }]);
            let finishClose!: () => void;
            mocks.deleteClient.mockImplementation((): Promise<void> => {
                expect(signal.aborted).toBe(true);
                return new Promise((resolve) => {
                    finishClose = resolve;
                });
            });
            const teardown = commitTeardown(target, {
                reason: 'connectionRemoved',
                choice: 'keepOpenDisabled',
                alreadyLatched,
                onRetired,
                refreshTree,
            });
            expect(signal.aborted).toBe(true);
            expect(onRetired).toHaveBeenCalledExactlyOnceWith(1);
            expect(disconnect).toHaveBeenCalledOnce();
            expect(refreshTree).not.toHaveBeenCalled();
            finishClose();
            await expect(teardown).resolves.toBe('committed');
            expect(mocks.retireBoundViews).toHaveBeenCalledExactlyOnceWith(target);
            expect(draft.isDirty?.()).toBe(true);
        },
    );

    it.each(['userDisconnected', 'connectionRemoved'] as const)(
        'keeps an old dirty snapshot out of the next session %s Close all, dirty confirmation and counts',
        async (reason): Promise<void> => {
            const draft = register('documentView', true);
            const collection = register('collectionView');
            mocks.getSetting.mockReturnValue('keepOpenDisabled');
            await teardownConnection(clusterId, 'userDisconnected', refreshTree);
            const fresh = register('collectionView');
            mocks.getSetting.mockReturnValue('closeAll');
            await teardownConnection(clusterId, reason, refreshTree);

            expect(draft.disable).toHaveBeenCalledExactlyOnceWith('sessionEnded');
            expect(draft.isDirty?.()).toBe(true);
            expect(draft.dispose).not.toHaveBeenCalled();
            expect(collection.dispose).not.toHaveBeenCalled();
            expect(fresh.dispose).toHaveBeenCalledOnce();
            expect(showWarning).not.toHaveBeenCalled();
            expect(mocks.event).toHaveBeenLastCalledWith(
                'connection.disconnect',
                expect.objectContaining({ measurements: expect.objectContaining({ surfaceCount: 1 }) }),
            );
        },
    );

    it.each(['surface', 'startup', 'evaluator', 'shell', 'heldClient'] as const)(
        'requires Disconnect before editing with surviving %s',
        async (survivor): Promise<void> => {
            let epoch = 7;
            let latch: ConnectionUnavailableReason | undefined = 'credentialsRejected';
            mocks.exists.mockReturnValue(survivor === 'heldClient');
            mocks.getEpoch.mockImplementation((): number => epoch);
            mocks.getLatchReason.mockImplementation(() => latch);
            mocks.latch.mockImplementation((_id: string, reason: ConnectionUnavailableReason): void => {
                latch = reason;
                epoch++;
            });
            const draft = survivor === 'surface' ? register('documentView', true) : undefined;
            const disconnect = vi.fn();
            mocks.hasPendingStartup.mockReturnValue(survivor === 'startup');
            if (survivor === 'evaluator') {
                mocks.getPlaygroundEvaluators.mockReturnValue(new Map([[clusterId, {}]]));
            }
            if (survivor === 'shell') {
                mocks.getRegisteredShellTerminals.mockReturnValue([{ info: { clusterId }, disconnect }]);
            }
            showWarning
                .mockImplementationOnce(async (_message, _options, ...items) => items[0])
                .mockImplementationOnce(async (_message, _options, ...items) => items[1]);

            await expect(ensureDisconnectedForEdit(clusterId, refreshTree)).resolves.toBe(8);

            expect(showWarning).toHaveBeenNthCalledWith(
                1,
                'Disconnect?',
                {
                    modal: true,
                    detail: 'You can only update credentials or the connection string while disconnected.',
                },
                'Disconnect and update',
            );
            expect(mocks.latch).toHaveBeenCalledExactlyOnceWith(clusterId, 'userDisconnected');
            expect(mocks.retireBoundViews).toHaveBeenCalledExactlyOnceWith(clusterId);
            expect(mocks.deleteClient).toHaveBeenCalledExactlyOnceWith(clusterId, { alreadyInvalidated: true });
            expect(mocks.stopPlaygroundEvaluator).toHaveBeenCalledExactlyOnceWith(clusterId);
            if (draft) {
                expect(draft.disable).toHaveBeenCalledExactlyOnceWith('sessionEnded');
                expect(draft.dispose).not.toHaveBeenCalled();
            }
            if (survivor === 'shell') {
                expect(disconnect).toHaveBeenCalledOnce();
            }
        },
    );

    it.each(['cancel offer', 'cancel tabs', 'active transfer', 'dirty close refusal', 'close failure'] as const)(
        'blocks editing after %s',
        async (outcome): Promise<void> => {
            let latch: ConnectionUnavailableReason | undefined;
            mocks.getLatchReason.mockImplementation(() => latch);
            mocks.latch.mockImplementation((_id: string, reason: ConnectionUnavailableReason): void => {
                latch = reason;
            });
            const draft = register('documentView', true);
            const task = { taskName: 'Copy orders', taskType: 'copy', cancel: vi.fn() };
            if (outcome === 'active transfer') {
                mocks.getConflictingTasks.mockReturnValue([task]);
            } else if (outcome !== 'cancel offer') {
                showWarning.mockImplementationOnce(async (_message, _options, ...items) => items[0]);
                if (outcome === 'dirty close refusal') {
                    showWarning.mockImplementationOnce(async (_message, _options, ...items) => items[0]);
                } else if (outcome === 'close failure') {
                    showWarning.mockImplementationOnce(async (_message, _options, ...items) => items[1]);
                    mocks.deleteClient.mockRejectedValueOnce(new Error('private driver connection details'));
                }
            }

            const pending = ensureDisconnectedForEdit(clusterId, refreshTree);
            if (outcome === 'close failure') {
                await expect(pending).rejects.toThrow('Could not finish closing the connection.');
                expect(latch).toBe('userDisconnected');
                expect(draft.disable).toHaveBeenCalledExactlyOnceWith('sessionEnded');
                expect(draft.dispose).not.toHaveBeenCalled();
                expect(mocks.deleteClient).toHaveBeenCalledExactlyOnceWith(clusterId, { alreadyInvalidated: true });
            } else {
                await expect(pending).rejects.toBeInstanceOf(UserCancelledError);
                expect(mocks.latch).not.toHaveBeenCalled();
                expect(mocks.retireBoundViews).not.toHaveBeenCalled();
                expect(draft.disable).not.toHaveBeenCalled();
                expect(draft.dispose).not.toHaveBeenCalled();
                expect(mocks.deleteClient).not.toHaveBeenCalled();
                expect(mocks.stopPlaygroundEvaluator).not.toHaveBeenCalled();
                expect(refreshTree).not.toHaveBeenCalled();
            }
            const warningCount = {
                'cancel offer': 1,
                'cancel tabs': 2,
                'active transfer': 0,
                'dirty close refusal': 3,
                'close failure': 2,
            }[outcome];
            expect(showWarning).toHaveBeenCalledTimes(warningCount);
            expect(task.cancel).not.toHaveBeenCalled();
        },
    );

    it.each(['userDisconnected', 'connectionRemoved', 'credentialsUpdating', undefined] as const)(
        'skips only terminal %s or a fully idle target',
        async (reason): Promise<void> => {
            mocks.exists.mockReturnValue(false);
            mocks.getLatchReason.mockReturnValue(reason);
            if (reason) {
                register('collectionView');
                mocks.hasPendingStartup.mockReturnValue(true);
            }
            await expect(
                commitTeardown(clusterId, { reason: 'userDisconnected', choice: 'close', refreshTree }),
            ).resolves.toBe('superseded');
            expect(mocks.latch).not.toHaveBeenCalled();
            expect(mocks.retireBoundViews).not.toHaveBeenCalled();
            expect(mocks.deleteClient).not.toHaveBeenCalled();
        },
    );

    it.each(['epoch', 'latch', 'laterGeneration'] as const)(
        'does not correct a failed Remove superseded by %s during storage deletion',
        async (superseding): Promise<void> => {
            const target = `superseded-removal-${superseding}`;
            const old = { clusterId: target, fingerprint: 'same-account', generation: 1 };
            const later = { ...old, generation: 2 };
            let epoch = 0;
            let latch: ConnectionUnavailableReason | undefined;
            mocks.getEpoch.mockImplementation(() => epoch);
            mocks.getLatchReason.mockImplementation(() => latch);
            mocks.latch.mockImplementation((_id: string, reason: ConnectionUnavailableReason): void => {
                latch = reason;
                epoch++;
            });
            mocks.retireBoundViews.mockImplementation((id: string): number => {
                retireConnectionBindings(id, old.generation);
                return old.generation;
            });
            mocks.getSetting.mockReturnValue('keepOpenDisabled');
            const draft = register('documentView', true, target);
            const oldSignal = getBindingLifetimeSignal(old);
            let fresh: ConnectionSurface | undefined;
            const failedDelete = new Error('Storage write failed');

            await expect(
                withConnectionRemoval([target], async (remove) => {
                    await remove(target, async () => {
                        fresh = register('collectionView', false, target);
                        if (superseding === 'epoch') {
                            epoch++;
                        } else if (superseding === 'latch') {
                            latch = 'credentialsUpdating';
                        } else {
                            retireConnectionBindings(target, later.generation);
                        }
                        throw failedDelete;
                    });
                }),
            ).rejects.toBe(failedDelete);

            expect(mocks.latch).toHaveBeenCalledExactlyOnceWith(target, 'connectionRemoved');
            expect(latch).toBe(superseding === 'latch' ? 'credentialsUpdating' : 'connectionRemoved');
            expect(getRetiredBindingReason(old)).toBe('sessionEnded');
            expect(getRetiredBindingReason(later)).toBe(superseding === 'laterGeneration' ? 'sessionEnded' : undefined);
            expect(oldSignal.aborted).toBe(true);
            expect(draft.disable).toHaveBeenCalledExactlyOnceWith('sessionEnded');
            expect(fresh?.disable).not.toHaveBeenCalled();
            expect(getConnectionSurfaces(target)).toEqual([fresh]);
        },
    );

    it.each(['disconnect', 'failedRemove', 'credentialsChanged'] as const)(
        'restores the still-stored connection after repeated same-generation failed Removes following %s',
        async (preceding): Promise<void> => {
            const target = `repeated-removal-${preceding}`;
            const binding = { clusterId: target, fingerprint: 'same-account', generation: 1 };
            const signal = getBindingLifetimeSignal(binding);
            const draft = register('documentView', true, target);
            let epoch = 0;
            let latch: ConnectionUnavailableReason | undefined;
            mocks.getEpoch.mockImplementation((): number => epoch);
            mocks.getLatchReason.mockImplementation((): ConnectionUnavailableReason | undefined => latch);
            mocks.latch.mockImplementation((_id: string, reason: ConnectionUnavailableReason): void => {
                latch = reason;
                epoch++;
            });
            mocks.retireBoundViews.mockImplementation((id: string): number => {
                retireConnectionBindings(id, binding.generation);
                return binding.generation;
            });
            mocks.getSetting.mockReturnValue('keepOpenDisabled');
            if (preceding !== 'failedRemove') {
                await expect(
                    commitTeardown(target, {
                        reason: preceding === 'disconnect' ? 'userDisconnected' : 'credentialsChanged',
                        choice: 'keepOpenDisabled',
                        refreshTree,
                    }),
                ).resolves.toBe('committed');
            }
            let nextSignal: AbortSignal | undefined;
            for (let attempt = 0; attempt < 2; attempt++) {
                const captured = register('documentView', true, target);
                const fresh: ConnectionSurface = {
                    clusterId: target,
                    kind: 'collectionView',
                    disable: vi.fn(),
                    dispose: vi.fn(),
                };
                let freshRegistration: vscode.Disposable | undefined;
                const failedDelete = new Error('Storage write failed');
                const deleteStored = vi.fn(async (): Promise<void> => {
                    freshRegistration = registerConnectionSurface(fresh);
                    throw failedDelete;
                });
                try {
                    await expect(
                        withConnectionRemoval([target], async (remove) => {
                            await remove(target, deleteStored);
                        }),
                    ).rejects.toBe(failedDelete);

                    expect(deleteStored).toHaveBeenCalledOnce();
                    expect(latch).toBe('userDisconnected');
                    expect(getRetiredBindingReason(binding)).toBe('sessionEnded');
                    expect(signal.aborted).toBe(true);
                    expect(getBindingLifetimeSignal(binding).aborted).toBe(true);
                    const currentNextSignal = getBindingLifetimeSignal({ ...binding, generation: 2 });
                    expect(currentNextSignal.aborted).toBe(false);
                    if (nextSignal) {
                        expect(currentNextSignal).toBe(nextSignal);
                    }
                    nextSignal = currentNextSignal;
                    expect(captured.disable).toHaveBeenCalledExactlyOnceWith('sessionEnded');
                    expect(captured.isDirty?.()).toBe(true);
                    expect(captured.dispose).not.toHaveBeenCalled();
                    expect(fresh.disable).not.toHaveBeenCalled();
                    expect(getConnectionSurfaces(target)).toEqual([fresh]);
                } finally {
                    freshRegistration?.dispose();
                }
            }
            expect(draft.isDirty?.()).toBe(true);
            expect(draft.dispose).not.toHaveBeenCalled();
            expect(draft.disable).toHaveBeenCalledExactlyOnceWith('sessionEnded');
        },
    );

    it('leaves a successful Remove retirement unchanged and reports storage success only after deletion', async (): Promise<void> => {
        const target = 'successful-removal';
        const binding = { clusterId: target, fingerprint: 'same-account', generation: 1 };
        const signal = getBindingLifetimeSignal(binding);
        const draft = register('documentView', true, target);
        mocks.getSetting.mockReturnValue('keepOpenDisabled');
        mocks.getEpoch.mockReturnValue(1);
        mocks.latch.mockImplementation((_id: string, reason: ConnectionUnavailableReason): void => {
            mocks.getLatchReason.mockReturnValue(reason);
        });
        mocks.retireBoundViews.mockImplementation((id: string): number => {
            retireConnectionBindings(id, binding.generation);
            return binding.generation;
        });
        const deleteStored = vi.fn(async (): Promise<void> => {
            expect(getRetiredBindingReason(binding)).toBe('sessionEnded');
            expect(signal.aborted).toBe(true);
            expect(mocks.clearRemovedPlaygroundConnections).not.toHaveBeenCalled();
        });
        await withConnectionRemoval([target], async (remove) => {
            await remove(target, deleteStored);
        });

        expect(deleteStored).toHaveBeenCalledOnce();
        expect(getRetiredBindingReason(binding)).toBe('sessionEnded');
        expect(draft.disable).toHaveBeenCalledExactlyOnceWith('sessionEnded');
        expect(mocks.latch).toHaveBeenCalledExactlyOnceWith(target, 'connectionRemoved');
        expect(mocks.clearRemovedPlaygroundConnections).toHaveBeenCalledExactlyOnceWith(target);
    });

    it('clears Playground selections once per successfully deleted connection', async (): Promise<void> => {
        const targets = ['successful-removal-1', 'successful-removal-2'];
        const latches = new Map<string, ConnectionUnavailableReason>();
        mocks.getEpoch.mockReturnValue(1);
        mocks.getLatchReason.mockImplementation((id: string) => latches.get(id));
        mocks.latch.mockImplementation((id: string, reason: ConnectionUnavailableReason): void => {
            latches.set(id, reason);
        });
        mocks.getSetting.mockReturnValue('closeAll');
        const deleteStored = targets.map((_, index) =>
            vi.fn(async (): Promise<void> => {
                expect(mocks.clearRemovedPlaygroundConnections).toHaveBeenCalledTimes(index);
            }),
        );

        await withConnectionRemoval(targets, async (remove) => {
            for (const [index, target] of targets.entries()) {
                await remove(target, deleteStored[index]);
            }
        });

        expect(mocks.clearRemovedPlaygroundConnections.mock.calls).toEqual(targets.map((target) => [target]));
        for (const storedDelete of deleteStored) {
            expect(storedDelete).toHaveBeenCalledOnce();
        }
    });

    it('returns the post-Disconnect epoch only after ordinary teardown finishes', async (): Promise<void> => {
        let epoch = 7;
        let latch: ConnectionUnavailableReason | undefined;
        mocks.getEpoch.mockImplementation((): number => epoch);
        mocks.getLatchReason.mockImplementation(() => latch);
        mocks.latch.mockImplementation((_id: string, reason: ConnectionUnavailableReason): void => {
            latch = reason;
            epoch++;
        });
        const draft = register('documentView', true);
        showWarning
            .mockImplementationOnce(async (_message, _options, ...items) => items[0])
            .mockImplementationOnce(async (_message, _options, ...items) => items[1]);
        let finishClose!: () => void;
        const closingStarted = new Promise<void>((resolve) => {
            mocks.deleteClient.mockImplementationOnce((): Promise<void> => {
                resolve();
                return new Promise((finish) => {
                    finishClose = finish;
                });
            });
        });
        const edited = vi.fn();
        const disconnecting = ensureDisconnectedForEdit(clusterId, refreshTree);
        void disconnecting.then(edited);
        await closingStarted;
        expect(edited).not.toHaveBeenCalled();
        expect(draft.disable).toHaveBeenCalledExactlyOnceWith('sessionEnded');
        finishClose();
        await expect(disconnecting).resolves.toBe(8);
        expect(showWarning).toHaveBeenNthCalledWith(
            1,
            'Disconnect?',
            {
                modal: true,
                detail: 'You can only update credentials or the connection string while disconnected.',
            },
            'Disconnect and update',
        );
        expect(refreshTree).toHaveBeenCalledOnce();
        expect(mocks.deleteCredentials).not.toHaveBeenCalled();
        expect(mocks.clearLastVerifiedIdentity).not.toHaveBeenCalled();
    });

    it.each(['userDisconnected', 'credentialsRejected', undefined] as const)(
        'captures the edit epoch without another teardown for %s',
        async (reason): Promise<void> => {
            mocks.exists.mockReturnValue(reason === 'userDisconnected');
            mocks.getLatchReason.mockReturnValue(reason);
            mocks.getEpoch.mockReturnValue(7);

            await expect(ensureDisconnectedForEdit(clusterId, refreshTree)).resolves.toBe(7);

            expect(showWarning).not.toHaveBeenCalled();
            expect(mocks.latch).not.toHaveBeenCalled();
            expect(mocks.deleteClient).not.toHaveBeenCalled();
        },
    );

    it.each(['connectionRemoved', 'credentialsUpdating'] as const)(
        'does not edit a %s target even without a client',
        async (reason): Promise<void> => {
            mocks.exists.mockReturnValue(false);
            mocks.getLatchReason.mockReturnValue(reason);

            await expect(ensureDisconnectedForEdit(clusterId, refreshTree)).rejects.toThrow(
                'A connection is already being updated or removed. Try again when it finishes.',
            );

            expect(showWarning).not.toHaveBeenCalled();
            expect(mocks.latch).not.toHaveBeenCalled();
            expect(mocks.deleteClient).not.toHaveBeenCalled();
        },
    );

    describe('a connection shared with agents and terminals', () => {
        let stop: MockInstance<typeof CliSharingService.stop>;
        let latch: string | undefined;
        let epoch: number;

        beforeEach(() => {
            let shared = true;
            vi.spyOn(CliSharingService, 'isSharing').mockImplementation((id) => shared && id === clusterId);
            stop = vi.spyOn(CliSharingService, 'stop').mockImplementation(async () => {
                shared = false;
                return true;
            });
            mocks.exists.mockReturnValue(false);
            latch = undefined;
            epoch = 7;
            mocks.getLatchReason.mockImplementation(() => latch);
            mocks.getEpoch.mockImplementation(() => epoch);
            mocks.latch.mockImplementation((_id: string, reason: string) => {
                latch = reason;
                epoch += 1;
            });
        });

        it.each([undefined, 'userDisconnected'])(
            'asks before an edit of an unexpanded connection and ends the share (latch: %s)',
            async (before) => {
                latch = before;
                expect(canSaveEdit(clusterId, 7)).toBe(false);
                showWarning.mockImplementationOnce(async (_title, _options, ...items) => items[0]);

                await expect(ensureDisconnectedForEdit(clusterId, refreshTree)).resolves.toBe(8);

                expect(showWarning.mock.calls[0][1].detail).toContain('This also ends sharing');
                expect(stop).toHaveBeenCalledExactlyOnceWith(clusterId, 'disconnected');
                expect(canSaveEdit(clusterId, 8)).toBe(true);
            },
        );

        it('ends the share on disconnect and on removal', async () => {
            await teardownConnection(clusterId, 'userDisconnected', refreshTree);
            expect(stop).toHaveBeenLastCalledWith(clusterId, 'disconnected');

            await withConnectionRemoval([clusterId], async (remove) => {
                await remove(clusterId, async () => undefined);
            });
            expect(stop).toHaveBeenLastCalledWith(clusterId, 'removed');
        });
    });
});

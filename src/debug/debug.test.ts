/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { type IActionContext, registerCommand } from '@microsoft/vscode-azext-utils';
import * as vscode from 'vscode';
import * as packageJson from '../../package.json';
import { clearSchemaCache } from '../commands/schemaStore/clearSchemaCache';
import { showSchemaStoreStats } from '../commands/schemaStore/showSchemaStoreStats';
import {
    getSurveyService,
    recordSurveyActivityWithInvitation,
    type SurveyService,
} from '../services/survey/SurveyService';
import { DEBUG_SURVEY_ALWAYS_INVITE_ENV, readDebugOverrides } from './debugOverrides';
import {
    CLEAR_SCHEMA_CACHE_COMMAND,
    DEVELOPMENT_MODE_CONTEXT,
    registerDebugCommands,
    RESET_SURVEY_STATE_COMMAND,
    SHOW_SCHEMA_STORE_STATS_COMMAND,
    SHOW_SURVEY_INVITATION_COMMAND,
    SIMULATE_SURVEY_MILESTONE_COMMAND,
} from './registerDebugCommands';

vi.mock('vscode', (): object => ({
    ExtensionMode: { Production: 1, Development: 2, Test: 3 },
    commands: {
        executeCommand: vi.fn().mockResolvedValue(undefined),
        registerCommand: vi.fn((): object => ({ dispose: vi.fn() })),
    },
    window: { showInformationMessage: vi.fn(), showWarningMessage: vi.fn() },
}));
vi.mock('@microsoft/vscode-azext-utils', (): object => ({ registerCommand: vi.fn() }));
vi.mock('../commands/schemaStore/clearSchemaCache', (): object => ({ clearSchemaCache: vi.fn() }));
vi.mock('../commands/schemaStore/showSchemaStoreStats', (): object => ({ showSchemaStoreStats: vi.fn() }));
vi.mock('../services/survey/SurveyService', (): object => ({
    getSurveyService: vi.fn(),
    recordSurveyActivityWithInvitation: vi.fn(),
}));

beforeEach((): void => {
    vi.clearAllMocks();
    vi.stubEnv(DEBUG_SURVEY_ALWAYS_INVITE_ENV, 'true');
});

afterEach((): void => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

it.each([vscode.ExtensionMode.Production, vscode.ExtensionMode.Test])(
    'ignores overrides and registers no debug commands in mode %s',
    async (extensionMode): Promise<void> => {
        expect(readDebugOverrides(extensionMode)).toEqual({ surveyAlwaysInvite: false });
        const context = { extensionMode, subscriptions: [] } as unknown as vscode.ExtensionContext;
        await registerDebugCommands(context);
        expect(vscode.commands.executeCommand).not.toHaveBeenCalled();
        expect(vscode.commands.registerCommand).not.toHaveBeenCalled();
        expect(registerCommand).not.toHaveBeenCalled();
        expect(context.subscriptions).toHaveLength(0);
    },
);

it('reads development overrides and enables always-invite only for the exact value true', (): void => {
    expect(readDebugOverrides(vscode.ExtensionMode.Development)).toEqual({
        surveyAlwaysInvite: true,
    });
    for (const value of ['false', 'TRUE', '1', '']) {
        process.env[DEBUG_SURVEY_ALWAYS_INVITE_ENV] = value;
        expect(readDebugOverrides(vscode.ExtensionMode.Development).surveyAlwaysInvite).toBe(false);
    }
    delete process.env[DEBUG_SURVEY_ALWAYS_INVITE_ENV];
    expect(readDebugOverrides(vscode.ExtensionMode.Development)).toEqual({
        surveyAlwaysInvite: false,
    });
});

it('registers development commands that use the real milestone entry point and service reset', async (): Promise<void> => {
    const resetState = vi.fn<(...args: []) => Promise<void>>().mockResolvedValue(undefined);
    const whenIdle = vi.fn<(...args: []) => Promise<void>>().mockResolvedValue(undefined);
    const showInvitationForDebug = vi.fn<(...args: [string]) => Promise<void>>().mockResolvedValue(undefined);
    const getDebugStatus = vi.fn().mockReturnValue({
        alwaysInvite: false,
        enabled: false,
        feedbackPermitted: true,
        optedOut: false,
        presenterRegistered: true,
        invitationActive: false,
    });
    vi.mocked(getSurveyService).mockReturnValue({
        resetState,
        whenIdle,
        getDebugStatus,
        showInvitationForDebug,
    } as unknown as SurveyService);
    const context = {
        extensionMode: vscode.ExtensionMode.Development,
        subscriptions: [],
    } as unknown as vscode.ExtensionContext;
    await registerDebugCommands(context);
    expect(vscode.commands.executeCommand).toHaveBeenCalledWith('setContext', DEVELOPMENT_MODE_CONTEXT, true);
    expect(context.subscriptions).toHaveLength(3);
    const registrations = vi.mocked(vscode.commands.registerCommand).mock.calls;
    expect(registrations.map(([command]): string => command)).toEqual([
        SHOW_SURVEY_INVITATION_COMMAND,
        SIMULATE_SURVEY_MILESTONE_COMMAND,
        RESET_SURVEY_STATE_COMMAND,
    ]);
    await registrations[0][1]();
    expect(showInvitationForDebug).toHaveBeenCalledWith('connection');
    expect(vscode.window.showWarningMessage).toHaveBeenCalledWith(
        expect.stringMatching(/^Survey invitation NOT shown\. alwaysInvite=false, enabled=false/),
    );
    await registrations[1][1]();
    expect(recordSurveyActivityWithInvitation).toHaveBeenCalledWith('connection');
    expect(whenIdle).toHaveBeenCalled();
    await registrations[2][1]();
    expect(resetState).toHaveBeenCalledTimes(1);
});

it('registers the schema commands with their existing handlers in development mode', async (): Promise<void> => {
    const context = {
        extensionMode: vscode.ExtensionMode.Development,
        subscriptions: [],
    } as unknown as vscode.ExtensionContext;
    await registerDebugCommands(context);

    const registrations = new Map(
        vi.mocked(registerCommand).mock.calls.map(([command, handler]) => [command, handler]),
    );
    const actionContext = {} as IActionContext;
    await registrations.get(CLEAR_SCHEMA_CACHE_COMMAND)?.(actionContext);
    await registrations.get(SHOW_SCHEMA_STORE_STATS_COMMAND)?.(actionContext);
    expect(clearSchemaCache).toHaveBeenCalledWith(actionContext);
    expect(showSchemaStoreStats).toHaveBeenCalledWith(actionContext);
});

it('labels development-only palette entries as Developer commands', (): void => {
    for (const command of [
        SHOW_SURVEY_INVITATION_COMMAND,
        SIMULATE_SURVEY_MILESTONE_COMMAND,
        RESET_SURVEY_STATE_COMMAND,
        CLEAR_SCHEMA_CACHE_COMMAND,
        SHOW_SCHEMA_STORE_STATS_COMMAND,
    ]) {
        const contribution = packageJson.contributes.commands.find((entry): boolean => entry.command === command);
        expect(contribution?.title).toMatch(/^_DocumentDB: Developer: /);
        expect(contribution).not.toHaveProperty('category');
        expect(packageJson.contributes.menus.commandPalette).toContainEqual({
            command,
            when: DEVELOPMENT_MODE_CONTEXT,
        });
    }
});

it.each(['showConnectionStats', 'showWorkerStats'])(
    'keeps %s discoverable as a Developer command outside development mode',
    (commandName): void => {
        const command = `vscode-documentdb.command.${commandName}`;
        const contribution = packageJson.contributes.commands.find((entry): boolean => entry.command === command);
        expect(contribution).toMatchObject({ category: 'DocumentDB Developer' });
        expect(contribution).not.toHaveProperty('enablement');
        expect(packageJson.contributes.menus.commandPalette).not.toContainEqual(expect.objectContaining({ command }));
    },
);

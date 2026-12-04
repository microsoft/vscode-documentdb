/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { settingsKeys } from '../../../settingsKeys';
import { openAppWebview } from '../../_integration/openAppWebview';
import { openLocalQuickStartWebview } from './localQuickStartController';

const settings = vi.hoisted(() => new Map<string, unknown>());

vi.mock('vscode', () => ({
    ViewColumn: { Active: 1 },
    Uri: { joinPath: vi.fn() },
    l10n: { t: (message: string): string => message },
}));
vi.mock('../../../extensionVariables', () => ({
    ext: { context: { extensionUri: {} } },
}));
vi.mock('../../../services/SettingsService', () => ({
    SettingsService: { getSetting: vi.fn((key: string) => settings.get(key)) },
}));
vi.mock('../../../utils/feedbackPermission', () => ({ isFeedbackPermitted: vi.fn(() => false) }));
vi.mock('../../_integration/openAppWebview', () => ({
    openAppWebview: vi.fn(() => ({
        onDisposed: vi.fn(),
        panel: { dispose: vi.fn() },
    })),
}));
vi.mock('./wizardTelemetry', () => ({
    createWizardSession: vi.fn(() => ({ id: 'session' })),
    reportWizardClosed: vi.fn(),
}));

describe('openLocalQuickStartWebview', (): void => {
    beforeEach((): void => {
        settings.clear();
        vi.clearAllMocks();
    });

    it.each([
        [undefined, false],
        [true, true],
    ])('reads hover opt-out %s when the panel opens', (setting, expected): void => {
        if (setting !== undefined) {
            settings.set(settingsKeys.disableHighlightOnHover, setting);
        }

        openLocalQuickStartWebview({ id: 'quick-start' });

        expect(openAppWebview).toHaveBeenCalledWith(
            expect.objectContaining({
                config: expect.objectContaining({ disableHighlightOnHover: expected }),
            }),
        );
    });
});

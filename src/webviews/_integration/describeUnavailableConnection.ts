/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as l10n from '@vscode/l10n';
import { type ConnectionUnavailableReason } from '../../documentdb/ConnectionUnavailableError';
import { type ConnectionUnavailableResponse } from './connectionUnavailable';

export function describeUnavailableConnection(reason: ConnectionUnavailableReason): ConnectionUnavailableResponse {
    switch (reason) {
        case 'signInRequired':
            return {
                unavailable: {
                    reason,
                    title: l10n.t('Sign-in required'),
                    detail: l10n.t('Sign in from the connection tree.'),
                },
            };
        case 'credentialsRejected':
            return {
                unavailable: {
                    reason,
                    title: l10n.t('Authentication failed'),
                    detail: l10n.t('Repair the connection in the tree.'),
                },
            };
        case 'credentialsMissing':
            return {
                unavailable: {
                    reason,
                    title: l10n.t('Disconnected'),
                    detail: l10n.t('Connect from the connection tree.'),
                },
            };
        case 'credentialsUpdating':
            return {
                unavailable: {
                    reason,
                    title: l10n.t('Connection update in progress'),
                    detail: l10n.t('Wait for the update to finish.'),
                },
            };
        case 'sessionEnded':
            return {
                unavailable: {
                    reason,
                    title: l10n.t('Session ended'),
                    detail: l10n.t('Copy what you need and open a new tab.'),
                },
            };
        case 'userDisconnected':
        case 'identityChanged':
        case 'credentialsChanged':
        case 'connectionRemoved':
            return {
                unavailable: {
                    reason,
                    title: l10n.t('Disconnected'),
                    detail: l10n.t(
                        'This tab is disconnected and read-only. You can copy its contents. Open a new tab to run commands.',
                    ),
                },
            };
        case 'unreachable':
            return {
                unavailable: {
                    reason,
                    title: l10n.t('Connection lost'),
                    detail: l10n.t('Check the network or server.'),
                },
            };
    }
}

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { expect, it } from 'vitest';
import {
    isConnectionUnavailableMessage,
    isConnectionUnavailableResponse,
    isTerminalUnavailable,
} from './connectionUnavailable';
import { describeUnavailableConnection } from './describeUnavailableConnection';

it.each(['signInRequired', 'credentialsRejected', 'credentialsMissing', 'credentialsUpdating', 'unreachable'] as const)(
    'directs repair without a Retry workflow for %s',
    (reason): void => {
        const { unavailable } = describeUnavailableConnection(reason);
        expect(unavailable).toMatchObject({ reason });
        expect(unavailable.detail).not.toContain('then click Retry');
    },
);

it('describes a retired binding as terminal through both response and notification parsing', (): void => {
    const response = describeUnavailableConnection('sessionEnded');
    expect(response.unavailable).toEqual({
        reason: 'sessionEnded',
        title: 'Session ended',
        detail: 'Copy what you need and open a new tab.',
    });
    expect(isConnectionUnavailableResponse(response)).toBe(true);
    expect(
        isConnectionUnavailableMessage({
            type: 'documentView.connectionUnavailable',
            ...response,
        }),
    ).toBe(true);
    expect(isTerminalUnavailable(response.unavailable)).toBe(true);
});

it.each(['userDisconnected', 'identityChanged', 'credentialsChanged', 'connectionRemoved'] as const)(
    'permanently describes ended sessions for %s',
    (reason): void => {
        expect(describeUnavailableConnection(reason).unavailable).toEqual({
            reason,
            title: 'Disconnected',
            detail: 'This tab is disconnected and read-only. You can copy its contents. Open a new tab to run commands.',
        });
    },
);

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type ConnectionUnavailableReason } from '../../documentdb/ConnectionUnavailableError';

export const connectionUnavailableReasons = [
    'signInRequired',
    'credentialsRejected',
    'credentialsMissing',
    'credentialsUpdating',
    'credentialsChanged',
    'identityChanged',
    'userDisconnected',
    'connectionRemoved',
    'unreachable',
    'sessionEnded',
] as const satisfies readonly ConnectionUnavailableReason[];

export const terminalUnavailableReasons = [
    'userDisconnected',
    'connectionRemoved',
    'credentialsChanged',
    'identityChanged',
    'sessionEnded',
] as const satisfies readonly ConnectionUnavailableReason[];

export interface ConnectionUnavailableDetails {
    readonly reason: ConnectionUnavailableReason;
    readonly title: string;
    readonly detail: string;
}

export interface ConnectionUnavailableResponse {
    readonly unavailable: ConnectionUnavailableDetails;
}

export interface ConnectionUnavailableMessage {
    readonly type:
        | 'documentView.connectionUnavailable'
        | 'clusterDashboard.connectionUnavailable'
        | 'collectionView.connectionUnavailable';
    readonly unavailable: ConnectionUnavailableDetails;
}

function isConnectionUnavailableDetails(value: unknown): value is ConnectionUnavailableDetails {
    if (typeof value !== 'object' || value === null) {
        return false;
    }

    const candidate = value as Partial<ConnectionUnavailableDetails>;
    return (
        connectionUnavailableReasons.some((reason) => reason === candidate.reason) &&
        typeof candidate.title === 'string' &&
        typeof candidate.detail === 'string'
    );
}

export function isTerminalUnavailable(details: ConnectionUnavailableDetails): boolean {
    return terminalUnavailableReasons.some((reason) => reason === details.reason);
}

export function isConnectionUnavailableResponse(value: unknown): value is ConnectionUnavailableResponse {
    if (typeof value !== 'object' || value === null || !('unavailable' in value)) {
        return false;
    }
    return isConnectionUnavailableDetails(value.unavailable);
}

export function isConnectionUnavailableMessage(value: unknown): value is ConnectionUnavailableMessage {
    return (
        typeof value === 'object' &&
        value !== null &&
        'type' in value &&
        (value.type === 'documentView.connectionUnavailable' ||
            value.type === 'clusterDashboard.connectionUnavailable' ||
            value.type === 'collectionView.connectionUnavailable') &&
        isConnectionUnavailableResponse(value)
    );
}

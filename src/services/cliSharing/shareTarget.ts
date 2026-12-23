/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { AuthMethodId, authMethodFromString } from '../../documentdb/auth/AuthMethod';
import { DocumentDBConnectionString } from '../../documentdb/utils/DocumentDBConnectionString';
import { resolveAllowInvalidCertificates, stripTlsBypassParams } from '../../documentdb/utils/tlsException';
import { ConnectionReachabilityService } from '../connectionReachabilityService';
import { type StoredItem, isConnection } from '../connectionStorageService';

/** What the CLI needs to sign in. The password is kept apart from everything that is shown or logged. */
export interface ShareTarget {
    readonly address: string;
    readonly hosts: string;
    readonly user: string;
    readonly password: string;
    readonly tlsFlags: readonly string[];
}

export type ShareTargetResult =
    | { readonly kind: 'ready'; readonly target: ShareTarget }
    | { readonly kind: 'notFound' }
    | { readonly kind: 'authMethod' }
    | { readonly kind: 'noPassword' }
    | { readonly kind: 'passwordLineBreak' }
    | { readonly kind: 'portForward' }
    | { readonly kind: 'option'; readonly option: string }
    | { readonly kind: 'invalid' };

/**
 * Connection string options that carry no secret. The address is visible in the process list, so an
 * option that is not listed (a key file password, a session token, a proxy password) stops the share.
 */
const PLAIN_OPTIONS = new Set(
    [
        'appName',
        'authMechanism',
        'authSource',
        'compressors',
        'connectTimeoutMS',
        'directConnection',
        'heartbeatFrequencyMS',
        'journal',
        'loadBalanced',
        'localThresholdMS',
        'maxConnecting',
        'maxIdleTimeMS',
        'maxPoolSize',
        'maxStalenessSeconds',
        'minPoolSize',
        'readConcernLevel',
        'readPreference',
        'readPreferenceTags',
        'replicaSet',
        'retryReads',
        'retryWrites',
        'serverSelectionTimeoutMS',
        'socketTimeoutMS',
        'srvMaxHosts',
        'srvServiceName',
        'ssl',
        'timeoutMS',
        'tls',
        'tlsCAFile',
        'w',
        'waitQueueTimeoutMS',
        'wtimeout',
        'wtimeoutMS',
        'zlibCompressionLevel',
    ].map((option) => option.toLowerCase()),
);

/** The TLS exception as the extension itself applies it, as CLI flags. */
function takeTlsFlags(parsed: DocumentDBConnectionString, disableEmulatorSecurity: boolean | undefined): string[] {
    const enabled = new Set(
        [...parsed.searchParams.entries()]
            .filter(([, value]) => value.toLowerCase() === 'true')
            .map(([option]) => option.toLowerCase()),
    );
    const allowed = resolveAllowInvalidCertificates(disableEmulatorSecurity, parsed.toString()) === true;
    stripTlsBypassParams(parsed);
    if (
        allowed ||
        ['tlsallowinvalidcertificates', 'sslallowinvalidcertificates', 'tlsinsecure'].some((key) => enabled.has(key))
    ) {
        return ['--tlsAllowInvalidCertificates'];
    }
    return ['tlsallowinvalidhostnames', 'sslallowinvalidhostnames'].some((key) => enabled.has(key))
        ? ['--tlsAllowInvalidHostnames']
        : [];
}

export function buildShareTarget(item: StoredItem | undefined): ShareTargetResult {
    if (!item || !isConnection(item)) {
        return { kind: 'notFound' };
    }
    if (authMethodFromString(item.properties.selectedAuthMethod) !== AuthMethodId.NativeAuth) {
        return { kind: 'authMethod' };
    }
    if (ConnectionReachabilityService.needsPreparation(item.properties)) {
        return { kind: 'portForward' };
    }
    const user = item.secrets.nativeAuthConfig?.connectionUser;
    const password = item.secrets.nativeAuthConfig?.connectionPassword;
    if (!user || !password) {
        return { kind: 'noPassword' };
    }
    // The CLI reads the first line of its input, so the rest would be cut off without a word.
    if (/[\r\n]/.test(password)) {
        return { kind: 'passwordLineBreak' };
    }

    let parsed: DocumentDBConnectionString;
    try {
        parsed = new DocumentDBConnectionString(item.secrets.connectionString);
    } catch {
        return { kind: 'invalid' };
    }
    parsed.username = '';
    parsed.password = '';
    const tlsFlags = takeTlsFlags(parsed, item.properties.emulatorConfiguration?.disableEmulatorSecurity);

    const option = [...parsed.searchParams.keys()].find((key) => !PLAIN_OPTIONS.has(key.toLowerCase()));
    if (option !== undefined) {
        return { kind: 'option', option };
    }
    const mechanism = parsed.searchParams.get('authMechanism');
    if (mechanism && !/^SCRAM-SHA-(1|256)$/i.test(mechanism)) {
        return { kind: 'authMethod' };
    }
    return {
        kind: 'ready',
        target: { address: parsed.toString(), hosts: parsed.hosts.join(', '), user, password, tlsFlags },
    };
}

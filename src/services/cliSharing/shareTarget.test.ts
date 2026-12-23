/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { afterEach, describe, expect, it } from 'vitest';
import { AuthMethodId } from '../../documentdb/auth/AuthMethod';
import { ConnectionReachabilityService } from '../connectionReachabilityService';
import { ItemType, type ConnectionItem } from '../connectionStorageService';
import { buildShareTarget } from './shareTarget';

const SECRET = 'canary:p@ss/word%21';

function connection(options: {
    url?: string;
    password?: string;
    user?: string;
    auth?: AuthMethodId;
    disableEmulatorSecurity?: boolean;
}): ConnectionItem {
    return {
        id: 'cluster-1',
        name: 'Shop',
        properties: {
            type: ItemType.Connection,
            api: 'DocumentDB',
            availableAuthMethods: [AuthMethodId.NativeAuth],
            selectedAuthMethod: options.auth ?? AuthMethodId.NativeAuth,
            emulatorConfiguration: {
                isEmulator: true,
                disableEmulatorSecurity: options.disableEmulatorSecurity ?? false,
            },
        },
        secrets: {
            connectionString: options.url ?? 'mongodb://db.example.com:10260/?tls=true',
            nativeAuthConfig: {
                connectionUser: options.user ?? 'admin',
                connectionPassword: options.password ?? SECRET,
            },
        },
    } as unknown as ConnectionItem;
}

describe('share target', () => {
    afterEach(() => ConnectionReachabilityService.resetForTests());

    it('takes user and password from the saved fields and leaves them out of the address', () => {
        const url = `mongodb://admin:${encodeURIComponent(SECRET)}@db.example.com:10260/?tls=true&replicaSet=rs0`;
        const result = buildShareTarget(connection({ url }));

        expect(result).toEqual({
            kind: 'ready',
            target: {
                address: 'mongodb://db.example.com:10260/?tls=true&replicaSet=rs0',
                hosts: 'db.example.com:10260',
                user: 'admin',
                password: SECRET,
                tlsFlags: [],
            },
        });
    });

    it.each([
        ['tls=true&tlsAllowInvalidCertificates=true', ['--tlsAllowInvalidCertificates']],
        ['tls=true&tlsInsecure=true', ['--tlsAllowInvalidCertificates']],
        ['tls=true&TLSALLOWINVALIDCERTIFICATES=TRUE', ['--tlsAllowInvalidCertificates']],
        ['tls=true&tlsAllowInvalidHostnames=true', ['--tlsAllowInvalidHostnames']],
        ['tls=true&tlsAllowInvalidCertificates=false', []],
    ])('passes the TLS exception of ?%s as a flag', (query, tlsFlags) => {
        const url = `mongodb://db.example.com:10260/?${query}`;
        const result = buildShareTarget(connection({ url }));

        expect(result).toMatchObject({ target: { tlsFlags, address: 'mongodb://db.example.com:10260/?tls=true' } });
    });

    it.each([
        ['127.0.0.1', ['--tlsAllowInvalidCertificates']],
        // The extension itself ignores a stored exception for a public host.
        ['db.example.com', []],
    ])('applies the saved TLS exception for %s as the extension does', (host, tlsFlags) => {
        const result = buildShareTarget(
            connection({ url: `mongodb://${host}:10260/?tls=true`, disableEmulatorSecurity: true }),
        );

        expect(result).toMatchObject({ target: { tlsFlags } });
    });

    it.each([
        'tlsCertificateKeyFilePassword=canary',
        'proxyPassword=canary',
        'authMechanismProperties=AWS_SESSION_TOKEN:canary',
        'someNewOption=canary',
    ])('refuses the option in ?%s without repeating its value', (query) => {
        const result = buildShareTarget(connection({ url: `mongodb://db.example.com/?tls=true&${query}` }));

        expect(result).toEqual({ kind: 'option', option: query.split('=')[0] });
    });

    it.each([
        ['noPassword', connection({ password: '' })],
        ['noPassword', connection({ user: '' })],
        ['passwordLineBreak', connection({ password: 'one\ntwo' })],
        ['passwordLineBreak', connection({ password: 'one\r' })],
        ['authMethod', connection({ auth: AuthMethodId.MicrosoftEntraID })],
        ['authMethod', connection({ url: 'mongodb://db.example.com/?authMechanism=MONGODB-X509' })],
        ['invalid', connection({ url: 'not a connection string' })],
        ['notFound', undefined],
    ])('refuses with %s', (kind, item) => {
        expect(buildShareTarget(item)).toEqual({ kind });
    });

    it('refuses a connection whose address must be prepared first', () => {
        ConnectionReachabilityService.registerProvider({
            id: 'portForward',
            appliesTo: () => true,
            ensureReachable: async () => ({}),
        });

        expect(buildShareTarget(connection({}))).toEqual({ kind: 'portForward' });
    });
});

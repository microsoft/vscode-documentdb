/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { MongoNetworkError, MongoServerSelectionError, type TopologyDescription } from 'mongodb';
import { describe, expect, it } from 'vitest';
import { EntraIdentityMismatchError, EntraSignInRequiredError, TokenCallbackError } from './entraCallbackErrors';
import { EntraSignInRequiredErrorExplainer } from './EntraSignInRequiredErrorExplainer';

describe('EntraSignInRequiredErrorExplainer', () => {
    const explainer = new EntraSignInRequiredErrorExplainer();
    const clusterId = 'private-cluster';

    const providerChangedMessage =
        'The Azure cloud or sign-in provider changed after this connection was established. Restore "microsoft-sovereign-cloud.environment" to the setting used then, and try again. If it used the Azure public cloud, reset the setting.';
    const signInRequiredMessage = 'Microsoft sign-in is required for this connection. Sign in again to continue.';

    it('explains a provider change two causes deep without changing the errors', async () => {
        const signIn = Object.freeze(new EntraSignInRequiredError('providerChanged'));
        const wrapper = Object.freeze(new TokenCallbackError(signIn));
        const error = Object.freeze(new Error('private-detail', { cause: wrapper }));

        await expect(explainer.explain({ clusterId, error })).resolves.toBe(providerChangedMessage);
        expect(error.cause).toBe(wrapper);
        expect(wrapper.cause).toBe(signIn);
    });

    it('does not claim expiry or a provider change for a missing session', async () => {
        const error = new TokenCallbackError(new EntraSignInRequiredError('noSession'));

        await expect(explainer.explain({ clusterId, error })).resolves.toBe(signInRequiredMessage);
    });

    it('uses neutral wording when a reconstructed sign-in error carries no reason', async () => {
        const error = new Error('private-account');
        error.name = 'EntraSignInRequiredError';

        await expect(explainer.explain({ clusterId, error })).resolves.toBe(signInRequiredMessage);
    });

    it('finds a provider change in the driver’s per-server errors', async () => {
        const signIn = new EntraSignInRequiredError('providerChanged');
        const servers = new Map([
            ['private-host:27017', { error: new MongoNetworkError('private-detail', { cause: signIn }) }],
        ]);
        const error = new MongoServerSelectionError('selection failed', { servers } as unknown as TopologyDescription);

        await expect(explainer.explain({ clusterId, error })).resolves.toBe(providerChangedMessage);
    });

    it('recognizes the bounded name on an Error reconstructed at a boundary', async () => {
        const error = new Error('private-account');
        error.name = 'EntraIdentityMismatchError';

        await expect(explainer.explain({ clusterId, error })).resolves.toBe(
            'A different Microsoft account was returned for this connection. Sign in with the account you originally used for this connection, then try again.',
        );
    });

    it('finds a typed cause in the driver’s per-server errors', async () => {
        const mismatch = new EntraIdentityMismatchError();
        const servers = new Map([
            ['private-host:27017', { error: new MongoNetworkError('private-detail', { cause: mismatch }) }],
            ['unrelated-host:27017', { error: new MongoNetworkError('unrelated') }],
        ]);
        const error = new MongoServerSelectionError('selection failed', { servers } as unknown as TopologyDescription);

        await expect(explainer.explain({ clusterId, error })).resolves.toBe(
            'A different Microsoft account was returned for this connection. Sign in with the account you originally used for this connection, then try again.',
        );
    });

    it('declines strings, message-only matches, and unrelated cyclic callback errors', async () => {
        const unrelated = new Error('EntraSignInRequiredError');
        const wrapper = new TokenCallbackError(unrelated);
        unrelated.cause = wrapper;

        await expect(explainer.explain({ clusterId, error: 'EntraIdentityMismatchError' })).resolves.toBeUndefined();
        await expect(explainer.explain({ clusterId, error: wrapper })).resolves.toBeUndefined();
    });
});

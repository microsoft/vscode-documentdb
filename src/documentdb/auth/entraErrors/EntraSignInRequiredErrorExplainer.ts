/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as l10n from '@vscode/l10n';
import { MongoServerSelectionError } from 'mongodb';
import { type ErrorExplanationProvider, type ErrorExplanationRequest } from '../../../services/errorExplanationService';

export class EntraSignInRequiredErrorExplainer implements ErrorExplanationProvider {
    public readonly id = 'entraSignInRequired';

    public async explain({ error }: ErrorExplanationRequest): Promise<string | undefined> {
        const pending: unknown[] = [error];
        const visited = new Set<Error>();
        while (pending.length > 0) {
            const current = pending.pop();
            if (!(current instanceof Error) || visited.has(current)) {
                continue;
            }
            visited.add(current);

            switch (current.name) {
                case 'EntraSignInRequiredError':
                    // A reconstructed error may carry only the name; without a known reason, do not claim a cause.
                    if ('reason' in current && current.reason === 'providerChanged') {
                        return l10n.t(
                            'The Azure cloud or sign-in provider changed after this connection was established. Restore "microsoft-sovereign-cloud.environment" to the setting used then, and try again. If it used the Azure public cloud, reset the setting.',
                        );
                    }
                    return l10n.t('Microsoft sign-in is required for this connection. Sign in again to continue.');
                case 'EntraIdentityMismatchError':
                    return l10n.t(
                        'A different Microsoft account was returned for this connection. Sign in with the account you originally used for this connection, then try again.',
                    );
            }

            if (current instanceof MongoServerSelectionError) {
                const servers = current.reason?.servers;
                if (servers instanceof Map) {
                    for (const description of servers.values()) {
                        pending.push(description?.error);
                    }
                }
            }
            pending.push(current.cause);
        }
        return undefined;
    }
}

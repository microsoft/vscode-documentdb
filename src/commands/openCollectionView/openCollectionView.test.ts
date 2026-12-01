/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type IActionContext } from '@microsoft/vscode-azext-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ClustersClient } from '../../documentdb/ClustersClient';
import { ClusterSession } from '../../documentdb/ClusterSession';
import { ConnectionUnavailableError } from '../../documentdb/ConnectionUnavailableError';
import { openCollectionWebview } from '../../webviews/documentdb/collectionView/collectionViewController';
import { openCollectionViewInternal } from './openCollectionView';

const { assertAvailable } = vi.hoisted(() => ({ assertAvailable: vi.fn() }));

vi.mock('../../documentdb/ClustersClient', () => ({
    ClustersClient: { assertBindingActive: vi.fn() },
}));
vi.mock('../../documentdb/ClusterSession', () => ({
    ClusterSession: {
        initNewSession: vi.fn().mockResolvedValue('collection-session'),
        getSession: vi.fn(() => ({ assertAvailable })),
        closeSession: vi.fn(),
    },
}));
vi.mock('../../utils/feedbackPermission', () => ({ isFeedbackPermitted: () => true }));
vi.mock('../../webviews/documentdb/collectionView/collectionViewController', () => ({
    openCollectionWebview: vi.fn(() => ({ onDisposed: vi.fn(), revealToForeground: vi.fn() })),
}));

describe('URL-driven collection opening', () => {
    it('records the real collection session and forwards publisher attribution and the journey', async (): Promise<void> => {
        const deepLink = { deepLinkCorrelationId: 'link-id', deepLinkSource: 'docs' };
        const context: IActionContext = {
            telemetry: { properties: { ...deepLink, journeyCorrelationId: 'journey-id' }, measurements: {} },
            errorHandling: { issueProperties: {} },
            valuesToMask: [],
            ui: {} as IActionContext['ui'],
        };
        await openCollectionViewInternal(context, {
            clusterId: 'stable-id',
            clusterDisplayName: 'Cluster',
            viewId: 'connectionsView',
            databaseName: 'db',
            collectionName: 'collection',
        });
        expect(context.telemetry.properties.collectionSessionId).toBe('collection-session');
        expect(openCollectionWebview).toHaveBeenCalledWith(
            expect.objectContaining({ clusterId: 'stable-id', sessionId: 'collection-session' }),
            deepLink,
            'journey-id',
        );
    });
});

describe('bound collection opening', () => {
    const origin = { clusterId: 'stable-id', fingerprint: 'dashboard-fingerprint', generation: 1 };
    const props = {
        clusterId: origin.clusterId,
        clusterDisplayName: 'Cluster',
        viewId: 'connectionsView',
        databaseName: 'db',
        collectionName: 'collection',
    };
    let context: IActionContext;

    beforeEach((): void => {
        vi.clearAllMocks();
        context = {
            telemetry: { properties: {}, measurements: {} },
            errorHandling: { issueProperties: {} },
            valuesToMask: [],
            ui: {} as IActionContext['ui'],
        };
    });

    it('forwards the origin and cancellation to session creation without serializing them', async (): Promise<void> => {
        const signal = new AbortController().signal;
        const options = { origin, signal };

        await openCollectionViewInternal(context, props, options);

        expect(ClusterSession.initNewSession).toHaveBeenCalledExactlyOnceWith(origin.clusterId, options);
        expect(ClustersClient.assertBindingActive).toHaveBeenCalledExactlyOnceWith(origin);
        expect(ClusterSession.getSession).toHaveBeenCalledExactlyOnceWith('collection-session');
        expect(assertAvailable).toHaveBeenCalledExactlyOnceWith(signal);
        expect(openCollectionWebview).toHaveBeenCalledExactlyOnceWith(
            {
                ...props,
                sessionId: 'collection-session',
                feedbackPermitted: true,
                initialQuery: undefined,
                initialTab: undefined,
            },
            undefined,
            undefined,
        );
    });

    it.each(['origin', 'session'] as const)(
        'closes the new session when the %s guard rejects immediately before publication',
        async (guard): Promise<void> => {
            const error = new ConnectionUnavailableError('userDisconnected');
            const check = guard === 'origin' ? vi.mocked(ClustersClient.assertBindingActive) : assertAvailable;
            check.mockImplementationOnce((): never => {
                throw error;
            });

            await expect(openCollectionViewInternal(context, props, { origin })).rejects.toBe(error);

            expect(ClusterSession.closeSession).toHaveBeenCalledExactlyOnceWith('collection-session');
            expect(openCollectionWebview).not.toHaveBeenCalled();
        },
    );

    it('preserves the unbound one-argument session call without bound guards', async (): Promise<void> => {
        await openCollectionViewInternal(context, props);

        expect(ClusterSession.initNewSession).toHaveBeenCalledExactlyOnceWith(props.clusterId);
        expect(ClustersClient.assertBindingActive).not.toHaveBeenCalled();
        expect(ClusterSession.getSession).not.toHaveBeenCalled();
        expect(openCollectionWebview).toHaveBeenCalledOnce();
    });
});

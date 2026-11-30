/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as l10n from '@vscode/l10n';
import { type Dispatch, type RefObject, type SetStateAction, useCallback, useEffect, useRef, useState } from 'react';
import { type ConnectionUnavailableDetails } from '../_integration/connectionUnavailable';

interface BoundViewRecoveryOptions {
    close: {
        mutate(input: { action: 'close' }): Promise<unknown>;
    };
    common: {
        explainOperationFailure: {
            query(input: { message: string }): Promise<string | null>;
        };
        reportEvent: {
            mutate(input: {
                eventName: string;
                properties?: Record<string, string>;
                measurements?: Record<string, number>;
            }): Promise<unknown>;
        };
        displayErrorMessage: {
            mutate(input: { message: string; modal: false; cause: string }): Promise<unknown>;
        };
    };
    onShowUnavailable: () => void;
}

export function explainRecoveryFailure(
    common: BoundViewRecoveryOptions['common'],
    cause: string,
): Promise<string | null> {
    return common.explainOperationFailure.query({ message: cause }).catch(() => {
        void common.reportEvent.mutate({ eventName: 'explainOperationFailureFailed' }).catch(() => {
            console.debug('Failed to report an explanation request failure');
        });
        return null;
    });
}

interface BoundViewRecovery {
    unavailable: ConnectionUnavailableDetails | undefined;
    setUnavailable: Dispatch<SetStateAction<ConnectionUnavailableDetails | undefined>>;
    unavailableRef: RefObject<ConnectionUnavailableDetails | undefined>;
    revisionRef: RefObject<number>;
    disposedRef: RefObject<boolean>;
    recovering: boolean;
    showUnavailable(failure: ConnectionUnavailableDetails): void;
    isOperationCurrent(revision: number): boolean;
    handleUnavailableAction(action: 'close'): void;
}

export function useBoundViewRecovery({
    close,
    common,
    onShowUnavailable,
}: BoundViewRecoveryOptions): BoundViewRecovery {
    // Dismissing the notice clears only its render state. The ref still blocks submissions.
    const [unavailable, setUnavailable] = useState<ConnectionUnavailableDetails>();
    const unavailableRef = useRef<ConnectionUnavailableDetails | undefined>(undefined);
    const revisionRef = useRef(0);
    const disposedRef = useRef(false);
    const closingRef = useRef(false);
    const [recovering, setRecovering] = useState(false);
    const commonRef = useRef(common);
    useEffect(() => {
        commonRef.current = common;
    }, [common]);

    const showUnavailable = useCallback(
        (failure: ConnectionUnavailableDetails): void => {
            revisionRef.current += 1;
            onShowUnavailable();
            if (failure.action === 'close') {
                unavailableRef.current = failure;
                setUnavailable(failure);
                return;
            }
            if (unavailableRef.current !== undefined) {
                return;
            }
            void commonRef.current.displayErrorMessage
                .mutate({
                    message: failure.detail,
                    modal: false,
                    cause: failure.reason,
                })
                .catch(() => {
                    console.debug('Failed to display a recoverable connection error');
                });
        },
        [onShowUnavailable],
    );

    const isOperationCurrent = useCallback(
        (revision: number): boolean =>
            !disposedRef.current && revision === revisionRef.current && unavailableRef.current === undefined,
        [],
    );

    const handleUnavailableAction = useCallback(
        (action: 'close'): void => {
            const current = unavailableRef.current;
            if (!current || current.action !== 'close' || closingRef.current) {
                return;
            }

            const revision = ++revisionRef.current;
            closingRef.current = true;
            setRecovering(true);
            void close
                .mutate({ action })
                .catch(async (error: unknown) => {
                    if (disposedRef.current || revision !== revisionRef.current) {
                        return;
                    }
                    const cause = error instanceof Error ? error.message : String(error);
                    const explained = await explainRecoveryFailure(common, cause);
                    if (!disposedRef.current && revision === revisionRef.current) {
                        void common.displayErrorMessage.mutate({
                            message: explained ?? l10n.t('Unable to close the view. Try again.'),
                            modal: false,
                            cause,
                        });
                    }
                })
                .finally(() => {
                    if (closingRef.current) {
                        closingRef.current = false;
                    }
                    if (!disposedRef.current) {
                        setRecovering(false);
                    }
                });
        },
        [close, common],
    );

    return {
        unavailable,
        setUnavailable,
        unavailableRef,
        revisionRef,
        disposedRef,
        recovering,
        showUnavailable,
        isOperationCurrent,
        handleUnavailableAction,
    };
}

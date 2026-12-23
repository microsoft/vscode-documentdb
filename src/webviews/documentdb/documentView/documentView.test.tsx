/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import { act, useEffect, useRef, useState, type Ref } from 'react';
import { createRoot, type Root } from 'react-dom/client'; // eslint-disable-line import/no-internal-modules
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { type DocumentsViewWebviewConfigurationType } from './documentsViewController';
import { DocumentView } from './documentView';

const mocks = vi.hoisted(() => ({
    configuration: undefined as DocumentsViewWebviewConfigurationType | undefined,
    getDocumentById: vi.fn(),
    saveDocument: vi.fn<(request: { documentId: string }) => Promise<unknown>>(),
    closeView: vi.fn(),
    explainOperationFailure: vi.fn(),
    displayErrorMessage: vi.fn(),
    reportEvent: vi.fn(),
    reportDirty: vi.fn<(dirty: boolean) => Promise<void>>().mockResolvedValue(undefined),
}));

vi.mock('@microsoft/vscode-ext-webview/react', () => ({
    useConfiguration: () => mocks.configuration,
}));
vi.mock('../../_integration/useTrpcClient', () => ({
    useTrpcClient: () => ({
        mongoClusters: {
            documentView: {
                getDocumentById: { query: mocks.getDocumentById },
                saveDocument: { mutate: mocks.saveDocument },
                closeView: { mutate: mocks.closeView },
                reportDirty: { mutate: mocks.reportDirty },
            },
        },
        common: {
            explainOperationFailure: { query: mocks.explainOperationFailure },
            displayErrorMessage: { mutate: mocks.displayErrorMessage },
            reportEvent: { mutate: mocks.reportEvent },
        },
    }),
}));
vi.mock('../../_integration/useViewLoadTelemetry', () => ({
    useViewLoadTelemetry: () => ({ reportFirstData: vi.fn() }),
}));
vi.mock('@monaco-editor/react', () => ({ loader: { config: vi.fn() } }));
vi.mock('monaco-editor/esm/vs/editor/editor.api', () => ({ editor: {} }));
vi.mock('../../components/useSelectiveContextMenuPrevention', () => ({
    useSelectiveContextMenuPrevention: vi.fn(),
}));
vi.mock('./components/toolbarDocuments', () => ({
    ToolbarDocuments: ({
        disableSaveButton,
        onSaveRequest,
        saveButtonRef,
    }: {
        disableSaveButton: boolean;
        onSaveRequest: () => void;
        saveButtonRef: Ref<HTMLButtonElement>;
    }) => (
        <button ref={saveButtonRef} disabled={disableSaveButton} onClick={onSaveRequest}>
            Save
        </button>
    ),
}));
vi.mock('../../components/MonacoEditor', () => ({
    MonacoEditor: ({
        value,
        onChange,
        onMount,
        options,
    }: {
        value: string;
        onChange: (value: string) => void;
        options?: { readOnly?: boolean };
        onMount: (editor: {
            getValue(): string;
            setValue(value: string): void;
            layout(): void;
            dispose(): void;
            onMouseDown(listener: () => void): { dispose(): void };
        }) => void;
    }) => {
        const [text, setText] = useState(value);
        const textRef = useRef(value);
        const changeRef = useRef(onChange);
        changeRef.current = onChange;
        useEffect(() => {
            onMount({
                getValue: () => textRef.current,
                setValue: (next): void => {
                    textRef.current = next;
                    setText(next);
                    changeRef.current(next);
                },
                layout: vi.fn(),
                dispose: vi.fn(),
                onMouseDown: () => ({ dispose: vi.fn() }),
            });
        }, []);
        return (
            <textarea
                aria-label="Document"
                value={text}
                readOnly={options?.readOnly}
                onChange={(event) => {
                    textRef.current = event.target.value;
                    setText(event.target.value);
                    onChange(event.target.value);
                }}
            />
        );
    },
}));

interface Deferred<T> {
    readonly promise: Promise<T>;
    resolve(value: T): void;
}

function deferred<T>(): Deferred<T> {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((complete) => {
        resolve = complete;
    });
    return { promise, resolve };
}

const host = document.createElement('div');
let root: Root;

async function render(config: DocumentsViewWebviewConfigurationType): Promise<void> {
    mocks.configuration = config;
    await act(async () => root.render(<DocumentView />));
}

function config(mode: 'add' | 'edit'): DocumentsViewWebviewConfigurationType {
    return {
        id: 'document',
        clusterId: 'cluster',
        viewId: 'connectionsView',
        databaseName: 'database',
        collectionName: 'collection',
        documentId: mode === 'edit' ? '{"$oid":"000000000000000000000001"}' : '',
        mode,
    };
}

async function edit(value: string): Promise<void> {
    const editor = host.querySelector('textarea');
    expect(editor).not.toBeNull();
    await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
        setter?.call(editor, value);
        editor?.dispatchEvent(new Event('input', { bubbles: true }));
    });
}

async function save(): Promise<void> {
    const button = [...host.querySelectorAll('button')].find((candidate) => candidate.textContent === 'Save');
    expect(button?.disabled).toBe(false);
    await act(async () => button?.click());
}

it('reports only dirty transitions, not editor contents', async (): Promise<void> => {
    mocks.getDocumentById.mockResolvedValueOnce('{"field":"saved"}');
    mocks.saveDocument.mockResolvedValueOnce({ documentId: 'id', documentStringified: '{"field":"edited"}' });
    await render(config('edit'));
    expect(mocks.reportDirty).not.toHaveBeenCalled();
    await edit('{"field":"draft"}');
    await edit('{"field":"edited"}');
    await save();
    expect(mocks.reportDirty.mock.calls).toEqual([[true], [false]]);
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeEach((): void => {
    vi.clearAllMocks();
    document.body.appendChild(host);
    root = createRoot(host);
    mocks.explainOperationFailure.mockResolvedValue(undefined);
    mocks.displayErrorMessage.mockResolvedValue(undefined);
    mocks.reportEvent.mockResolvedValue(undefined);
});

afterEach(async (): Promise<void> => {
    await act(async () => root.unmount());
    host.replaceChildren();
    host.remove();
});

it.each([undefined, 'explicit-id'])(
    'keeps a newer edit and reuses the acknowledged ID (%s)',
    async (explicitId): Promise<void> => {
        const firstSave = deferred<{ documentId: string; documentStringified: string }>();
        mocks.saveDocument.mockReturnValueOnce(firstSave.promise);
        mocks.saveDocument.mockResolvedValueOnce({
            documentId: '{"$oid":"000000000000000000000002"}',
            documentStringified: '{"field":"third"}',
        });
        await render(config('add'));
        await edit(JSON.stringify({ _id: explicitId, field: 'first' }));
        await save();
        await edit('{"field":"second"}');
        expect(mocks.saveDocument.mock.calls[0][0]).toMatchObject({ isNew: true });
        const firstIdentity = mocks.saveDocument.mock.calls[0][0].documentId;
        expect(firstIdentity).toMatch(/^\{"\$oid":"[a-f0-9]{24}"\}$/);
        const savedIdentity = explicitId === undefined ? firstIdentity : JSON.stringify(explicitId);

        await act(async () =>
            firstSave.resolve({
                documentId: savedIdentity,
                documentStringified: '{"field":"first"}',
            }),
        );
        expect(host.querySelector('textarea')?.value).toBe('{"field":"second"}');
        expect(
            [...host.querySelectorAll('button')].some((button) => button.textContent === 'Save' && !button.disabled),
        ).toBe(true);

        await save();
        expect(mocks.saveDocument).toHaveBeenCalledTimes(2);
        expect(mocks.saveDocument.mock.calls[1][0]).toMatchObject({ isNew: false });
        expect(mocks.saveDocument.mock.calls[1][0].documentId).toBe(savedIdentity);
    },
);

it('ignores a load reply after disable and leaves an edit-mode placeholder unsavable', async (): Promise<void> => {
    const load = deferred<string>();
    mocks.getDocumentById.mockReturnValueOnce(load.promise);
    await render(config('edit'));
    await edit('{"field":"preserved"}');

    await act(async () => {
        window.dispatchEvent(
            new MessageEvent('message', {
                data: {
                    type: 'documentView.connectionUnavailable',
                    unavailable: {
                        reason: 'sessionEnded',
                        title: 'Session ended',
                        detail: 'Copy what you need and open a new tab.',
                    },
                },
            }),
        );
        load.resolve('{"field":"old reply"}');
    });

    expect(host.querySelector('textarea')?.value).toBe('{"field":"preserved"}');
    expect([...host.querySelectorAll('button')].find((button) => button.textContent === 'Save')?.disabled).toBe(true);
    expect(document.querySelector('[role="dialog"] h2')?.textContent).toBe('Session ended');
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
        'Closing this view discards unsaved changes.',
    );
    await act(async () =>
        document
            .querySelector<HTMLButtonElement>('button[aria-label="Dismiss notice"]')
            ?.dispatchEvent(new MouseEvent('click', { bubbles: true })),
    );
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(host.querySelector('textarea')?.readOnly).toBe(true);
    expect([...host.querySelectorAll('button')].find((button) => button.textContent === 'Save')?.disabled).toBe(true);
});

it('keeps the same tab usable for the next explicit save after a recoverable failure', async (): Promise<void> => {
    mocks.saveDocument
        .mockResolvedValueOnce({
            unavailable: {
                reason: 'signInRequired',
                title: 'Sign-in required',
                detail: 'Sign in from the connection tree.',
            },
        })
        .mockResolvedValueOnce({
            documentId: '{"$oid":"000000000000000000000002"}',
            documentStringified: '{"field":"saved"}',
        });
    await render(config('add'));
    await edit('{"field":"draft"}');
    await save();

    expect(mocks.displayErrorMessage).toHaveBeenCalledExactlyOnceWith({
        message: 'Sign-in required',
        modal: false,
        cause: 'Sign in from the connection tree.',
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(host.querySelector('textarea')?.readOnly).toBe(false);

    await save();
    expect(mocks.saveDocument).toHaveBeenCalledTimes(2);
    expect(mocks.closeView).not.toHaveBeenCalled();
});

it('keeps Add insert-only after a duplicate key and reports the error', async () => {
    mocks.saveDocument.mockRejectedValueOnce(new Error('E11000 duplicate key')).mockResolvedValueOnce({
        documentId: '"unused"',
        documentStringified: '{"_id":"unused"}',
    });
    await render(config('add'));
    await edit('{"_id":"existing"}');
    await save();
    expect(mocks.displayErrorMessage).toHaveBeenCalledWith(expect.objectContaining({ cause: 'E11000 duplicate key' }));
    expect(host.querySelector('textarea')?.value).toBe('{"_id":"existing"}');
    await edit('{"_id":"unused"}');
    await save();
    expect(mocks.saveDocument.mock.calls[1][0]).toMatchObject({
        isNew: true,
        documentId: mocks.saveDocument.mock.calls[0][0].documentId,
    });
});

it('keeps the edits without an error when the user declines to overwrite another document', async (): Promise<void> => {
    mocks.getDocumentById.mockResolvedValueOnce('{"field":"saved"}');
    mocks.saveDocument.mockResolvedValueOnce({ overwriteDeclined: true });
    await render(config('edit'));
    await edit('{"_id":"existing","field":"draft"}');
    await save();

    expect(mocks.displayErrorMessage).not.toHaveBeenCalled();
    expect(host.querySelector('textarea')?.value).toBe('{"_id":"existing","field":"draft"}');
    expect([...host.querySelectorAll('button')].find((button) => button.textContent === 'Save')?.disabled).toBe(false);
});

it('shows the Save fallback when explanation rejects and reports the bounded failure', async (): Promise<void> => {
    mocks.saveDocument.mockRejectedValueOnce(new Error('driver failure'));
    mocks.explainOperationFailure.mockRejectedValueOnce(new Error('explanation transport failure'));
    await render(config('add'));
    await edit('{"field":"draft"}');
    await save();

    expect(mocks.explainOperationFailure).toHaveBeenCalledExactlyOnceWith({ message: 'driver failure' });
    expect(mocks.displayErrorMessage).toHaveBeenCalledExactlyOnceWith({
        message: 'Error saving the document',
        modal: true,
        cause: 'driver failure',
    });
    expect(mocks.reportEvent).toHaveBeenCalledWith({ eventName: 'explainOperationFailureFailed' });
});

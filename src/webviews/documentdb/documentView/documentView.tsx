/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ProgressBar } from '@fluentui/react-components';
import { useConfiguration } from '@microsoft/vscode-ext-webview/react';
import { loader } from '@monaco-editor/react';
import * as l10n from '@vscode/l10n';
import { debounce } from 'es-toolkit';
import * as monacoEditor from 'monaco-editor/esm/vs/editor/editor.api'; // eslint-disable-line import/no-internal-modules
import { type JSX, useCallback, useEffect, useRef, useState } from 'react';
import { useTrpcClient } from '../../_integration/useTrpcClient';
import { useViewLoadTelemetry } from '../../_integration/useViewLoadTelemetry';
import { focusWithVisibleIndicator } from '../../components/accessibility';
import { MonacoEditor } from '../../components/MonacoEditor';
import { useSelectiveContextMenuPrevention } from '../../components/useSelectiveContextMenuPrevention';
import { ToolbarDocuments } from './components/toolbarDocuments';
import { type DocumentsViewWebviewConfigurationType } from './documentsViewController';
import './documentView.scss';

loader.config({ monaco: monacoEditor });

// ===========================================
// ACCESSIBILITY: Programmatic Names for Monaco Editors
// ===========================================
// Monaco Editor natively supports the `ariaLabel` property in its
// IStandaloneEditorConstructionOptions interface. This sets the aria-label
// attribute on the editor's internal textarea, allowing screen readers to
// announce a meaningful description of the editor's purpose.
// ===========================================
const monacoOptions = {
    minimap: {
        enabled: true,
    },
    scrollBeyondLastLine: false,

    readOnly: false,
    automaticLayout: false,
    // Accessibility: aria-label for screen readers
    ariaLabel: l10n.t('Document Editor: Edit the document in JSON format'),
};

export const DocumentView = (): JSX.Element => {
    /**
     * Use the configuration object to access the data passed to the webview at its creation.
     * Feel free to update the content of the object. It won't be synced back to the extension though.
     */
    const configuration = useConfiguration<DocumentsViewWebviewConfigurationType>();

    /**
     * Use the `useTrpcClient` hook to get the tRPC client
     */
    const trpcClient = useTrpcClient();
    const viewLoad = useViewLoadTelemetry();

    const initialContent = configuration.mode === 'add' ? '{  }' : '{ "loading…": true }';
    const [editorContent] = useState(initialContent);
    const [isLoading, setIsLoading] = useState(configuration.mode !== 'add');
    const [isDirty, setIsDirty] = useState(configuration.mode === 'add');
    const [editorMounted, setEditorMounted] = useState(false);

    const saveButtonRef = useRef<HTMLButtonElement>(null);
    const reloadButtonRef = useRef<HTMLButtonElement>(null);
    const initialFocusAppliedRef = useRef(false);

    const editorRef = useRef<monacoEditor.editor.IStandaloneCodeEditor | null>(null);
    // Monaco can mount after the initial document fetch resolves (e.g. fast local emulator
    // responses beat Monaco's async module load), so we stash the value here and flush it
    // in handleMonacoEditorMount instead of silently dropping it.
    const pendingContentRef = useRef<string | null>(null);
    // Falls back to pending/initial content if called before Monaco has mounted,
    // so callers (e.g. Save) never operate on an empty string.
    const getCurrentContent = () => editorRef.current?.getValue() ?? pendingContentRef.current ?? editorContent;
    const setContent = (newValue: string) => {
        if (editorRef.current) {
            editorRef.current.setValue(newValue);
        } else {
            pendingContentRef.current = newValue;
        }
    };

    useSelectiveContextMenuPrevention();

    // a useEffect without a dependency runs only once after the first render only
    useEffect(() => {
        if (configuration.mode !== 'add') {
            const documentId: string = configuration.documentId;

            // eslint-disable-next-line react-hooks/set-state-in-effect -- Setting loading state before async document fetch
            setIsLoading(true);

            const loadStartedAt = performance.now();
            void trpcClient.mongoClusters.documentView.getDocumentById
                .query(documentId)
                .then((response) => {
                    setContent(response);
                    setIsDirty(false);
                    // A document deleted since it was listed reads back as `null`.
                    viewLoad.reportFirstData(
                        response === 'null' ? 'empty' : 'dataShown',
                        performance.now() - loadStartedAt,
                    );
                })
                .catch(async (error) => {
                    viewLoad.reportFirstData('failed', performance.now() - loadStartedAt);
                    const cause = error instanceof Error ? error.message : String(error);
                    const explained = await trpcClient.common.explainOperationFailure.query({ message: cause });
                    void trpcClient.common.displayErrorMessage.mutate({
                        message: explained ?? l10n.t('Error while loading the document'),
                        modal: false,
                        cause,
                    });
                })
                .finally(() => {
                    setIsLoading(false);
                });
        }
    }, []);

    const handleResize = () => {
        if (editorRef.current) {
            editorRef.current.layout();
        }
    };

    const handleMonacoEditorMount = (
        editor: monacoEditor.editor.IStandaloneCodeEditor,
        _monaco: typeof monacoEditor,
    ) => {
        // Store the editor instance in ref
        editorRef.current = editor;

        // Flush any content that arrived before the editor finished mounting
        if (pendingContentRef.current !== null) {
            editor.setValue(pendingContentRef.current);
            pendingContentRef.current = null;
            setIsDirty(false);
        }

        handleResize();
        setEditorMounted(true);
    };

    useEffect(() => {
        if (!editorMounted || isLoading || initialFocusAppliedRef.current) {
            return;
        }
        initialFocusAppliedRef.current = true;

        const activeElement = document.activeElement;
        if (
            document.hasFocus() &&
            (activeElement === null || activeElement === document.body)
        ) {
            focusWithVisibleIndicator([saveButtonRef.current, reloadButtonRef.current]);
        }
    }, [editorMounted, isLoading]);

    useEffect(() => {
        // Add the debounced resize event listener
        const debouncedResizeHandler = debounce(handleResize, 200);
        window.addEventListener('resize', debouncedResizeHandler);

        // Initial layout adjustment
        handleResize();

        // Clean up on component unmount
        return () => {
            if (editorRef.current) {
                editorRef.current.dispose();
            }
            window.removeEventListener('resize', debouncedResizeHandler);
        };
    }, []);

    // function onMonacoMount(_editor: monacoEditor.editor.IStandaloneCodeEditor, _monaco: typeof monacoEditor) {
    //     editor.current = _editor;

    //     /**
    //      * The code below is an experimetnal code to show how to use monaco editor with JSON schema validation.
    //      * We'll be using something along this line in the future to validate documents.
    //      */

    //     // const modelUri = 'foo://myapp/custom.json1';
    //     // const model = _monaco.editor.createModel(`{ "type":  }`, 'json', _monaco.Uri.parse(modelUri));
    //     // // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    //     // editor.current.setModel(model);
    //     // _monaco.languages.json.jsonDefaults.setDiagnosticsOptions({
    //     //     ..._monaco.languages.json.jsonDefaults.diagnosticsOptions,
    //     //     allowComments: true,
    //     //     schemas: [
    //     //         {
    //     //             uri: 'foo://myapp/segment/type',
    //     //             fileMatch: ['*.json1'],
    //     //             schema: {
    //     //                 type: 'object',
    //     //                 properties: {
    //     //                     type: {
    //     //                         enum: ['v1', 'v2'],
    //     //                         description: 'comment extracted from schema',
    //     //                         markupDescription: 'comment *extracted* from schema',
    //     //                     },
    //     //                 },
    //     //             },
    //     //         },
    //     //     ],
    //     //     validate: true,
    //     // });
    // }

    function handleOnRefreshRequest(): void {
        if (configuration.documentId === undefined) {
            return;
        }

        setIsLoading(true);

        let documentLength = 0;

        void trpcClient.mongoClusters.documentView.getDocumentById
            .query(configuration.documentId)
            .then((response) => {
                documentLength = response.length ?? 0;
                setContent(response);
                setIsDirty(false);
            })
            .catch(async (error) => {
                const cause = error instanceof Error ? error.message : String(error);
                const explained = await trpcClient.common.explainOperationFailure.query({ message: cause });
                void trpcClient.common.displayErrorMessage.mutate({
                    message: explained ?? l10n.t('Error while refreshing the document'),
                    modal: false,
                    cause,
                });
            })
            .finally(() => {
                setIsLoading(false);
            });

        trpcClient.common.reportEvent
            .mutate({
                eventName: 'refreshDocument',
                properties: {
                    ui: 'button',
                },
                measurements: {
                    documentLength: documentLength,
                },
            })
            .catch((error) => {
                console.debug('Failed to report an event:', error);
            });
    }

    function handleOnSaveRequest(): void {
        const editorContent = getCurrentContent();

        if (editorContent === undefined) {
            return;
        }

        setIsLoading(true);

        // we're not sending the ID over becasue it has to be extracted from the document being sent over
        // TODO: how to handle the case when one is editing a document and actually changing the _id field?
        // this needs to be addressed, we do have to transmit the orignal _id field as well!
        void trpcClient.mongoClusters.documentView.saveDocument
            .mutate({ documentContent: editorContent })
            .then((response) => {
                // Update the configuration for potential refreshes of the document
                configuration.documentId = response.documentId;
                setContent(response.documentStringified);
                setIsLoading(false);
                setIsDirty(false);
            })
            .catch(async (error) => {
                const cause = error instanceof Error ? error.message : String(error);
                const explained = await trpcClient.common.explainOperationFailure.query({ message: cause });
                void trpcClient.common.displayErrorMessage.mutate({
                    message: explained ?? l10n.t('Error saving the document'),
                    modal: true, // we want to show the error in a modal dialog as it's an important one, failed to save the document
                    cause,
                });
            })
            .finally(() => {
                setIsLoading(false);
            });

        trpcClient.common.reportEvent
            .mutate({
                eventName: 'saveDocument',
                properties: {
                    ui: 'button',
                },
                measurements: {
                    documentLength: editorContent.length,
                },
            })
            .catch((error) => {
                console.debug('Failed to report an event:', error);
            });
    }

    function handleOnValidateRequest(): void {}

    // Accessibility: Handle Escape key to exit Monaco editor
    const handleEscapeEditor = useCallback(() => {
        focusWithVisibleIndicator([saveButtonRef.current, reloadButtonRef.current]);
    }, []);

    return (
        <div className="documentView">
            <div className="toolbarContainer">
                {isLoading && <ProgressBar thickness="large" shape="square" className="progressBar" />}
                <ToolbarDocuments
                    disableSaveButton={configuration.mode === 'view' || !isDirty || isLoading}
                    disableRefreshButton={isLoading}
                    onSaveRequest={handleOnSaveRequest}
                    onValidateRequest={handleOnValidateRequest}
                    onRefreshRequest={handleOnRefreshRequest}
                    saveButtonRef={saveButtonRef}
                    reloadButtonRef={reloadButtonRef}
                />
            </div>
            <div className="monacoContainer">
                <MonacoEditor
                    height={'100%'}
                    width={'100%'}
                    language="json"
                    options={monacoOptions}
                    value={editorContent}
                    onMount={handleMonacoEditorMount}
                    onEscapeEditor={handleEscapeEditor}
                    onChange={() => {
                        setIsDirty(true);
                    }}
                />
            </div>
        </div>
    );
};

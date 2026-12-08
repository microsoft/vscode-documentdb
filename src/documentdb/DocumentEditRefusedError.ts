/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** Bounded reasons for refusing a Document View read or save that could change stored data. */
export type DocumentEditRefusalReason =
    | 'storedBsonChangesOnDecode'
    | 'literalBsonTypeField'
    | 'literalExtendedJsonShape'
    | 'unsafePlainNumber'
    | 'wrapperNotRoundTrippable'
    | 'legacyBsonType'
    | 'wrapperExtraFields'
    | 'numericWrapperNotQuoted'
    | 'numberDoubleUnderflow'
    | 'numberLongOutOfRange'
    | 'notADocument'
    | 'topLevelArrayIndexKey';

/**
 * Thrown when the Document View refuses an operation instead of risking a lossy replacement.
 * The `reason` is safe for telemetry; the message is localized for the user.
 */
export class DocumentEditRefusedError extends Error {
    constructor(
        readonly reason: DocumentEditRefusalReason,
        message: string,
    ) {
        super(message);
        this.name = 'DocumentEditRefusedError';
    }
}

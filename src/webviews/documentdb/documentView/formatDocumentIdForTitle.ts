/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Decimal128, Double, EJSON, Int32, Long, ObjectId } from 'bson';
import { ext } from '../../../extensionVariables';

const MAX_TITLE_ID_LENGTH = 40;

function truncateLabel(label: string): string {
    const characters = Array.from(label);
    return characters.length > MAX_TITLE_ID_LENGTH
        ? `${characters.slice(0, MAX_TITLE_ID_LENGTH - 1).join('')}…`
        : label;
}

export function formatDocumentIdForTitle(documentId: string | undefined): string {
    if (documentId === undefined) {
        return String(documentId);
    }

    try {
        const value: unknown = EJSON.parse(documentId, { relaxed: false });
        let label: string;

        if (value instanceof ObjectId) {
            label = value.toHexString();
        } else if (typeof value === 'string') {
            label = JSON.stringify(value);
        } else if (value instanceof Long || value instanceof Decimal128) {
            label = value.toString();
        } else if (value instanceof Int32) {
            label = String(value.value);
        } else if (value instanceof Double) {
            label = Object.is(value.value, -0) ? '-0' : String(value.value);
        } else if (typeof value === 'number') {
            label = Object.is(value, -0) ? '-0' : String(value);
        } else {
            label = EJSON.stringify(value, { relaxed: true });
        }

        return truncateLabel(label);
    } catch {
        ext.outputChannel.warn(
            '[Document View] Unable to format document _id for the panel title; using the raw value instead.',
        );
        return truncateLabel(documentId);
    }
}

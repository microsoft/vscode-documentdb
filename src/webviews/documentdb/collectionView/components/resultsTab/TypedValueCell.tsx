/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { makeStyles, Tooltip } from '@fluentui/react-components';
import * as l10n from '@vscode/l10n';
import { type JSX } from 'react';
import { type GridCellValue } from '../../../../../utils/documentGrid/types';
import { bsonStringToDisplayString } from '../../../../../utils/documentGrid/typeToDisplayString';

const typeGlyphs: Readonly<Record<string, string>> = {
    string: 'Ab',
    number: '12',
    int32: 'i32',
    double: '.12',
    decimal128: 'd128',
    long: 'L',
    boolean: 'tf',
    object: '{ }',
    array: '[ ]',
    null: 'Ø',
    undefined: '?',
    date: 'DT',
    regexp: '/./',
    binary: '01',
    objectid: 'ID',
    symbol: 'Σ',
    timestamp: 'TS',
    minkey: 'Min',
    maxkey: 'Max',
    dbref: 'DB',
    uuid: 'U',
    'uuid-legacy': 'U~',
    code: '</>',
    codewithscope: '</>',
    map: 'map',
    _unknown_: '??',
    unknown: '??',
};

const useStyles = makeStyles({
    root: {
        display: 'flex',
        alignItems: 'baseline',
        width: '100%',
        minWidth: 0,
        minBlockSize: '1lh',
    },
    value: {
        flexShrink: 1,
        minWidth: 0,
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
    },
    type: {
        flexShrink: 0,
        marginInlineStart: 'auto',
        paddingInlineStart: '3px',
        fontSize: 'smaller',
        // Inherits the row color, so it follows selection and theme overrides. Below about 0.67
        // the marker drops under 4.5:1 on hovered and selected rows in Dark 2026 (#382, #771).
        opacity: 0.8,
    },
    srOnly: {
        position: 'absolute',
        width: '1px',
        height: '1px',
        padding: 0,
        margin: '-1px',
        overflow: 'hidden',
        clip: 'rect(0, 0, 0, 0)',
        whiteSpace: 'nowrap',
    },
});

export interface TypedValueCellProps {
    readonly value: GridCellValue | undefined;
}

export function TypedValueCell({ value }: TypedValueCellProps): JSX.Element {
    const styles = useStyles();

    if (value === undefined) {
        const content = l10n.t('This field is not set');
        return (
            <Tooltip content={content} relationship="label">
                <span className={styles.root} role="group" />
            </Tooltip>
        );
    }

    const glyph = typeGlyphs[value.type] ?? '??';
    const typeName = bsonStringToDisplayString(value.type);

    return (
        <span className={styles.root}>
            <span className={styles.srOnly}>{typeName}</span> <span className={styles.value}>{value.display}</span>
            <span className={styles.type} aria-hidden="true">
                {glyph}
            </span>
        </span>
    );
}

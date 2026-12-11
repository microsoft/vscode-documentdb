/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as React from 'react';
import { type DataGridHandle } from 'react-data-grid';
import { getCell, type TablePage } from '../../../../../utils/documentGrid/types';
import { AUTO_COLUMN_MAX_WIDTH } from './useStableColumnWidths';

const WIDE_TABLE_MIN_COLUMNS = 16;
const WIDE_TABLE_DEFAULT_WIDTH = 180;
const FIT_COLUMN_COUNT = 6;
const FIT_SAMPLE_ROWS = 20;
const FIT_SAMPLE_TEXT_LENGTH = 256;
const MIN_COLUMN_WIDTH = 50;
const CELL_PADDING = 16;
const MAX_TYPE_GLYPH = ' d128';

function fitLeadingColumns(page: TablePage, grid: HTMLElement): ReadonlyMap<string, number> | undefined {
    const context = grid.ownerDocument.createElement('canvas').getContext('2d');
    if (!context) {
        console.warn('Unable to measure initial Table View column widths; using fixed widths.');
        return undefined;
    }

    const { fontFamily, fontSize, fontWeight } = getComputedStyle(grid);
    const bodyFont = `${fontWeight} ${fontSize} ${fontFamily}`;
    const headerFont = `bold ${fontSize} ${fontFamily}`;
    const sample = page.rows.slice(0, FIT_SAMPLE_ROWS);
    context.font = bodyFont;
    const typeWidth = context.measureText(MAX_TYPE_GLYPH).width;

    return new Map(
        page.columns.slice(0, FIT_COLUMN_COUNT).map(({ key, label }) => {
            context.font = headerFont;
            let width = context.measureText(label.slice(0, FIT_SAMPLE_TEXT_LENGTH)).width;
            context.font = bodyFont;
            for (const row of sample) {
                if (width + CELL_PADDING >= AUTO_COLUMN_MAX_WIDTH) {
                    break;
                }
                const value = getCell(row, key);
                if (value) {
                    width = Math.max(
                        width,
                        context.measureText(value.display.slice(0, FIT_SAMPLE_TEXT_LENGTH)).width + typeWidth,
                    );
                }
            }
            return [key, Math.min(AUTO_COLUMN_MAX_WIDTH, Math.max(MIN_COLUMN_WIDTH, Math.ceil(width + CELL_PADDING)))];
        }),
    );
}

export function useWideTableColumnWidths(
    page: TablePage | undefined,
    gridRef: React.RefObject<DataGridHandle | null>,
): ReadonlyMap<string, number> | undefined {
    const widePage = page && page.columns.length >= WIDE_TABLE_MIN_COLUMNS ? page : undefined;
    const [fit, setFit] = React.useState<{
        readonly page: TablePage;
        readonly widths: ReadonlyMap<string, number>;
    }>();

    // Supply numeric widths even on the first render so RDG never measures on scroll.
    React.useLayoutEffect(() => {
        const grid = gridRef.current?.element;
        if (widePage && grid) {
            const widths = fitLeadingColumns(widePage, grid);
            if (widths) {
                setFit({ page: widePage, widths });
            }
        } else {
            setFit(undefined);
        }
    }, [widePage, gridRef]);

    return React.useMemo(() => {
        if (!widePage) {
            return undefined;
        }
        const widths = fit?.page === widePage ? fit.widths : undefined;
        return new Map(widePage.columns.map(({ key }) => [key, widths?.get(key) ?? WIDE_TABLE_DEFAULT_WIDTH]));
    }, [widePage, fit]);
}

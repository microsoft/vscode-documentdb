/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { InstanceState, type StageEvent } from '../../../src/services/localQuickStart/quickStartTypes';
import { type WebviewName } from '../../../src/webviews/_integration/WebviewRegistry';
import { collectionViewFixtures } from './collectionViewFixtures';
import {
    type FixtureAtPath,
    type FixtureInputs,
    type FixtureOutputs,
    type FixturePaths,
    type TypedRpcFixtures,
} from './core/fixtures';
import {
    diagnosticsCard,
    diagnosticsConnectedCard,
    diagnosticsConnectedRows,
    diagnosticsConnectedSummary,
    diagnosticsDetails,
    diagnosticsFinding,
    diagnosticsFullCoverage,
    diagnosticsHealthyDetails,
    diagnosticsHost,
    diagnosticsPendingRows,
    diagnosticsPrivateAccessHint,
    diagnosticsPrivateLinkAlias,
    diagnosticsPublicAliasExplanation,
    diagnosticsPublicAliasTitle,
    diagnosticsRowLabels,
    diagnosticsSrvTargets,
    diagnosticsStartedAt,
    fixtures,
    type DiagnosticsCard,
    type DiagnosticsFinding,
    type DiagnosticsRow,
    type DiagnosticsRunUpdate,
    type StyleExpectation,
} from './fixtures';

export interface ScenarioReadiness {
    readonly content: readonly string[];
    readonly selectors?: readonly string[];
    readonly noProgressbar: boolean;
}

export type ScenarioTargetRole =
    | 'button'
    | 'link'
    | 'switch'
    | 'menuitem'
    | 'radio'
    | 'textbox'
    | 'searchbox'
    | 'row'
    | 'gridcell'
    | 'columnheader'
    | 'grid'
    | 'treegrid'
    | 'combobox'
    | 'option';

export type ScenarioStep =
    | {
          readonly action: 'releaseReply';
          readonly tag: string;
          /** Wait one animation frame after releasing, so a following assertion sees the reply's render. */
          readonly waitForRender?: true;
      }
    | { readonly action: 'click'; readonly role: ScenarioTargetRole; readonly name: string }
    | { readonly action: 'fill'; readonly role: 'textbox' | 'searchbox'; readonly name: string; readonly value: string }
    | { readonly action: 'press'; readonly key: string }
    | {
          readonly action: 'dblclick' | 'focus';
          readonly role: ScenarioTargetRole;
          readonly name: string;
      }
    | { readonly action: 'replaceText'; readonly role: 'textbox'; readonly name: string; readonly value: string }
    | { readonly action: 'press'; readonly role: ScenarioTargetRole; readonly name: string; readonly key: string }
    | { readonly action: 'waitFor'; readonly name: string; readonly selector: string }
    | { readonly action: 'post'; readonly name: string; readonly message: unknown };

type CallAssertion = {
    [P in FixturePaths]: {
        readonly kind: 'calls';
        readonly name: string;
        readonly path: P;
        readonly count: number;
        readonly steps: readonly ScenarioStep[];
    } & (
        | { readonly input: FixtureAtPath<FixtureInputs, P>; readonly checkInput?: true }
        | { readonly checkInput: false }
    );
}[FixturePaths];

/** The elements matching `selector`, in document order, contain `texts` one to one and in order. */
interface OrderAssertion {
    readonly kind: 'order';
    readonly name: string;
    readonly selector: string;
    readonly texts: readonly string[];
    readonly steps?: readonly ScenarioStep[];
}

/** `below` follows `above` in the document and starts at or under its bottom edge. */
interface BelowAssertion {
    readonly kind: 'below';
    readonly name: string;
    readonly above: string;
    readonly below: string;
}

/**
 * The whitespace-normalized text of the first element matching `selector` contains every `includes`
 * string and matches none of the `excludes` patterns (regular expression sources, case-insensitive).
 */
interface TextAssertion {
    readonly kind: 'text';
    readonly name: string;
    readonly selector: string;
    readonly includes: readonly string[];
    readonly excludes: readonly string[];
    readonly steps?: readonly ScenarioStep[];
    /** Poll the same text condition for up to 3 seconds after the steps instead of snapshotting once. */
    readonly waitForText?: boolean;
}

/**
 * Exactly `count` elements match `selector`, and their heights differ by at most `tolerance` px at the
 * page's current viewport width. Also records that width and the top offset of `list`.
 */
interface RowHeightsAssertion {
    readonly kind: 'rowHeights';
    readonly name: string;
    readonly list: string;
    readonly selector: string;
    readonly count: number;
    readonly tolerance: number;
}

/**
 * Every `inner` element inside each element matching `container` has its vertical centre within that
 * container's top and bottom edges, so a control reads as part of its own row. At least `minimum`
 * `inner` elements must exist across all containers. With `under`, a selector run against each
 * container (`:scope` works), every `inner` element also starts at or below the bottom of that
 * container's first match, for example a control that belongs on the line under a row's title.
 */
interface InsideAssertion {
    readonly kind: 'inside';
    readonly name: string;
    readonly container: string;
    readonly inner: string;
    readonly minimum: number;
    readonly under?: string;
}

/**
 * After `steps`, the first element matching `selector` has `attribute` equal to `expected`. `null`
 * expects no matching element, or one without the attribute.
 */
interface AttributeAssertion {
    readonly kind: 'attribute';
    readonly name: string;
    readonly selector: string;
    readonly attribute: string;
    readonly expected: string | null;
    readonly steps?: readonly ScenarioStep[];
}

/**
 * The whitespace-normalized text of the first element matching `selector` is the same after `steps` as
 * before them, for a control that must not change what the page shows.
 */
interface StableTextAssertion {
    readonly kind: 'stableText';
    readonly name: string;
    readonly selector: string;
    readonly steps: readonly ScenarioStep[];
}

/** The first element matching `selector` starts `top` px (rounded) below the top of the document. */
interface TopAssertion {
    readonly kind: 'top';
    readonly name: string;
    readonly selector: string;
    readonly top: number;
}

/**
 * Recorded from page load by the scenario runtime, for presentation paced over time: each selector in
 * `milestones` first matches an element in the given order, each at least `minimumGapMs` after the one
 * before, and the last at least `minimumSpanMs` after the first.
 */
interface SequenceAssertion {
    readonly kind: 'sequence';
    readonly name: string;
    readonly milestones: readonly string[];
    readonly minimumGapMs: number;
    readonly minimumSpanMs: number;
}

interface FocusedAssertion {
    readonly kind: 'focused';
    readonly name: string;
    readonly target: { readonly role: ScenarioTargetRole; readonly name: string } | { readonly selector: string };
    readonly steps?: readonly ScenarioStep[];
}

export type ScenarioAssertion = (
    | CallAssertion
    | SequenceAssertion
    | ({ readonly kind: 'style'; readonly name?: string } & StyleExpectation)
    | OrderAssertion
    | BelowAssertion
    | TextAssertion
    | RowHeightsAssertion
    | TopAssertion
    | AttributeAssertion
    | FocusedAssertion
    | InsideAssertion
    | StableTextAssertion
    | {
          readonly kind: 'countAtMost';
          readonly name: string;
          readonly selector: string;
          readonly max: number;
          readonly steps?: readonly ScenarioStep[];
      }
) & { readonly requiresGrid?: 'grid' | 'treegrid' };

export interface Scenario<V extends WebviewName = WebviewName> {
    readonly config: (typeof fixtures)[V]['config'];
    readonly rpc: TypedRpcFixtures;
    readonly readiness: ScenarioReadiness;
    readonly steps?: readonly ScenarioStep[];
    readonly assertions?: readonly ScenarioAssertion[];
}

type ScenarioTable = { readonly [V in WebviewName]: Readonly<Record<string, Scenario<V>>> };
type QuickStartOutputs = FixtureOutputs['localQuickStart'];

const continueSteps = [
    { action: 'click', role: 'button', name: 'Continue' },
] as const satisfies readonly ScenarioStep[];
const setupSteps = [
    ...continueSteps,
    { action: 'click', role: 'button', name: 'Start DocumentDB Local' },
] as const satisfies readonly ScenarioStep[];
const podmanSetupSteps = [
    ...continueSteps,
    { action: 'click', role: 'button', name: 'Change the container engine' },
    { action: 'click', role: 'radio', name: 'Podman' },
    { action: 'click', role: 'button', name: 'Start DocumentDB Local' },
] as const satisfies readonly ScenarioStep[];
const atlasSteps = [
    { action: 'fill', role: 'textbox', name: 'Public Key', value: 'stage0-public-key' },
    { action: 'fill', role: 'textbox', name: 'Private Key', value: 'stage0-private-key' },
    { action: 'click', role: 'button', name: 'Verify & Save' },
] as const satisfies readonly ScenarioStep[];

function defaultScenario<V extends WebviewName>(view: V, steps: readonly ScenarioStep[] = []): Scenario<V> {
    const fixture = fixtures[view];
    return {
        config: fixture.config,
        rpc: fixture.rpc,
        readiness: {
            content: fixture.content,
            selectors: fixture.styles.map((style): string => style.selector),
            noProgressbar: true,
        },
        steps,
        assertions: fixture.styles.map((style): ScenarioAssertion => ({ kind: 'style', ...style })),
    };
}

const base = fixtures.localQuickStart;
const collectionViewBase = defaultScenario('collectionView');
const collectionViewPresetReadiness: ScenarioReadiness = {
    content: ['Documents'],
    selectors: ['.collectionView', '.monaco-editor', '.monaco-editor .overflow-guard', '.monaco-editor .view-lines'],
    noProgressbar: true,
};

function collectionViewScenario(name: keyof typeof collectionViewFixtures): Scenario<'collectionView'> {
    const fixture = collectionViewFixtures[name];
    return {
        config: 'config' in fixture ? { ...collectionViewBase.config, ...fixture.config } : collectionViewBase.config,
        rpc: {
            ...collectionViewBase.rpc,
            'common.reportEvent': { type: 'mutation', results: [null] },
            'common.reportError': { type: 'mutation', results: [null] },
            'common.reportViewLoad': { type: 'mutation', results: [null] },
            'mongoClusters.collectionView.viewDocumentById': { type: 'mutation', results: [null] },
            'mongoClusters.collectionView.editDocumentById': { type: 'mutation', results: [null] },
            'mongoClusters.collectionView.deleteDocumentsById': { type: 'mutation', results: [true] },
            'mongoClusters.collectionView.setCollectionDocumentView': { type: 'mutation', results: [null] },
            ...fixture.rpc,
        },
        readiness:
            'readiness' in fixture
                ? { ...collectionViewPresetReadiness, ...fixture.readiness }
                : collectionViewPresetReadiness,
        assertions: collectionViewContracts[name],
    };
}

interface MixedTypesColumnExpectation {
    readonly texts?: readonly [string | undefined, string | undefined];
    readonly indicator?: string;
    readonly numericIndicator?: string;
}

const mixedTypesExpectations: Readonly<Record<number, MixedTypesColumnExpectation>> = {
    2: { texts: ['fixture text', undefined], indicator: 'Ab' },
    3: { texts: ['7', '-4.5'], indicator: 'i32', numericIndicator: '.12' },
    4: { texts: ['true', 'false'], indicator: 'tf' },
    5: { texts: ['2026-01-02T03:04:05.000Z', undefined], indicator: 'DT' },
    6: { texts: ['12.50', undefined], indicator: 'd128', numericIndicator: 'L' },
    7: { texts: ['000000000000000000000002', undefined], indicator: 'ID' },
    8: { texts: ['00112233-4455-6677-8899-aabbccddeeff', undefined], indicator: 'U' },
    9: { texts: ['AQI=', undefined], indicator: '01' },
    10: { texts: ['array[3]', 'array[0]'], indicator: '[ ]' },
    11: { indicator: '{ }' },
    12: { indicator: 'U~' },
};

function resultsGridNavigationContracts(
    role: 'grid' | 'treegrid',
    firstHeader: string,
    columnCount: number,
    visibleRowCount: number,
): ScenarioAssertion[] {
    const grid = `[role="${role}"]`;
    const contract = role === 'grid' ? 'M6' : 'M5';
    const cell = (row: number, column: number): string =>
        `${grid} [role="row"][aria-rowindex="${row}"] [role="gridcell"][aria-colindex="${column}"]`;
    const focused = (name: string, selector: string, steps: readonly ScenarioStep[]): ScenarioAssertion => ({
        kind: 'focused',
        name: `TDD: ${contract} ${name}`,
        requiresGrid: role,
        target: { selector },
        steps,
    });
    return [
        focused('Ctrl+Home reaches the upper-left header', `${grid} [role="columnheader"][aria-colindex="1"]`, [
            { action: 'focus', role: 'columnheader', name: firstHeader },
            { action: 'press', key: 'Control+Home' },
        ]),
        focused('Tab moves to the next header', `${grid} [role="columnheader"][aria-colindex="2"]`, [
            { action: 'press', key: 'Tab' },
        ]),
        focused('Shift+Tab returns to the previous header', `${grid} [role="columnheader"][aria-colindex="1"]`, [
            { action: 'press', key: 'Shift+Tab' },
        ]),
        focused(
            'Tab crosses from headers to the first data cell',
            cell(2, 1),
            Array.from({ length: columnCount }, (): ScenarioStep => ({ action: 'press', key: 'Tab' })),
        ),
        focused(
            'Shift+Tab crosses back to the last header',
            `${grid} [role="columnheader"][aria-colindex="${columnCount}"]`,
            [{ action: 'press', key: 'Shift+Tab' }],
        ),
        focused('Tab crosses a data row boundary', cell(3, 1), [
            { action: 'press', key: 'Tab' },
            { action: 'press', key: 'End' },
            { action: 'press', key: 'Tab' },
        ]),
        focused('Shift+Tab crosses the same data row boundary backwards', cell(2, columnCount), [
            { action: 'press', key: 'Shift+Tab' },
        ]),
        focused('Ctrl+End reaches the last column at the end of the grid', cell(visibleRowCount + 1, columnCount), [
            { action: 'press', key: 'Control+End' },
        ]),
        focused('Shift+Tab crosses the final data row boundary backwards', cell(visibleRowCount, columnCount), [
            { action: 'press', key: 'Home' },
            { action: 'press', key: 'Shift+Tab' },
        ]),
        focused('Tab crosses the final data row boundary forwards', cell(visibleRowCount + 1, 1), [
            { action: 'press', key: 'Tab' },
        ]),
        focused('End returns to the final cell', cell(visibleRowCount + 1, columnCount), [
            { action: 'press', key: 'End' },
        ]),
        focused('Escape focuses the existing view picker', '.collectionDocumentViewSwitcher [role="combobox"]', [
            { action: 'press', key: 'Escape' },
        ]),
        {
            kind: 'style',
            name: `TDD: ${contract} the remembered cell has no focus outline after Escape`,
            requiresGrid: role,
            selector: `${grid} [role="gridcell"][aria-selected="true"]`,
            property: 'outline-style',
            expected: 'none',
        },
        focused('Tab reentry preserves the active cell', cell(visibleRowCount + 1, columnCount), [
            { action: 'press', key: 'Tab' },
        ]),
        {
            kind: 'style',
            name: `TDD: ${contract} the focused active cell has a focus outline`,
            requiresGrid: role,
            selector: `${grid} [role="gridcell"]:focus`,
            property: 'outline-style',
            expected: 'solid',
        },
        focused(
            'Ctrl+Home returns from the last cell to the upper-left header',
            `${grid} [role="columnheader"][aria-colindex="1"]`,
            [{ action: 'press', key: 'Control+Home' }],
        ),
        focused('Shift+Tab leaves only at the upper-left header', '.collectionDocumentViewSwitcher [role="combobox"]', [
            { action: 'press', key: 'Shift+Tab' },
        ]),
        {
            kind: 'style',
            name: `TDD: ${contract} the remembered header has no focus outline after exit`,
            requiresGrid: role,
            selector: `${grid} [role="columnheader"][aria-selected="true"]`,
            property: 'outline-style',
            expected: 'none',
        },
        focused('Tab enters the remembered header', `${grid} [role="columnheader"][aria-colindex="1"]`, [
            { action: 'press', key: 'Tab' },
        ]),
        focused(
            'Escape from a header also focuses the existing view picker',
            '.collectionDocumentViewSwitcher [role="combobox"]',
            [{ action: 'press', key: 'Escape' }],
        ),
        focused('Tab reenters the header after Escape', `${grid} [role="columnheader"][aria-colindex="1"]`, [
            { action: 'press', key: 'Tab' },
        ]),
        focused(
            'Tab leaves at the last cell',
            ':not([role="grid"], [role="treegrid"], [role="grid"] *, [role="treegrid"] *)',
            [
                { action: 'press', key: 'Control+End' },
                { action: 'press', key: 'Tab' },
            ],
        ),
        {
            kind: 'attribute',
            name: `TDD: ${contract} the view picker popup handles its own Escape`,
            requiresGrid: role,
            selector: '.collectionDocumentViewSwitcher [role="combobox"]',
            attribute: 'aria-expanded',
            expected: 'false',
            steps: [
                { action: 'click', role: 'combobox', name: 'Select view type' },
                { action: 'press', key: 'Escape' },
            ],
        },
    ];
}

// These are browser user-outcome contracts, not assertions about the grid package's DOM classes.
function tableColumnCountContract(count: number): readonly ScenarioAssertion[] {
    return [
        {
            kind: 'attribute',
            name: `The grid exposes all ${count} table columns`,
            requiresGrid: 'grid',
            selector: '[role="grid"]',
            attribute: 'aria-colcount',
            expected: String(count),
        },
    ];
}

export const collectionViewContracts = {
    'mixed-types': [
        ...collectionViewFixtures['mixed-types'].tablePage.columns.flatMap(({ label }, index): ScenarioAssertion[] => {
            const column = index + 1;
            const expectation = mixedTypesExpectations[column];
            // Assertions run after readiness; finish both rows/types before advancing the header.
            const advance: ScenarioStep =
                column === 1
                    ? { action: 'focus', role: 'columnheader', name: '_id' }
                    : { action: 'press', key: 'ArrowRight' };
            return [
                ...[2, 3].map((row): ScenarioAssertion => {
                    const text = expectation?.texts?.[row - 2];
                    return {
                        kind: 'text',
                        name: `TDD: K5 BSON values retain their formatted text (${label}, row ${row - 1})`,
                        requiresGrid: 'grid',
                        selector: `[role="grid"] [role="row"][aria-rowindex="${row}"] [role="gridcell"][aria-colindex="${column}"]`,
                        includes: text === undefined ? [] : [text],
                        excludes: ['\\[object Object\\]'],
                        steps: row === 2 ? [advance] : [],
                    };
                }),
                ...(expectation?.indicator === undefined
                    ? []
                    : [
                          {
                              kind: 'text',
                              name: `TDD: K7 distinct cell type indicator ${expectation.indicator}`,
                              requiresGrid: 'grid',
                              selector: `[role="grid"] [role="row"][aria-rowindex="2"] [role="gridcell"][aria-colindex="${column}"]`,
                              includes: [expectation.indicator],
                              excludes: [],
                          } as const,
                      ]),
                ...(expectation?.numericIndicator === undefined
                    ? []
                    : [
                          {
                              kind: 'text',
                              name: `TDD: K5 numeric type ${expectation.numericIndicator} is not reduced to an ordinary number`,
                              requiresGrid: 'grid',
                              selector: `[role="grid"] [role="row"][aria-rowindex="3"] [role="gridcell"][aria-colindex="${column}"]`,
                              includes: [expectation.numericIndicator],
                              excludes: [],
                          } as const,
                      ]),
            ];
        }),
        {
            kind: 'style',
            name: 'TDD: K10 grid background follows the VS Code theme',
            requiresGrid: 'grid',
            selector: '[role="grid"]',
            property: 'background-color',
            expected: '',
        },
        {
            kind: 'style',
            name: 'TDD: K10 grid text follows the VS Code theme',
            requiresGrid: 'grid',
            selector: '[role="grid"]',
            property: 'color',
            expected: '',
        },
        {
            kind: 'attribute',
            name: 'TDD: K7 visual BSON glyph is hidden from the accessible name',
            requiresGrid: 'grid',
            selector:
                '[role="grid"] [role="row"][aria-rowindex="2"] [role="gridcell"][aria-colindex="3"] > span > span:last-child',
            attribute: 'aria-hidden',
            expected: 'true',
            steps: [
                { action: 'press', key: 'Home' },
                { action: 'press', key: 'ArrowRight' },
                { action: 'press', key: 'ArrowRight' },
            ],
        },
        {
            kind: 'attribute',
            name: 'TDD: M6 typed value introduces no extra cell Tab stop',
            requiresGrid: 'grid',
            selector:
                '[role="grid"] [role="row"][aria-rowindex="2"] [role="gridcell"][aria-colindex="3"] [tabindex]:not([tabindex="-1"])',
            attribute: 'tabindex',
            expected: null,
        },
    ],
    'missing-vs-null': [
        {
            kind: 'order',
            name: 'TDD: K6 missing, null, empty string, false and zero remain distinct',
            requiresGrid: 'grid',
            selector: '[role="grid"] [role="row"][aria-rowindex] [role="gridcell"][aria-colindex="2"]',
            texts: ['', 'null', 'Ab', 'false', '0'],
        },
        {
            kind: 'text',
            name: 'TDD: K6 missing value is blank rather than typed null or string',
            requiresGrid: 'grid',
            selector: '[role="grid"] [role="row"][aria-rowindex="2"] [role="gridcell"][aria-colindex="2"]',
            includes: [],
            excludes: ['null', 'Ab'],
        },
    ],
    heterogeneous: [
        {
            kind: 'order',
            name: 'TDD: K3 columns include fields absent from the first document',
            requiresGrid: 'grid',
            selector: '[role="grid"] [role="columnheader"]',
            texts: ['_id', 'name', 'quantity', 'details', 'tags'],
        },
        {
            kind: 'text',
            name: 'TDD: K3 heterogeneous documents remain rows',
            requiresGrid: 'grid',
            selector: '[role="grid"]',
            includes: ['Alpha', 'Beta', 'unavailable', 'null'],
            excludes: [],
        },
        {
            kind: 'focused',
            name: 'TDD: M6 arrows navigate headers',
            requiresGrid: 'grid',
            target: { role: 'columnheader', name: 'name' },
            steps: [
                { action: 'focus', role: 'columnheader', name: '_id' },
                { action: 'press', key: 'ArrowRight' },
            ],
        },
        {
            kind: 'focused',
            name: 'TDD: M6 Down enters cells and Right moves to the next cell',
            requiresGrid: 'grid',
            target: { selector: '[role="grid"] [role="row"][aria-rowindex="2"] [role="gridcell"][aria-colindex="2"]' },
            steps: [
                { action: 'press', key: 'ArrowLeft' },
                { action: 'press', key: 'ArrowDown' },
                { action: 'press', key: 'ArrowRight' },
            ],
        },
        {
            kind: 'focused',
            name: 'TDD: M6 Down moves to the next document without changing column',
            requiresGrid: 'grid',
            target: { selector: '[role="grid"] [role="row"][aria-rowindex="3"] [role="gridcell"][aria-colindex="2"]' },
            steps: [{ action: 'press', key: 'ArrowDown' }],
        },
        {
            kind: 'focused',
            name: 'TDD: M6 Up returns to the header',
            requiresGrid: 'grid',
            target: { role: 'columnheader', name: 'name' },
            steps: [
                { action: 'press', key: 'ArrowUp' },
                { action: 'press', key: 'ArrowUp' },
            ],
        },
        ...resultsGridNavigationContracts('grid', '_id', 5, 3),
    ],
    'deep-nesting': [
        {
            kind: 'order',
            name: 'TDD: M4 tree exposes Field, Value and Type columns',
            requiresGrid: 'treegrid',
            selector: '[role="treegrid"] [role="columnheader"]',
            texts: ['Field', 'Value', 'Type'],
        },
        {
            kind: 'text',
            name: 'TDD: M4 document root is labelled by its ID and starts collapsed',
            requiresGrid: 'treegrid',
            selector: '[role="treegrid"]',
            includes: ['"deep-root"', '{ 2 fields }'],
            excludes: ['profile', 'latitude'],
        },
        {
            kind: 'order',
            name: 'TDD: M4 each document has its own initially visible root',
            requiresGrid: 'treegrid',
            selector: '[role="treegrid"] [role="row"][aria-level="1"]',
            texts: ['"deep-root"', '"second-root"'],
        },
        {
            kind: 'attribute',
            name: 'TDD: M5 root exposes collapsed state and level',
            requiresGrid: 'treegrid',
            selector: '[role="treegrid"] [role="row"][aria-level="1"]',
            attribute: 'aria-expanded',
            expected: 'false',
        },
        {
            kind: 'attribute',
            name: 'TDD: M5 Right navigates without expanding a focused root',
            requiresGrid: 'treegrid',
            selector: '[role="treegrid"] [role="row"][aria-level="1"]',
            attribute: 'aria-expanded',
            expected: 'false',
            steps: [
                { action: 'focus', role: 'gridcell', name: '"deep-root"' },
                { action: 'press', key: 'ArrowRight' },
            ],
        },
        {
            kind: 'focused',
            name: 'TDD: M5 Right moves from Field to Value',
            requiresGrid: 'treegrid',
            target: {
                selector: '[role="treegrid"] [role="row"][aria-rowindex="2"] [role="gridcell"][aria-colindex="2"]',
            },
        },
        {
            kind: 'attribute',
            name: 'TDD: M5 Enter expands a focused root',
            requiresGrid: 'treegrid',
            selector: '[role="treegrid"] [role="row"][aria-level="1"]',
            attribute: 'aria-expanded',
            expected: 'true',
            steps: [
                { action: 'press', key: 'ArrowLeft' },
                { action: 'press', key: 'Enter' },
            ],
        },
        {
            kind: 'focused',
            name: 'TDD: M5 expansion keeps focus on the surviving Field cell',
            requiresGrid: 'treegrid',
            target: { role: 'gridcell', name: '"deep-root"' },
        },
        {
            kind: 'focused',
            name: 'TDD: M5 Right on an expanded Field still moves to Value',
            requiresGrid: 'treegrid',
            target: {
                selector: '[role="treegrid"] [role="row"][aria-rowindex="2"] [role="gridcell"][aria-colindex="2"]',
            },
            steps: [{ action: 'press', key: 'ArrowRight' }],
        },
        {
            kind: 'attribute',
            name: 'TDD: M5 Left at an expanded Field does not collapse the node',
            requiresGrid: 'treegrid',
            selector: '[role="treegrid"] [role="row"][aria-level="1"]',
            attribute: 'aria-expanded',
            expected: 'true',
            steps: [
                { action: 'press', key: 'ArrowLeft' },
                { action: 'press', key: 'ArrowLeft' },
            ],
        },
        {
            kind: 'focused',
            name: 'TDD: M5 Down reaches the next visible child Field',
            requiresGrid: 'treegrid',
            target: { selector: '[role="treegrid"] [role="row"][aria-level="2"] [role="gridcell"][aria-colindex="1"]' },
            steps: [{ action: 'press', key: 'ArrowDown' }],
        },
        {
            kind: 'focused',
            name: 'TDD: M5 Left at Field stays in the cell rather than focusing the row or parent',
            requiresGrid: 'treegrid',
            target: { selector: '[role="treegrid"] [role="row"][aria-level="2"] [role="gridcell"][aria-colindex="1"]' },
            steps: [{ action: 'press', key: 'ArrowLeft' }],
        },
        {
            kind: 'focused',
            name: 'TDD: M5 Down visits the next visible sibling rather than a direct child shortcut',
            requiresGrid: 'treegrid',
            target: { role: 'gridcell', name: 'profile' },
            steps: [{ action: 'press', key: 'ArrowDown' }],
        },
        {
            kind: 'focused',
            name: 'TDD: M5 Up visits the previous visible sibling rather than a direct parent shortcut',
            requiresGrid: 'treegrid',
            target: { selector: '[role="treegrid"] [role="row"][aria-level="2"] [role="gridcell"][aria-colindex="1"]' },
            steps: [{ action: 'press', key: 'ArrowUp' }],
        },
        {
            kind: 'focused',
            name: 'TDD: M5 Up reaches the preceding visible parent',
            requiresGrid: 'treegrid',
            target: { role: 'gridcell', name: '"deep-root"' },
            steps: [{ action: 'press', key: 'ArrowUp' }],
        },
        {
            kind: 'attribute',
            name: 'TDD: M5 Enter collapses the parent',
            requiresGrid: 'treegrid',
            selector: '[role="treegrid"] [role="row"][aria-level="1"]',
            attribute: 'aria-expanded',
            expected: 'false',
            steps: [{ action: 'press', key: 'Enter' }],
        },
        {
            kind: 'focused',
            name: 'TDD: M5 collapse keeps focus on the surviving Field cell',
            requiresGrid: 'treegrid',
            target: { role: 'gridcell', name: '"deep-root"' },
        },
        {
            kind: 'text',
            name: 'TDD: M4 deeply nested document fields remain browsable',
            requiresGrid: 'treegrid',
            selector: '[role="treegrid"]',
            includes: ['latitude', '47.6062', 'longitude', '-122.3321'],
            excludes: [],
            steps: [
                { action: 'press', key: 'Enter' },
                { action: 'focus', role: 'gridcell', name: 'profile' },
                { action: 'press', key: 'Enter' },
                { action: 'focus', role: 'gridcell', name: 'address' },
                { action: 'press', key: 'Enter' },
                { action: 'focus', role: 'gridcell', name: 'location' },
                { action: 'press', key: 'Enter' },
                { action: 'focus', role: 'gridcell', name: 'coordinates' },
                { action: 'press', key: 'Enter' },
            ],
        },
        {
            kind: 'text',
            name: 'TDD: M5 deep children expose the correct hierarchy level',
            requiresGrid: 'treegrid',
            selector: '[role="treegrid"] [role="row"][aria-level="6"]',
            includes: ['latitude'],
            excludes: [],
        },
        ...[
            { level: 1, indent: 0 },
            { level: 2, indent: 24 },
            { level: 6, indent: 120 },
        ].map(
            ({ level, indent }): ScenarioAssertion => ({
                kind: 'style',
                name: `Tree level ${level} reserves ${indent} px of Fluent-style indentation`,
                requiresGrid: 'treegrid',
                selector: `[role="treegrid"] [role="row"][aria-level="${level}"] [role="gridcell"][aria-colindex="1"] .treeIndent`,
                property: 'inline-size',
                expected: `${indent}px`,
            }),
        ),
        ...[
            { property: 'display', expected: 'flex' },
            { property: 'align-items', expected: 'center' },
            { property: 'cursor', expected: 'pointer' },
        ].map(
            ({ property, expected }): ScenarioAssertion => ({
                kind: 'style',
                name: `Expandable Tree Field cells use ${property}: ${expected}`,
                requiresGrid: 'treegrid',
                selector: '[role="treegrid"] [role="row"][aria-level="1"] [role="gridcell"][aria-colindex="1"]',
                property,
                expected,
            }),
        ),
        {
            kind: 'style',
            name: 'Tree field labels use Fluent main-content padding after the chevron slot',
            requiresGrid: 'treegrid',
            selector: '[role="treegrid"] .treeFieldText',
            property: 'padding-inline-start',
            expected: '2px',
        },
        {
            kind: 'style',
            name: 'Leaf Field cells retain the default cursor',
            requiresGrid: 'treegrid',
            selector: '[role="treegrid"] [role="row"][aria-level="6"] [role="gridcell"][aria-colindex="1"]',
            property: 'cursor',
            expected: 'default',
        },
        {
            kind: 'stableText',
            name: 'TDD: M5 Enter on a leaf does nothing',
            requiresGrid: 'treegrid',
            selector: '[role="treegrid"]',
            steps: [
                { action: 'focus', role: 'gridcell', name: 'latitude' },
                { action: 'press', key: 'Enter' },
            ],
        },
        {
            kind: 'focused',
            name: 'TDD: M5 leaf Enter preserves cell focus',
            requiresGrid: 'treegrid',
            target: { role: 'gridcell', name: 'latitude' },
        },
        {
            kind: 'focused',
            name: 'TDD: M5 the pointer chevron collapses and focuses its surviving Field cell',
            requiresGrid: 'treegrid',
            target: { role: 'gridcell', name: 'coordinates' },
            steps: [{ action: 'click', role: 'button', name: 'Collapse fields for coordinates' }],
        },
        {
            kind: 'attribute',
            name: 'TDD: M5 pointer collapse retains the correct expanded state',
            requiresGrid: 'treegrid',
            selector: '[role="treegrid"] [role="row"][aria-level="5"]',
            attribute: 'aria-expanded',
            expected: 'false',
        },
        {
            kind: 'text',
            name: 'TDD: M5 the pointer chevron restores the deep children',
            requiresGrid: 'treegrid',
            selector: '[role="treegrid"] [role="row"][aria-level="6"]',
            includes: ['latitude'],
            excludes: [],
            steps: [{ action: 'click', role: 'button', name: 'Expand fields for coordinates' }],
        },
        ...['false', 'true'].map(
            (expanded): ScenarioAssertion => ({
                kind: 'attribute',
                name: `Clicking the full coordinates Field cell toggles expanded state to ${expanded}`,
                requiresGrid: 'treegrid',
                selector: '[role="treegrid"] [role="row"][aria-level="5"]',
                attribute: 'aria-expanded',
                expected: expanded,
                steps: [{ action: 'click', role: 'gridcell', name: 'coordinates' }],
            }),
        ),
        {
            kind: 'focused',
            name: 'Full Field cell expansion keeps focus on its surviving cell',
            requiresGrid: 'treegrid',
            target: { role: 'gridcell', name: 'coordinates' },
        },
        // Nine visible rows: the deep chain is open; the second root remains collapsed.
        ...resultsGridNavigationContracts('treegrid', 'Field', 3, 9),
    ],
    arrays: [
        {
            kind: 'text',
            name: 'TDD: M4 tree summaries retain counts for 0, 10 and 11 elements',
            requiresGrid: 'treegrid',
            selector: '[role="treegrid"]',
            includes: ['[]', '[ 10 elements ]', '[ 11 elements ]'],
            excludes: ['ten\\[0\\]', 'eleven\\[0\\]'],
            steps: [
                { action: 'focus', role: 'gridcell', name: '"arrays-root"' },
                { action: 'press', key: 'Enter' },
            ],
        },
        {
            kind: 'text',
            name: 'TDD: M4 arrays of ten expand from the keyboard',
            requiresGrid: 'treegrid',
            selector: '[role="treegrid"]',
            includes: ['ten[0]'],
            excludes: ['eleven\\[0\\]'],
            steps: [
                { action: 'focus', role: 'gridcell', name: 'ten' },
                { action: 'press', key: 'Enter' },
            ],
        },
        {
            kind: 'text',
            name: 'TDD: M4 keyboard scrolling reaches the last child of an array of ten',
            requiresGrid: 'treegrid',
            selector: '[role="treegrid"]',
            includes: ['ten[9]'],
            excludes: ['eleven\\[0\\]'],
            waitForText: true,
            steps: [{ action: 'press', key: 'Control+End' }],
        },
        {
            kind: 'focused',
            name: 'TDD: M4 returning to the top restores focus to the over-ten array',
            requiresGrid: 'treegrid',
            target: { role: 'gridcell', name: 'eleven' },
            steps: [
                { action: 'press', key: 'Control+Home' },
                { action: 'focus', role: 'gridcell', name: 'eleven' },
            ],
        },
        {
            kind: 'text',
            name: 'TDD: M4 the top viewport is mounted before comparing over-ten array text',
            requiresGrid: 'treegrid',
            selector: '[role="treegrid"]',
            includes: ['"arrays-root"', '[ 11 elements ]'],
            excludes: ['eleven\\[0\\]'],
            waitForText: true,
        },
        {
            kind: 'stableText',
            name: 'TDD: M4 arrays over ten do not gain children',
            requiresGrid: 'treegrid',
            selector: '[role="treegrid"]',
            steps: [
                { action: 'focus', role: 'gridcell', name: 'eleven' },
                { action: 'press', key: 'Enter' },
            ],
        },
        {
            kind: 'text',
            name: 'TDD: M4 JSON view retains the existing document payload',
            requiresGrid: 'treegrid',
            selector:
                '.monaco-editor:has([role="textbox"][aria-label="JSON results view: Read-only display of query results in JSON format"])',
            includes: ['arrays-root'],
            excludes: [],
            waitForText: true,
            steps: [
                { action: 'click', role: 'combobox', name: 'Select view type' },
                { action: 'click', role: 'option', name: 'JSON View' },
            ],
        },
        {
            kind: 'text',
            name: 'JSON Collapse all folds each document at its root',
            selector: '.resultsDisplayArea .view-lines',
            includes: ['{'],
            excludes: ['arrays-root', '"ten"'],
            waitForText: true,
            steps: [{ action: 'click', role: 'button', name: 'Collapse all' }],
        },
        {
            kind: 'text',
            name: 'JSON Collapse nested fields opens roots but folds array contents',
            selector: '.resultsDisplayArea .view-lines',
            includes: ['arrays-root', '"ten"'],
            excludes: ['8,'],
            waitForText: true,
            steps: [{ action: 'click', role: 'button', name: 'Collapse nested fields' }],
        },
        {
            kind: 'text',
            name: 'JSON Expand all restores nested array contents',
            selector: '.resultsDisplayArea .view-lines',
            includes: ['arrays-root', '"ten"', '8,'],
            excludes: [],
            waitForText: true,
            steps: [{ action: 'click', role: 'button', name: 'Expand all' }],
        },
        {
            kind: 'text',
            name: 'M4 supporting switch back to Table',
            requiresGrid: undefined,
            selector: '[role="grid"]',
            includes: ['arrays-root', 'array[10]'],
            excludes: [],
            steps: [
                { action: 'click', role: 'combobox', name: 'Select view type' },
                { action: 'click', role: 'option', name: 'Table View' },
            ],
        },
        {
            kind: 'text',
            name: 'TDD: M4 Table and Tree present the same document identity',
            requiresGrid: 'grid',
            selector: '[role="grid"]',
            includes: ['arrays-root', 'array[10]'],
            excludes: [],
        },
    ],
    'page-500': [
        {
            kind: 'attribute',
            name: 'TDD: K11 the accessible grid reports the loaded 500-row page',
            requiresGrid: 'grid',
            selector: '[role="grid"]',
            attribute: 'aria-rowcount',
            expected: '501',
        },
        {
            kind: 'countAtMost',
            name: 'TDD: K11 virtualization bounds mounted rows below the full page',
            requiresGrid: 'grid',
            selector: '[role="grid"] [role="row"]',
            max: 100,
        },
        {
            kind: 'text',
            name: 'TDD: K11 keyboard scrolling reaches the last document',
            requiresGrid: 'grid',
            selector: '[role="grid"]',
            includes: ['page-499'],
            excludes: [],
            steps: [
                { action: 'focus', role: 'columnheader', name: '_id' },
                { action: 'press', key: 'ArrowDown' },
                { action: 'press', key: 'Control+End' },
            ],
        },
        {
            kind: 'countAtMost',
            name: 'TDD: K11 mounted rows stay bounded near the last document',
            requiresGrid: 'grid',
            selector: '[role="grid"] [role="row"]',
            max: 100,
        },
        ...resultsGridNavigationContracts('grid', '_id', 2, 500),
    ],
    'table-15-columns': tableColumnCountContract(15),
    'table-16-columns': tableColumnCountContract(16),
    'table-50-columns': tableColumnCountContract(50),
    'wide-table': tableColumnCountContract(256),
    'html-values': [
        {
            kind: 'text',
            name: 'TDD: K8 HTML-looking data remains literal cell text',
            requiresGrid: 'grid',
            selector: '[role="grid"]',
            includes: ['<strong>display-only text</strong> &amp; literal angle brackets < >'],
            excludes: [],
        },
        {
            kind: 'countAtMost',
            name: 'TDD: K8 data never creates HTML elements',
            requiresGrid: 'grid',
            selector: '[role="gridcell"] strong, [role="gridcell"] img, [role="gridcell"] script',
            max: 0,
        },
    ],
    empty: [
        {
            kind: 'text',
            name: 'K9 supporting empty-result announcement',
            selector: '.collectionView [role="status"][aria-live="assertive"]',
            includes: ['No results found'],
            excludes: [],
        },
        {
            kind: 'attribute',
            name: 'TDD: K9 empty results leave only the grid header',
            requiresGrid: 'grid',
            selector: '[role="grid"]',
            attribute: 'aria-rowcount',
            expected: '1',
        },
        {
            kind: 'countAtMost',
            name: 'TDD: K9 the completed empty query has no document cells',
            requiresGrid: 'grid',
            selector: '[role="grid"] [role="row"] [role="gridcell"]',
            max: 0,
        },
    ],
    'no-id': [
        {
            kind: 'attribute',
            name: 'TDD: K1 no-ID rows remain selectable for browsing',
            requiresGrid: 'grid',
            selector: '[role="grid"] [role="row"][aria-rowindex="2"]',
            attribute: 'aria-selected',
            expected: 'true',
            steps: [{ action: 'click', role: 'gridcell', name: 'Browse only' }],
        },
        ...['View selected document', 'Edit selected document', 'Delete selected document(s)'].map(
            (name): ScenarioAssertion => ({
                kind: 'attribute',
                name: `TDD: K2 no-ID selection never enables ${name}`,
                requiresGrid: 'grid',
                selector: `.collectionView :is(button,[role="button"])[aria-label="${name}"]`,
                attribute: 'disabled',
                expected: '',
            }),
        ),
        {
            kind: 'calls',
            name: 'TDD: K2 no-ID rows never become a delete target',
            requiresGrid: 'grid',
            path: 'mongoClusters.collectionView.deleteDocumentsById',
            input: [],
            count: 0,
            steps: [],
        },
        {
            kind: 'calls',
            name: 'TDD: K2 a safe row beside a no-ID row still opens the right document',
            requiresGrid: 'grid',
            path: 'mongoClusters.collectionView.viewDocumentById',
            input: '"ordinary-target"',
            count: 1,
            steps: [
                { action: 'click', role: 'gridcell', name: 'Ordinary target' },
                { action: 'click', role: 'button', name: 'View selected document' },
            ],
        },
        {
            kind: 'attribute',
            name: 'TDD: K1 a no-ID row can join an ordinary row selection',
            requiresGrid: 'grid',
            selector: '[role="grid"] [role="row"][aria-rowindex="2"]',
            attribute: 'aria-selected',
            expected: 'true',
            steps: [
                { action: 'focus', role: 'gridcell', name: 'Browse only' },
                { action: 'press', key: 'Space' },
            ],
        },
        ...['View selected document', 'Edit selected document', 'Delete selected document(s)'].map(
            (name): ScenarioAssertion => ({
                kind: 'attribute',
                name: `TDD: K2 a selection containing a no-ID row withholds ${name}`,
                requiresGrid: 'grid',
                selector: `.collectionView :is(button,[role="button"])[aria-label="${name}"]`,
                attribute: 'disabled',
                expected: '',
            }),
        ),
        {
            kind: 'calls',
            name: 'Native Copy targets the focused object cell without a document ID',
            requiresGrid: 'grid',
            path: 'mongoClusters.collectionView.copyGridCell',
            input: { view: 'table', pageId: '4bf66698-74a7-4547-ad4c-607bc11a0f73', rowIndex: 0, columnIndex: 2 },
            count: 1,
            steps: [
                { action: 'focus', role: 'gridcell', name: '{...}' },
                { action: 'press', key: 'Control+C' },
            ],
        },
        {
            kind: 'text',
            name: 'TDD: M7 Enter on a no-ID object cell steps in',
            requiresGrid: 'grid',
            selector: '[role="grid"]',
            includes: ['Nested browse-only result'],
            excludes: ['Browse only'],
            waitForText: true,
            steps: [
                { action: 'focus', role: 'gridcell', name: '{...}' },
                { action: 'press', key: 'Enter' },
            ],
        },
        {
            kind: 'focused',
            name: 'TDD: M7 keyboard step-in focuses a no-ID row',
            requiresGrid: 'grid',
            target: {
                selector: '[role="grid"] [role="row"][aria-rowindex="2"] [role="gridcell"][aria-colindex="1"]',
            },
        },
    ],
    'first-load': [],
    'step-in': [
        {
            kind: 'text',
            name: 'TDD: M1 double-click steps into the field across the whole page',
            requiresGrid: 'grid',
            selector: '[role="grid"]',
            includes: ['nested Alpha', 'heterogeneous-1', 'heterogeneous-2', 'heterogeneous-3'],
            excludes: ['Beta'],
            steps: [{ action: 'dblclick', role: 'gridcell', name: '{...}' }],
        },
        {
            kind: 'order',
            name: 'TDD: K3 nested columns come from the current object level',
            requiresGrid: 'grid',
            selector: '[role="grid"] [role="columnheader"]',
            texts: ['_id', 'nestedName', 'child'],
        },
        {
            kind: 'text',
            name: 'TDD: K4 root IDs remain visible while inspecting nested fields',
            requiresGrid: 'grid',
            selector: '[role="grid"]',
            includes: ['heterogeneous-1', 'heterogeneous-2', 'heterogeneous-3'],
            excludes: [],
        },
        {
            kind: 'calls',
            name: 'TDD: K4 nested inspection still targets the root document',
            requiresGrid: 'grid',
            path: 'mongoClusters.collectionView.viewDocumentById',
            input: '"heterogeneous-1"',
            count: 1,
            steps: [
                { action: 'click', role: 'gridcell', name: 'nested Alpha' },
                { action: 'click', role: 'button', name: 'View selected document' },
            ],
        },
        {
            kind: 'text',
            name: 'TDD: M7 Enter on an object cell steps in',
            requiresGrid: 'grid',
            selector: '[role="grid"]',
            includes: ['leaf Alpha'],
            excludes: ['nested Alpha'],
            waitForText: true,
            steps: [
                { action: 'focus', role: 'gridcell', name: '{...}' },
                { action: 'press', key: 'Enter' },
            ],
        },
        {
            kind: 'focused',
            name: "TDD: M7 keyboard step-in focuses the same row's _id cell",
            requiresGrid: 'grid',
            target: {
                selector: '[role="grid"] [role="row"][aria-rowindex="2"] [role="gridcell"][aria-colindex="1"]',
            },
        },
        {
            kind: 'focused',
            name: 'TDD: M7 arrow keys continue after keyboard step-in',
            requiresGrid: 'grid',
            target: {
                selector: '[role="grid"] [role="row"][aria-rowindex="2"] [role="gridcell"][aria-colindex="2"]',
            },
            steps: [{ action: 'press', key: 'ArrowRight' }],
        },
        {
            kind: 'attribute',
            name: 'TDD: M7 Space selects after keyboard step-in',
            requiresGrid: 'grid',
            selector: '[role="grid"] [role="row"][aria-rowindex="2"]',
            attribute: 'aria-selected',
            expected: 'true',
            steps: [{ action: 'press', key: 'Space' }],
        },
        {
            kind: 'text',
            name: 'TDD: M2 Level up returns to the parent data',
            requiresGrid: 'grid',
            selector: '[role="grid"]',
            includes: ['nested Alpha'],
            excludes: ['leaf Alpha'],
            steps: [{ action: 'click', role: 'button', name: 'Level up' }],
        },
        {
            kind: 'text',
            name: 'TDD: M2 breadcrumb jumps to an ancestor',
            requiresGrid: 'grid',
            selector: '[role="grid"]',
            includes: ['nested Alpha'],
            excludes: ['leaf Alpha'],
            steps: [
                { action: 'dblclick', role: 'gridcell', name: '{...}' },
                { action: 'click', role: 'button', name: 'details' },
            ],
        },
        {
            kind: 'text',
            name: 'TDD: M2 Root Level returns to root data',
            requiresGrid: 'grid',
            selector: '[role="grid"]',
            includes: ['Alpha', 'Beta'],
            excludes: ['nested Alpha', 'leaf Alpha'],
            steps: [{ action: 'click', role: 'button', name: 'Root Level' }],
        },
        {
            kind: 'stableText',
            name: 'TDD: M1 scalar and array cells are not step-in targets',
            requiresGrid: 'grid',
            selector: '[role="grid"]',
            steps: [
                { action: 'dblclick', role: 'gridcell', name: 'Alpha' },
                { action: 'dblclick', role: 'gridcell', name: 'array[2]' },
            ],
        },
        {
            kind: 'stableText',
            name: 'TDD: M7 Enter on a scalar does not step in',
            requiresGrid: 'grid',
            selector: '[role="grid"]',
            steps: [
                { action: 'focus', role: 'gridcell', name: 'Beta' },
                { action: 'press', key: 'Enter' },
            ],
        },
    ],
    selection: [
        {
            kind: 'order',
            name: 'WI-G2-5 supporting two selected rows before Escape',
            requiresGrid: 'grid',
            selector: '[role="grid"] [role="row"][aria-selected="true"]',
            texts: ['Alpha', 'Beta'],
            steps: [
                { action: 'focus', role: 'gridcell', name: 'Alpha' },
                { action: 'press', key: 'Space' },
                { action: 'focus', role: 'gridcell', name: 'Beta' },
                { action: 'press', key: 'Space' },
            ],
        },
        {
            kind: 'focused',
            name: 'WI-G2-5 Escape keeps the exact focused cell',
            requiresGrid: 'grid',
            target: { selector: '[role="grid"] [role="row"][aria-rowindex="3"] [role="gridcell"][aria-colindex="2"]' },
            steps: [{ action: 'press', key: 'Escape' }],
        },
        {
            kind: 'attribute',
            name: 'WI-G2-5 Escape clears all selected rows, not the active cell',
            requiresGrid: 'grid',
            selector: '[role="grid"] [role="row"][aria-selected="true"]',
            attribute: 'role',
            expected: null,
        },
        ...['View selected document', 'Edit selected document', 'Delete selected document(s)'].map(
            (name): ScenarioAssertion => ({
                kind: 'attribute',
                name: `WI-G2-5 cell Escape disables ${name}`,
                requiresGrid: 'grid',
                selector: `.collectionView :is(button,[role="button"])[aria-label="${name}"]`,
                attribute: 'disabled',
                expected: '',
            }),
        ),
        {
            kind: 'order',
            name: 'WI-G2-5 Space after clearing selects only the focused row',
            requiresGrid: 'grid',
            selector: '[role="grid"] [role="row"][aria-selected="true"]',
            texts: ['Beta'],
            steps: [{ action: 'press', key: 'Space' }],
        },
        {
            kind: 'focused',
            name: 'WI-G2-5 Escape clears the reselected row without leaving its cell',
            requiresGrid: 'grid',
            target: { selector: '[role="grid"] [role="row"][aria-rowindex="3"] [role="gridcell"][aria-colindex="2"]' },
            steps: [{ action: 'press', key: 'Escape' }],
        },
        {
            kind: 'attribute',
            name: 'WI-G2-5 Escape also clears a single selected row',
            requiresGrid: 'grid',
            selector: '[role="grid"] [role="row"][aria-selected="true"]',
            attribute: 'role',
            expected: null,
        },
        {
            kind: 'focused',
            name: 'WI-G2-5 a distinct Escape with no selection returns to the view picker',
            requiresGrid: 'grid',
            target: { selector: '.collectionDocumentViewSwitcher [role="combobox"]' },
            steps: [{ action: 'press', key: 'Escape' }],
        },
        {
            kind: 'focused',
            name: 'WI-G2-5 Escape clears selection while keeping the exact focused header',
            requiresGrid: 'grid',
            target: { selector: '[role="grid"] [role="columnheader"][aria-colindex="1"]' },
            steps: [
                { action: 'focus', role: 'gridcell', name: 'Alpha' },
                { action: 'press', key: 'Space' },
                { action: 'focus', role: 'columnheader', name: '_id' },
                { action: 'press', key: 'Escape' },
            ],
        },
        {
            kind: 'attribute',
            name: 'WI-G2-5 header Escape clears all selected rows',
            requiresGrid: 'grid',
            selector: '[role="grid"] [role="row"][aria-selected="true"]',
            attribute: 'role',
            expected: null,
        },
        {
            kind: 'focused',
            name: 'WI-G2-5 a distinct header Escape with no selection returns to the view picker',
            requiresGrid: 'grid',
            target: { selector: '.collectionDocumentViewSwitcher [role="combobox"]' },
            steps: [{ action: 'press', key: 'Escape' }],
        },
        ...['View selected document', 'Edit selected document', 'Delete selected document(s)'].map(
            (name): ScenarioAssertion => ({
                kind: 'attribute',
                name: `TDD: K1 no selection disables ${name}`,
                requiresGrid: 'grid',
                selector: `.collectionView :is(button,[role="button"])[aria-label="${name}"]`,
                attribute: 'disabled',
                expected: '',
            }),
        ),
        {
            kind: 'attribute',
            name: 'TDD: K1 one clicked row is selected, not treated as none',
            requiresGrid: 'grid',
            selector: '[role="grid"] [role="row"][aria-rowindex="2"]',
            attribute: 'aria-selected',
            expected: 'true',
            steps: [{ action: 'click', role: 'gridcell', name: 'Alpha' }],
        },
        {
            kind: 'calls',
            name: 'TDD: K1 exactly one selected document can be viewed',
            requiresGrid: 'grid',
            path: 'mongoClusters.collectionView.viewDocumentById',
            input: '"heterogeneous-1"',
            count: 1,
            steps: [{ action: 'click', role: 'button', name: 'View selected document' }],
        },
        {
            kind: 'calls',
            name: 'TDD: K1 exactly one selected document can be edited',
            requiresGrid: 'grid',
            path: 'mongoClusters.collectionView.editDocumentById',
            input: '"heterogeneous-1"',
            count: 1,
            steps: [{ action: 'click', role: 'button', name: 'Edit selected document' }],
        },
        {
            kind: 'order',
            name: 'TDD: K1 Space adds a document to the selection',
            requiresGrid: 'grid',
            selector: '[role="grid"] [role="row"][aria-selected="true"]',
            texts: ['Alpha', 'Beta'],
            steps: [
                { action: 'focus', role: 'gridcell', name: 'Beta' },
                { action: 'press', key: 'Space' },
            ],
        },
        ...['View selected document', 'Edit selected document'].map(
            (name): ScenarioAssertion => ({
                kind: 'attribute',
                name: `TDD: K1 multiple rows disable ${name}`,
                requiresGrid: 'grid',
                selector: `.collectionView :is(button,[role="button"])[aria-label="${name}"]`,
                attribute: 'disabled',
                expected: '',
            }),
        ),
        {
            kind: 'order',
            name: 'TDD: K1 arrow focus does not change the selected documents',
            requiresGrid: 'grid',
            selector: '[role="grid"] [role="row"][aria-selected="true"]',
            texts: ['Alpha', 'Beta'],
            steps: [{ action: 'press', key: 'ArrowDown' }],
        },
        {
            kind: 'order',
            name: 'TDD: K1 Shift+Space extends the keyboard selection',
            requiresGrid: 'grid',
            selector: '[role="grid"] [role="row"][aria-selected="true"]',
            texts: ['Alpha', 'Beta', 'heterogeneous-3'],
            steps: [{ action: 'press', key: 'Shift+Space' }],
        },
        {
            kind: 'calls',
            name: 'TDD: K2 multi-delete sends canonical IDs, never row positions',
            requiresGrid: 'grid',
            path: 'mongoClusters.collectionView.deleteDocumentsById',
            input: ['"heterogeneous-1"', '"heterogeneous-2"', '"heterogeneous-3"'],
            count: 1,
            steps: [{ action: 'click', role: 'button', name: 'Delete selected document(s)' }],
        },
        {
            kind: 'text',
            name: 'TDD: K2 acknowledged deletion removes the deleted rows locally',
            requiresGrid: 'grid',
            selector: '[role="grid"]',
            includes: [],
            excludes: ['heterogeneous-[123]', 'Alpha', 'Beta'],
            waitForText: true,
        },
        {
            kind: 'attribute',
            name: 'TDD: K2 acknowledged deletion clears selection',
            requiresGrid: 'grid',
            selector: '[role="grid"] [role="row"][aria-selected="true"]',
            attribute: 'role',
            expected: null,
        },
        {
            kind: 'attribute',
            name: 'TDD: K1 no remaining selection disables Delete',
            requiresGrid: 'grid',
            selector: '.collectionView :is(button,[role="button"])[aria-label="Delete selected document(s)"]',
            attribute: 'disabled',
            expected: '',
        },
    ],
    identity: [
        {
            kind: 'stableText',
            name: 'TDD: M1 object-valued root IDs are not step-in targets',
            requiresGrid: 'grid',
            selector: '[role="grid"]',
            steps: [{ action: 'dblclick', role: 'gridcell', name: '{...}' }],
        },
        {
            kind: 'stableText',
            name: 'TDD: M7 Enter on an object-valued root ID does not step in',
            requiresGrid: 'grid',
            selector: '[role="grid"]',
            steps: [
                { action: 'focus', role: 'gridcell', name: '{...}' },
                { action: 'press', key: 'Enter' },
            ],
        },
        {
            kind: 'calls',
            name: 'TDD: K2 null is a valid canonical ID for View',
            requiresGrid: 'grid',
            path: 'mongoClusters.collectionView.viewDocumentById',
            input: 'null',
            count: 1,
            steps: [
                { action: 'click', role: 'gridcell', name: 'Null ID' },
                { action: 'click', role: 'button', name: 'View selected document' },
            ],
        },
        {
            kind: 'calls',
            name: 'TDD: K2 zero is a valid canonical ID for Edit',
            requiresGrid: 'grid',
            path: 'mongoClusters.collectionView.editDocumentById',
            input: '{"$numberInt":"0"}',
            count: 1,
            steps: [
                { action: 'click', role: 'gridcell', name: 'Zero ID' },
                { action: 'click', role: 'button', name: 'Edit selected document' },
            ],
        },
        {
            kind: 'calls',
            name: 'TDD: K2 false, empty-string and composite IDs stay canonical for Delete',
            requiresGrid: 'grid',
            path: 'mongoClusters.collectionView.deleteDocumentsById',
            input: ['false', '""', '{"tenant":{"$numberInt":"1"}}'],
            count: 1,
            steps: [
                { action: 'click', role: 'gridcell', name: 'False ID' },
                { action: 'focus', role: 'gridcell', name: 'Empty ID' },
                { action: 'press', key: 'Space' },
                { action: 'focus', role: 'gridcell', name: 'Composite ID' },
                { action: 'press', key: 'Space' },
                { action: 'click', role: 'button', name: 'Delete selected document(s)' },
            ],
        },
    ],
    'late-delete': [
        {
            kind: 'calls',
            name: 'TDD: K2 delete starts against the originally selected ID',
            requiresGrid: 'grid',
            path: 'mongoClusters.collectionView.deleteDocumentsById',
            input: ['"heterogeneous-1"'],
            count: 1,
            steps: [
                { action: 'click', role: 'gridcell', name: 'Alpha' },
                { action: 'click', role: 'button', name: 'Delete selected document(s)' },
            ],
        },
        {
            kind: 'text',
            name: 'TDD: K2 late delete acknowledgement preserves the newer selection',
            requiresGrid: 'grid',
            selector: '[role="grid"] [role="row"][aria-selected="true"]',
            includes: ['Beta', 'heterogeneous-2'],
            excludes: ['Alpha'],
            steps: [
                { action: 'click', role: 'gridcell', name: 'Beta' },
                { action: 'releaseReply', tag: 'delete-alpha' },
            ],
        },
        {
            kind: 'text',
            name: 'TDD: K2 late acknowledgement removes only the requested document',
            requiresGrid: 'grid',
            selector: '[role="grid"]',
            includes: ['Beta', 'heterogeneous-3'],
            excludes: ['Alpha', 'heterogeneous-1'],
        },
        {
            kind: 'calls',
            name: 'TDD: K2 the preserved selection still opens the newer document',
            requiresGrid: 'grid',
            path: 'mongoClusters.collectionView.viewDocumentById',
            input: '"heterogeneous-2"',
            count: 1,
            steps: [{ action: 'click', role: 'button', name: 'View selected document' }],
        },
    ],
    'late-query': [
        {
            kind: 'text',
            name: "TDD: K2 late nested data cannot replace a newer query's results",
            requiresGrid: 'grid',
            selector: '[role="grid"]',
            includes: ['Alpha', 'Beta'],
            excludes: ['nested Alpha'],
            waitForText: true,
            steps: [
                { action: 'dblclick', role: 'gridcell', name: '{...}' },
                { action: 'click', role: 'button', name: 'Find Query: execute the current editor values' },
                { action: 'releaseReply', tag: 'old-details' },
            ],
        },
        {
            kind: 'text',
            name: 'TDD: K2 an old nested request can remain pending while returning to Root',
            requiresGrid: 'grid',
            selector: '[aria-label="Document field path"]',
            includes: ['details'],
            excludes: [],
            steps: [{ action: 'dblclick', role: 'gridcell', name: '{...}' }],
        },
        {
            kind: 'text',
            name: 'TDD: K2 late same-panel data cannot replace current root results',
            requiresGrid: 'grid',
            selector: '[role="grid"]',
            includes: ['Alpha', 'Beta'],
            excludes: ['nested Alpha'],
            steps: [
                { action: 'click', role: 'button', name: 'Root Level' },
                { action: 'click', role: 'gridcell', name: 'Beta' },
                { action: 'releaseReply', tag: 'old-details' },
            ],
        },
        {
            kind: 'calls',
            name: 'TDD: K2 late same-panel data cannot retarget the newer selection',
            requiresGrid: 'grid',
            path: 'mongoClusters.collectionView.viewDocumentById',
            input: '"heterogeneous-2"',
            count: 1,
            steps: [{ action: 'click', role: 'button', name: 'View selected document' }],
        },
        {
            kind: 'focused',
            name: 'TDD: M7 late keyboard step-in does not steal focus from the view picker',
            requiresGrid: 'grid',
            target: { selector: '.collectionDocumentViewSwitcher [role="combobox"]' },
            steps: [
                { action: 'focus', role: 'gridcell', name: '{...}' },
                { action: 'press', key: 'Enter' },
                { action: 'focus', role: 'combobox', name: 'Select view type' },
                { action: 'releaseReply', tag: 'old-details' },
            ],
        },
    ],
    'loading-to-results': [
        {
            kind: 'attribute',
            name: 'K9 supporting first-load shell shows loading content',
            selector: '[aria-label="Loading Content"]',
            attribute: 'aria-label',
            expected: 'Loading Content',
        },
        {
            kind: 'calls',
            name: 'K9 supporting first-load request was observed before release',
            path: 'mongoClusters.collectionView.runFindQuery',
            count: 1,
            steps: [],
            input: {
                filter: '{  }',
                project: '{  }',
                sort: '{  }',
                skip: 0,
                limit: 0,
                pageNumber: 1,
                pageSize: 50,
                executionIntent: 'pagination',
            },
        },
        {
            kind: 'calls',
            name: 'K9 supporting first-load request releases without a clock delay',
            path: 'mongoClusters.collectionView.getCurrentPageAsTable',
            input: [],
            count: 1,
            steps: [{ action: 'releaseReply', tag: 'initial-results' }],
        },
        {
            kind: 'text',
            name: 'TDD: K9 loading resolves to browsable document rows',
            requiresGrid: 'grid',
            selector: '[role="grid"]',
            includes: ['Alpha', 'Beta'],
            excludes: [],
        },
    ],
    paging: [
        {
            kind: 'text',
            name: 'TDD: M3 Next shows page two with loaded document rows',
            requiresGrid: 'grid',
            selector: '.collectionView',
            includes: ['Page 2', 'Alpha', 'Beta'],
            excludes: [],
            steps: [
                { action: 'click', role: 'gridcell', name: 'Alpha' },
                { action: 'click', role: 'button', name: 'Go to next page' },
            ],
        },
        {
            kind: 'attribute',
            name: 'TDD: K2 paging clears the old row selection',
            requiresGrid: 'grid',
            selector: '[role="grid"] [role="row"][aria-selected="true"]',
            attribute: 'role',
            expected: null,
        },
        {
            kind: 'text',
            name: 'TDD: M3 Previous returns to page one',
            requiresGrid: 'grid',
            selector: '.collectionView',
            includes: ['Page 1', 'Alpha'],
            excludes: [],
            steps: [{ action: 'click', role: 'button', name: 'Go to previous page' }],
        },
        {
            kind: 'text',
            name: 'TDD: M3 First returns to page one',
            requiresGrid: 'grid',
            selector: '.collectionView',
            includes: ['Page 1', 'Alpha'],
            excludes: [],
            steps: [
                { action: 'click', role: 'button', name: 'Go to next page' },
                { action: 'click', role: 'button', name: 'Go to start' },
            ],
        },
        ...['50', '100', '500', '10'].flatMap((size): ScenarioAssertion[] => [
            {
                kind: 'text',
                name: `TDD: M3 page size ${size} retains loaded rows and resets page one`,
                requiresGrid: 'grid',
                selector: '.collectionView',
                includes: ['Page 1', 'Alpha', 'Beta'],
                excludes: [],
                steps: [
                    { action: 'click', role: 'button', name: 'Go to next page' },
                    { action: 'click', role: 'combobox', name: 'Change page size' },
                    { action: 'click', role: 'option', name: size },
                ],
            },
            {
                kind: 'text',
                name: `TDD: M3 page size ${size} is shown as the current choice`,
                requiresGrid: 'grid',
                selector: '[role="combobox"][aria-label="Change page size"]',
                includes: [size],
                excludes: ['10', '50', '100', '500']
                    .filter((other): boolean => other !== size)
                    .map((other): string => `^${other}$`),
            },
        ]),
        {
            kind: 'text',
            name: 'TDD: M3 a new find query returns to page one with browsable results',
            requiresGrid: 'grid',
            selector: '.collectionView',
            includes: ['Page 1', 'Alpha'],
            excludes: [],
            steps: [
                { action: 'click', role: 'button', name: 'Go to next page' },
                { action: 'click', role: 'button', name: 'Find Query: execute the current editor values' },
            ],
        },
        {
            kind: 'attribute',
            name: 'TDD: K2 refresh clears old selection instead of retargeting it',
            requiresGrid: 'grid',
            selector: '[role="grid"] [role="row"][aria-selected="true"]',
            attribute: 'role',
            expected: null,
            steps: [
                { action: 'click', role: 'gridcell', name: 'Alpha' },
                { action: 'click', role: 'button', name: 'Refresh: Rerun the last executed query' },
            ],
        },
        {
            kind: 'attribute',
            name: 'TDD: K2 view switching clears invisible table selection',
            requiresGrid: 'grid',
            selector: '[role="grid"] [role="row"][aria-selected="true"]',
            attribute: 'role',
            expected: null,
            steps: [
                { action: 'click', role: 'gridcell', name: 'Alpha' },
                { action: 'click', role: 'combobox', name: 'Select view type' },
                { action: 'click', role: 'option', name: 'Tree View' },
                { action: 'click', role: 'combobox', name: 'Select view type' },
                { action: 'click', role: 'option', name: 'Table View' },
            ],
        },
    ],
} satisfies Record<keyof typeof collectionViewFixtures, readonly ScenarioAssertion[]>;

const readyDocker = base.rpc['localQuickStart.getDockerStatus'].results[0];
const completedStages = [
    { stage: 'checking', status: 'done', dockerReadiness: readyDocker.readiness },
    { stage: 'pulling', status: 'done' },
    { stage: 'creating', status: 'done' },
    { stage: 'starting', status: 'done' },
] as const;

const detailedStages = [
    {
        stage: 'checking',
        status: 'done',
        dockerReadiness: readyDocker.readiness,
        facts: { kind: 'checking', port: 10260, portFree: true },
    },
    {
        stage: 'pulling',
        status: 'done',
        facts: {
            kind: 'pulling',
            imageRef: 'ghcr.io/documentdb/documentdb-local:latest',
            imageOrigin: 'default',
            result: 'updated',
            imageId: 'sha256:4a341daca1234567890123456789012345678901234567890123456789012345',
            previousImageId: 'sha256:5b451daca1234567890123456789012345678901234567890123456789012345',
            digest: 'sha256:4a341daca1234567890123456789012345678901234567890123456789012345',
            imageVersion: '1.0.0',
            createdAtMs: 1790884800000,
        },
    },
    {
        stage: 'creating',
        status: 'done',
        facts: {
            kind: 'creating',
            containerName: 'vscode-documentdb-local',
            containerId: 'sha256:123456789abc123456789abc123456789abc123456789abc123456789abc1234',
            hostPort: 10260,
            containerPort: 10260,
            volumeName: 'vscode-documentdb-local-data',
            dataPath: '/data/documentdb',
            volume: 'new',
            username: 'documentdb',
        },
    },
    {
        stage: 'starting',
        status: 'done',
        facts: {
            kind: 'starting',
            running: true,
            startedAtMs: 1790884800000,
            boundPort: 10260,
            boundPortReported: true,
        },
    },
    {
        stage: 'waiting',
        status: 'done',
        facts: {
            kind: 'waiting',
            port: 10260,
            attempts: 2,
            maxWireVersion: 21,
            sampleData: 'loaded',
            displayName: 'DocumentDB Local',
        },
    },
    { stage: 'done', status: 'done', message: { key: 'instanceRunning', port: 10260 }, boundPort: 10260 },
] as const satisfies readonly StageEvent[];

const quickStartRows = [
    'Checking container engine',
    'Preparing image',
    'Creating container',
    'Starting container',
    'Waiting for DocumentDB to accept connections',
] as const;

const privateDetails = [
    'fixture-password',
    'mongodb(?:\\+srv)?://',
    'DOCUMENTDB_PASSWORD',
    'DOCUMENTDB_USAGE_TELEMETRY',
];
const checkingNotes = [
    'The docker command was located and run',
    'The daemon answered, so everything below',
    'The operating system and CPU architecture the daemon',
    'Where VS Code is running the extension',
    'The container is created here, so localhost',
    'Inferred from the Docker application',
];

const missingReadiness = {
    outcome: 'diagnosed',
    environment: 'windows',
    endpointKind: 'namedPipe',
    endpointSource: 'platformDefault',
    provider: 'unknown',
    providerEvidence: 'none',
    executionTarget: 'local',
    failureKind: 'cliMissing',
    checkedAtMs: 1791199200000,
    cliInstalled: false,
    cliOnPath: { docker: false, podman: false },
    arch: 'x64',
    platformSupported: true,
    canContinueAnyway: false,
    daemonReachable: false,
} as const satisfies QuickStartOutputs['getDockerStatus']['readiness'];

const stoppedPodmanMachine = {
    ...readyDocker.readiness,
    outcome: 'diagnosed',
    canContinueAnyway: false,
    failureKind: 'daemonUnavailable',
    daemonReachable: false,
    environment: 'macos',
    cli: 'podman',
    engine: 'podman',
    engineEvidence: 'selectedCli',
    provider: 'podman',
    providerEvidence: 'none',
    startAction: 'startPodmanMachine',
    podmanMachine: { kind: 'stopped', name: 'documentdb-dev' },
} as const satisfies QuickStartOutputs['getDockerStatus']['readiness'];
const startingPodmanMachine = {
    ...stoppedPodmanMachine,
    failureKind: 'daemonStarting',
    startAction: undefined,
    podmanMachine: { kind: 'starting', name: 'documentdb-dev' },
} as const satisfies QuickStartOutputs['getDockerStatus']['readiness'];
const readyPodmanMachine = {
    ...readyDocker.readiness,
    environment: 'macos',
    cli: 'podman',
    engine: 'podman',
    engineEvidence: 'selectedCli',
    provider: 'podman',
    providerEvidence: 'liveDaemon',
    cliVersion: '6.0.2',
} as const satisfies QuickStartOutputs['getDockerStatus']['readiness'];
const linuxPodmanSocketDown = {
    ...stoppedPodmanMachine,
    environment: 'linux',
    startAction: undefined,
    podmanMachine: undefined,
    podmanTarget: { kind: 'userSocket' },
    recoveryCommand: {
        id: 'linuxStartPodmanSocket',
        commandLine: 'systemctl --user start podman.socket',
        requiresElevation: false,
    },
} as const satisfies QuickStartOutputs['getDockerStatus']['readiness'];
const wslWindowsPodmanMachineDown = {
    ...linuxPodmanSocketDown,
    environment: 'wsl',
    podmanTarget: { kind: 'windowsMachineFromWsl', name: 'podman-machine-default' },
    recoveryCommand: {
        id: 'podmanMachineStartOnWindows',
        machineName: 'podman-machine-default',
        commandLine: 'podman machine start podman-machine-default',
        requiresElevation: false,
    },
} as const satisfies QuickStartOutputs['getDockerStatus']['readiness'];
const remotePodmanConnectionDown = {
    ...linuxPodmanSocketDown,
    failureKind: 'endpointUnreachable',
    podmanTarget: { kind: 'remote' },
    recoveryCommand: undefined,
} as const satisfies QuickStartOutputs['getDockerStatus']['readiness'];
const linuxPodmanUnreachable = {
    ...linuxPodmanSocketDown,
    podmanTarget: { kind: 'local' },
    recoveryCommand: undefined,
} as const satisfies QuickStartOutputs['getDockerStatus']['readiness'];

function dockerMissing(
    readiness: QuickStartOutputs['getDockerStatus']['readiness'],
    label: string,
    url: string,
): Scenario<'localQuickStart'> {
    return {
        config: base.config,
        rpc: {
            ...base.rpc,
            'localQuickStart.getDockerStatus': { type: 'query', results: [{ ...readyDocker, readiness }] },
            'localQuickStart.startQuickStart': {
                type: 'subscription',
                results: [
                    {
                        stage: 'checking',
                        status: 'error',
                        message: { key: 'dockerCliMissing' },
                        dockerReadiness: readiness,
                    },
                ],
            },
            'common.openUrl': { type: 'mutation', results: [true] },
        } as const satisfies TypedRpcFixtures,
        steps: setupSteps,
        readiness: {
            content: ['Checking container engine', 'Docker or Podman CLI not found', 'Retry setup', label],
            selectors: ['[role="button"], button'],
            noProgressbar: true,
        },
        assertions: [
            {
                kind: 'text',
                name: 'The failure remains visible without the old accordion',
                selector: 'body',
                includes: ['Docker or Podman CLI not found', 'Retry setup', label],
                excludes: ['What the Docker check found'],
            },
            {
                kind: 'attribute',
                name: 'The checking Details starts collapsed',
                selector: '[aria-label="Details for Checking container engine"]',
                attribute: 'aria-expanded',
                expected: 'false',
            },
            {
                kind: 'attribute',
                name: 'The checking Details expands',
                selector: '[aria-label="Details for Checking container engine"]',
                attribute: 'aria-expanded',
                expected: 'true',
                steps: [{ action: 'click', role: 'button', name: 'Details for Checking container engine' }],
            },
            {
                kind: 'text',
                name: 'The checking Details contains evidence rather than the recovery actions',
                selector: '[aria-label="Setup progress"] [role="listitem"]:nth-child(1) [role="region"]',
                includes: [
                    'Check result',
                    'A specific problem was identified',
                    'Docker CLI',
                    'Podman CLI',
                    'Not found',
                ],
                excludes: [label, ...privateDetails, ...checkingNotes, 'no further probe could run'],
            },
            {
                kind: 'calls',
                name: `${label} opens the platform install guide exactly once`,
                path: 'common.openUrl',
                input: { url },
                count: 1,
                steps: [{ action: 'click', role: 'button', name: label }],
            },
        ],
    };
}

const diagnostics = fixtures.connectionDiagnostics;

/** `id` values in `src/documentdb/auth/entraErrors/entraErrorRules.ts`; a test keeps the two in step. */
export const diagnosticsEntraRuleIds = [
    'firstPartyPreauthorization',
    'resourceNotInTenant',
    'invalidResource',
    'accountNotInTenant',
    'applicationNotInDirectory',
    'tenantNotFound',
    'crossCloudNotAllowed',
    'conditionalAccess',
    'additionalVerification',
    'brokerOpaque',
    'oidcHostNotAllowed',
    'unknownAadsts',
] as const;

/**
 * What the panel never shows (design 5.2): finding codes, AADSTS codes, URLs and Entra rule IDs; and
 * the names of Node.js's DNS libraries (decision 0041).
 */
export const diagnosticsForbiddenText = [
    '\\b(?:env|cs|srv|dns|tcp|tls|hello|auth|access|check|prepare)\\.[a-z][a-z]+\\b',
    'AADSTS',
    'http',
    `\\b(?:${diagnosticsEntraRuleIds.join('|')})\\b`,
    '\\bc[-_]?ares\\b',
    'getaddrinfo',
] as const;

const firewallSentence =
    'A firewall or IP allowlist may be blocking this connection. Check access from the computer or remote host where these checks ran, including VPN and network rules.';
const supportLine = 'Contacting support? Use Share report at the bottom of the page to copy or save the report.';
/** A successful connection's card when rows need attention (decision 0041, review R6). */
const attentionLine = 'The connection works, but these checks need attention:';
const detailsPointer = 'Select Details on a row to see why and what to do.';
/** What the card no longer repeats from the rows' Details (decision 0041). */
const serverFacts = ['Ping', '0.107.0', 'API 7'];
const reportIdentifiersShown =
    'The report will include host and identity details. Hide identifiers in the report. Review the report before sharing.';
const reportIdentifiersHidden =
    'The report will replace host and identity details with placeholders. Show identifiers in the report. Review the report before sharing.';
/** The share warning `common.confirm` shows before Copy or Save with identifiers (decision 0040). */
function shareWarning(confirmLabel: 'Copy report' | 'Save report'): {
    message: string;
    detail: string;
    confirmLabel: string;
    severity: 'warning';
} {
    return {
        message: 'This report includes host and identity details.',
        detail: 'Host names, addresses and the username are not hidden. To hide them, cancel, select Hide identifiers in the report, and then share again.',
        confirmLabel,
        severity: 'warning',
    };
}

/**
 * Where the list starts, in px from the top of the document, in every connection diagnostics scenario. Only the
 * static header and connection section heading are above it, so neither the run's progress nor the
 * result card below may move it.
 */
export const diagnosticsListTop = 197;

/** A row's title: the first line of its text column (`StatusListItem`: icon, then text column). */
const diagnosticsRowTitle = ':scope > div > :first-child';

/** What holds for the header and the list in every connection diagnostics state, with or without a result card. */
const diagnosticsListLayout = [
    {
        kind: 'text',
        name: 'The wizard-style header names the task',
        selector: 'h1',
        includes: ['Connection Diagnostics'],
        excludes: [],
    },
    {
        kind: 'text',
        name: 'The header describes the task without the connection or live run status',
        selector: 'h1 + div',
        includes: ['Check a connection step by step and review the results.'],
        excludes: [literal(diagnostics.config.connectionName), 'Elapsed', 'Checked', 'cancelled'],
    },
    {
        kind: 'text',
        name: 'The content heading names the connection being checked',
        selector: 'main h2',
        includes: [diagnostics.config.connectionName],
        excludes: [],
    },
    {
        kind: 'below',
        name: 'The connection heading renders above the checks',
        above: 'main h2',
        below: '#connectivity-checks',
    },
    {
        kind: 'below',
        name: 'The header renders above the list',
        above: 'h1',
        below: '#connectivity-checks',
    },
    {
        kind: 'order',
        name: 'The eight row labels are present in order',
        selector: '#connectivity-checks [role="listitem"]',
        texts: diagnosticsRowLabels,
    },
    {
        kind: 'rowHeights',
        name: 'Pending, active, settled and skipped rows, with or without a collapsed Details toggle, are one height',
        list: '#connectivity-checks',
        selector: '#connectivity-checks [role="listitem"]',
        count: diagnosticsRowLabels.length,
        tolerance: 1,
    },
    {
        kind: 'top',
        name: 'The list starts at the same offset in every state',
        selector: '#connectivity-checks',
        top: diagnosticsListTop,
    },
    {
        kind: 'inside',
        name: 'Each Details toggle sits on its own row, on the evidence line under the row title',
        container: '#connectivity-checks [role="listitem"]',
        inner: 'button[aria-expanded]',
        minimum: 1,
        under: diagnosticsRowTitle,
    },
    {
        kind: 'text',
        name: 'No internal codes, DNS library name, absolute checked time or elapsed counter is rendered',
        selector: 'body',
        includes: [],
        excludes: [...diagnosticsForbiddenText, 'Elapsed', 'Checked at'],
    },
] as const satisfies readonly ScenarioAssertion[];

const diagnosticsLayout = [
    ...diagnosticsListLayout,
    {
        kind: 'below',
        name: 'The result card renders below the list',
        above: '#connectivity-checks',
        below: '#connectivity-result',
    },
] as const satisfies readonly ScenarioAssertion[];

const checkedStatus = {
    kind: 'text',
    name: 'The completed run uses relative last-checked wording',
    selector: 'main',
    includes: ['Checked '],
    excludes: [
        'Checked at',
        'Elapsed',
        'Checked (?!(?:a few seconds|less than a minute|1 minute|[0-9]+ minutes|1 hour|[0-9]+ hours) ago|on )',
    ],
} as const satisfies ScenarioAssertion;

function literal(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The card contains `includes` and none of `absent`, both plain text. */
function cardText(includes: readonly string[], absent: readonly string[] = []): ScenarioAssertion {
    return {
        kind: 'text',
        name: 'The result card says what happened and what to do next',
        selector: '#connectivity-result',
        includes,
        excludes: absent.map(literal),
    };
}

type DiagnosticsEnd =
    | {
          readonly type: 'finished';
          readonly result: DiagnosticsCard;
          readonly rows: DiagnosticsRow[];
          readonly coverage?: Extract<DiagnosticsRunUpdate, { type: 'finished' }>['coverage'];
      }
    | { readonly type: 'cancelled'; readonly shown: DiagnosticsRow[] };

function diagnosticsRun(runId: string, final: DiagnosticsEnd): DiagnosticsRunUpdate[] {
    const started: DiagnosticsRunUpdate = {
        type: 'started',
        runId,
        startedAt: diagnosticsStartedAt,
        rows: diagnosticsPendingRows,
    };
    if (final.type === 'cancelled') {
        return [started, { type: 'rows', runId, rows: final.shown }, { type: 'cancelled', runId, rows: final.shown }];
    }
    return [
        started,
        {
            type: 'finished',
            runId,
            finishedAt: diagnosticsStartedAt + 4000,
            rows: final.rows,
            outcome: final.result.outcome,
            result: final.result,
            coverage: final.coverage ?? diagnosticsFullCoverage,
        },
    ];
}

function withRows(replacements: DiagnosticsRow[]): DiagnosticsRow[] {
    return diagnosticsConnectedRows.map(
        (row): DiagnosticsRow => replacements.find((replacement): boolean => replacement.id === row.id) ?? row,
    );
}

/**
 * For a scenario whose `rows` have an evidence line too long to share one line with its Details toggle
 * (WI-19): the line wraps around the toggle like a word, so only the other rows must share one height.
 */
function withWrappedEvidence(
    scenario: Scenario<'connectionDiagnostics'>,
    rows: readonly DiagnosticsRow['id'][],
): Scenario<'connectionDiagnostics'> {
    return {
        ...scenario,
        assertions: (scenario.assertions ?? []).map(
            (assertion): ScenarioAssertion =>
                assertion.kind === 'rowHeights'
                    ? {
                          ...assertion,
                          name: `Rows other than ${rows.map(rowLabel).join(', ')} are one height; a long evidence line wraps around its Details toggle`,
                          selector: `${assertion.selector}${rows.map((id): string => `:not(#connectivity-checks-${id})`).join('')}`,
                          count: assertion.count - rows.length,
                      }
                    : assertion,
        ),
    };
}

function diagnosticsScenario(
    updates: DiagnosticsRunUpdate[],
    content: readonly string[],
    extra: Pick<Scenario<'connectionDiagnostics'>, 'steps' | 'assertions'> = {},
): Scenario<'connectionDiagnostics'> {
    return {
        config: diagnostics.config,
        rpc: { ...diagnostics.rpc, 'connectionDiagnostics.run': { type: 'subscription', results: updates } },
        steps: extra.steps,
        readiness: {
            content: [...diagnosticsRowLabels, ...content],
            selectors: ['#connectivity-result'],
            noProgressbar: true,
        },
        assertions: [
            ...diagnosticsLayout,
            ...(updates.at(-1)?.type === 'finished' ? [checkedStatus] : []),
            ...(extra.assertions ?? []),
        ],
    };
}

/** A finished run whose card must contain `card`; the readiness content waits for the evidence lines. */
function finishedScenario(
    runId: string,
    rows: DiagnosticsRow[],
    result: DiagnosticsCard,
    evidence: readonly string[],
    card: readonly string[],
    cardExcludes: readonly string[] = [],
): Scenario<'connectionDiagnostics'> {
    return diagnosticsScenario(diagnosticsRun(runId, { type: 'finished', result, rows }), [...evidence, ...card], {
        assertions: [cardText(card, cardExcludes)],
    });
}

const notChecked = (
    id: DiagnosticsRow['id'],
    becauseRow: DiagnosticsRow['id'],
    reason: 'dependencyFailed' | 'dependencySkipped' = 'dependencyFailed',
): DiagnosticsRow => ({ id, status: 'skipped', segments: [{ kind: 'notChecked', reason, becauseRow }] });
const notStartedInTime = (id: DiagnosticsRow['id']): DiagnosticsRow => ({
    id,
    status: 'skipped',
    segments: [{ kind: 'notChecked', reason: 'runTimeoutExceeded' }],
});
const dnsFailureRun = diagnosticsRun('stage0-run-dns', {
    type: 'finished',
    result: diagnosticsCard('failed', {
        stoppedAtRow: 'serverAddress',
        headline: {
            title: 'Host name not found',
            explanation: "Your system's lookup could not find this host name.",
            nextStep:
                'Check the host name and the DNS settings used by the computer or remote host running these checks.',
            target: diagnosticsHost,
        },
    }),
    rows: withRows([
        {
            id: 'serverAddress',
            status: 'error',
            segments: [
                { kind: 'finding', title: 'Host name not found', target: diagnosticsHost },
                { kind: 'resolved', resolved: 0, total: 1 },
            ],
            details: diagnosticsDetails(
                [
                    diagnosticsFinding(
                        'error',
                        'Host name not found',
                        "Your system's lookup could not find this host name.",
                        'Check the host name and the DNS settings used by the computer or remote host running these checks.',
                        [diagnosticsHost],
                    ),
                ],
                [
                    {
                        kind: 'dnsHost',
                        host: diagnosticsHost,
                        cnameChain: [],
                        system: [],
                        direct: [],
                        systemFailed: true,
                        directFailed: true,
                        agree: false,
                    },
                ],
            ),
        },
        notChecked('networkConnection', 'serverAddress'),
        notChecked('secureConnection', 'serverAddress'),
        notChecked('serverResponse', 'serverAddress'),
        notChecked('authentication', 'serverAddress'),
        notChecked('databaseAccess', 'serverAddress'),
    ]),
});

const entraHost = 'c-stage0.mongocluster.cosmos.azure.us';
const entraAccount = 'alice@contoso.com';
const entraRow = (status: DiagnosticsRow['status'], ...segments: DiagnosticsRow['segments']): DiagnosticsRow => ({
    id: 'authentication',
    status,
    segments: [{ kind: 'authMethod', method: 'entraId' }, ...segments],
});
/** Authentication ended without a usable sign-in; Database access was not reached. */
const afterAuthentication = (
    authentication: DiagnosticsRow,
    reason: 'dependencyFailed' | 'dependencySkipped',
): DiagnosticsRow[] => withRows([authentication, notChecked('databaseAccess', 'authentication', reason)]);
const authenticationHeadline = (
    title: string,
    explanation: string,
    nextStep: string,
): Pick<DiagnosticsCard, 'stoppedAtRow' | 'headline'> => ({
    stoppedAtRow: 'authentication',
    headline: { title, explanation, nextStep },
});

/** A row with details holding only `findings`, which name no identifiers. */
const explained = (row: DiagnosticsRow, ...findings: DiagnosticsFinding[]): DiagnosticsRow => ({
    ...row,
    details: diagnosticsDetails(findings),
});

const rowLabel = (id: DiagnosticsRow['id']): string =>
    diagnosticsRowLabels[
        (
            [
                'setup',
                'connectionSettings',
                'serverAddress',
                'networkConnection',
                'secureConnection',
                'serverResponse',
                'authentication',
                'databaseAccess',
            ] as const
        ).indexOf(id)
    ];

/** The row's disclosure starts collapsed, then a click on "Details for <row>" expands it in place. */
function expandDetails(id: DiagnosticsRow['id']): ScenarioAssertion[] {
    const selector = `#connectivity-checks-${id} button[aria-expanded]`;
    return [
        {
            kind: 'attribute',
            name: `${rowLabel(id)} offers collapsed details`,
            selector,
            attribute: 'aria-expanded',
            expected: 'false',
        },
        {
            kind: 'attribute',
            name: `Details for ${rowLabel(id)} expands on click`,
            selector,
            attribute: 'aria-expanded',
            expected: 'true',
            steps: [{ action: 'click', role: 'button', name: `Details for ${rowLabel(id)}` }],
        },
    ];
}

/**
 * The expanded row shows `includes`; the row's rendered text never shows codes or URLs. `region` checks
 * only the details, for exclusions the evidence line above them does not honour (Hide identifiers).
 */
function detailsText(
    id: DiagnosticsRow['id'],
    includes: readonly string[],
    excludes: readonly string[] = [],
    region = false,
): ScenarioAssertion {
    return {
        kind: 'text',
        name: `The expanded ${rowLabel(id)} details explain the row`,
        selector: region ? `#connectivity-checks-${id} [role="region"]` : `#connectivity-checks-${id}`,
        includes,
        excludes: [...diagnosticsForbiddenText, ...excludes],
    };
}

/** A report placeholder such as `host-1`; the panel never shows one (decision 0040). */
const placeholderText = '\\b(?:host|address|user|database|certificate)-\\d+\\b';

/** The footer's info line, whose inline link chooses whether the report hides identifiers. */
function identifiersNote(text: string): ScenarioAssertion {
    return {
        kind: 'text',
        name: 'The info line says what the report will include, with the Hide identifiers link inline',
        selector: ':has(> #connectivity-identifiers-note)',
        includes: [text],
        excludes: [],
    };
}

/** Expanded details push the following row down instead of overlapping it. */
function pushesDown(id: DiagnosticsRow['id'], next: DiagnosticsRow['id']): ScenarioAssertion {
    return {
        kind: 'below',
        name: `Expanded ${rowLabel(id)} details push ${rowLabel(next)} down`,
        above: `#connectivity-checks-${id} [role="region"]`,
        below: `#connectivity-checks-${next}`,
    };
}

const privateEndpointAddress = '203.0.113.24';
const privateEndpointDetails = diagnosticsHealthyDetails({
    hosts: [diagnosticsSrvTargets[0]],
    addresses: [privateEndpointAddress],
    cnameChains: [[diagnosticsPrivateLinkAlias]],
    dnsFindings: [
        diagnosticsFinding('info', diagnosticsPublicAliasTitle, diagnosticsPublicAliasExplanation, undefined, [
            diagnosticsSrvTargets[0],
        ]),
    ],
    pingMs: 31,
    databaseCount: 3,
});
/** The operator's report: Azure DocumentDB from WSL, a private-link alias that resolves publicly. */
const privateEndpointRows: DiagnosticsRow[] = [
    {
        id: 'setup',
        status: 'done',
        segments: [
            { kind: 'location', remoteKind: 'wsl' },
            { kind: 'platform', platform: 'linux' },
            { kind: 'arch', arch: 'x64' },
        ],
        details: diagnosticsDetails(
            [
                diagnosticsFinding(
                    'info',
                    'Known DNS issue in this VS Code version',
                    "Some DNS servers send server list (SRV) replies that this VS Code version can't read. The extension works around this automatically.",
                ),
                diagnosticsFinding(
                    'info',
                    'Checks run on a remote host',
                    'Database checks run in WSL, not on this computer.',
                    'Check network access, DNS and certificates on that remote host. VS Code sign-in runs on your local computer.',
                ),
            ],
            [
                {
                    kind: 'setup',
                    remoteKind: 'wsl',
                    platform: 'linux',
                    release: '6.6.87.2-microsoft-standard-WSL2',
                    arch: 'x64',
                },
            ],
        ),
    },
    { ...diagnosticsConnectedRows[1], details: privateEndpointDetails.connectionSettings },
    {
        id: 'serverAddress',
        status: 'done',
        segments: [
            { kind: 'srvHosts', count: 1 },
            { kind: 'resolved', resolved: 1, total: 1 },
        ],
        details: privateEndpointDetails.serverAddress,
    },
    {
        id: 'networkConnection',
        status: 'done',
        segments: [
            { kind: 'reachable', reachable: 1, total: 1 },
            { kind: 'port', port: 10260 },
        ],
        details: privateEndpointDetails.networkConnection,
    },
    { ...diagnosticsConnectedRows[4], details: privateEndpointDetails.secureConnection },
    { ...diagnosticsConnectedRows[5], details: privateEndpointDetails.serverResponse },
    { ...diagnosticsConnectedRows[6], details: privateEndpointDetails.authentication },
    {
        id: 'databaseAccess',
        status: 'done',
        segments: [
            { kind: 'ping', ms: 31 },
            { kind: 'databasesVisible', count: 3 },
        ],
        details: privateEndpointDetails.databaseAccess,
    },
];
const privateEndpointCard = diagnosticsCard('connected', {
    serverLine: { engineVersion: '0.107.0', apiVersion: '7.0', host: diagnosticsHost, pingMs: 31 },
});
const privateEndpointRun = diagnosticsRun('stage0-run-private-endpoint', {
    type: 'finished',
    result: privateEndpointCard,
    rows: privateEndpointRows,
});
const privateEndpointEvidence = [
    'Running in WSL, not on this computer · Linux · x64',
    'SRV record lists 1 host · All resolve',
] as const;

const seedA = 'mongo-a.stage0.example.test';
const seedB = 'mongo-b.stage0.example.test';
/** Two seed hosts: one resolves to this computer (information), the other does not resolve (error). */
const severalFindingsRows = withRows([
    {
        id: 'connectionSettings',
        status: 'done',
        segments: [
            { kind: 'scheme', scheme: 'mongodb' },
            { kind: 'user', userName: 'stage0user' },
            { kind: 'optionCount', count: 1 },
        ],
    },
    {
        id: 'serverAddress',
        status: 'error',
        segments: [
            { kind: 'finding', title: 'Host name not found', target: seedB },
            { kind: 'resolved', resolved: 1, total: 2 },
        ],
        details: diagnosticsDetails(
            [
                diagnosticsFinding(
                    'error',
                    'Host name not found',
                    "Your system's lookup could not find this host name.",
                    'Check the host name and the DNS settings used by the computer or remote host running these checks.',
                    [seedB],
                ),
                diagnosticsFinding(
                    'info',
                    'Host name resolves to localhost',
                    'The host name resolves to a loopback address on the host running these checks.',
                    'Confirm that the database or local tunnel is running on that host, especially in remote VS Code sessions.',
                    [seedA],
                ),
            ],
            [
                {
                    kind: 'dnsHost',
                    host: seedA,
                    cnameChain: [],
                    system: [{ address: '127.0.0.1', family: 4, addressClass: 'loopback' }],
                    direct: [{ address: '127.0.0.1', family: 4, addressClass: 'loopback' }],
                    systemFailed: false,
                    directFailed: false,
                    agree: true,
                },
                {
                    kind: 'dnsHost',
                    host: seedB,
                    cnameChain: [],
                    system: [],
                    direct: [],
                    systemFailed: true,
                    directFailed: true,
                    agree: false,
                },
            ],
        ),
    },
    {
        id: 'networkConnection',
        status: 'error',
        segments: [
            { kind: 'finding', title: 'Network connection refused', target: seedA },
            { kind: 'reachable', reachable: 0, total: 1 },
            { kind: 'port', port: 27017 },
        ],
        details: diagnosticsDetails(
            [
                diagnosticsFinding(
                    'error',
                    'Network connection refused',
                    'The TCP connection was refused. The service may be stopped or listening on a different port.',
                    `Check the port and that the database service or tunnel is running. ${firewallSentence}`,
                    [seedA],
                ),
            ],
            [{ kind: 'tcpHost', host: seedA, port: 27017, failedAddresses: [{ address: '127.0.0.1' }] }],
        ),
    },
    notChecked('secureConnection', 'networkConnection'),
    notChecked('serverResponse', 'networkConnection'),
    notChecked('authentication', 'networkConnection'),
    notChecked('databaseAccess', 'networkConnection'),
]);

const pacedRunId = 'stage0-run-paced';

/**
 * A connected run whose checks all finish at once, as on a fast local connection: every row starts and
 * settles in one burst. The panel's default pacing (decision 0043) must still settle the rows one at a
 * time, in order, and show the card last, each at least 300 ms after the one before.
 */
const pacedRun: DiagnosticsRunUpdate[] = [
    { type: 'started', runId: pacedRunId, startedAt: diagnosticsStartedAt, rows: diagnosticsPendingRows },
    ...diagnosticsConnectedRows.map(
        (row, index): DiagnosticsRunUpdate => ({
            type: 'rows',
            runId: pacedRunId,
            rows: [
                ...diagnosticsConnectedRows.slice(0, index),
                { id: row.id, status: 'active', segments: [{ kind: 'checking' }] },
                ...diagnosticsPendingRows.slice(index + 1),
            ],
        }),
    ),
    {
        type: 'finished',
        runId: pacedRunId,
        finishedAt: diagnosticsStartedAt + 40,
        rows: diagnosticsConnectedRows,
        outcome: 'connected',
        result: diagnosticsConnectedCard,
        coverage: diagnosticsFullCoverage,
    },
];

const pacedRunScenario: Scenario<'connectionDiagnostics'> = diagnosticsScenario(
    pacedRun,
    ['Connection successful', diagnosticsConnectedSummary],
    {
        assertions: [
            cardText(['Connection successful', diagnosticsConnectedSummary]),
            {
                kind: 'sequence',
                name: 'The rows settle one at a time and in order, then the card appears, over about 2 s or more',
                // The list renders as the run starts; the fake host then replays the whole run at once.
                milestones: [
                    '#connectivity-checks',
                    ...diagnosticsConnectedRows.map(
                        (row): string => `#connectivity-checks-${row.id}[data-status="done"]`,
                    ),
                    '#connectivity-result',
                ],
                // Each step is drawn from 300 to 500 ms; the slack covers rendering after the timer.
                minimumGapMs: 150,
                // Nine steps (eight rows and the card) of at least 300 ms each; 1,800 ms remains a lower bound.
                minimumSpanMs: 1_800,
            },
        ],
    },
);

/** No `stepPacing`: the panel's own default applies, as in the extension. */
const pacedRunConfig: (typeof diagnostics)['config'] = {
    connectionName: diagnostics.config.connectionName,
    diagnosticsSessionId: diagnostics.config.diagnosticsSessionId,
    feedbackPermitted: diagnostics.config.feedbackPermitted,
};

/** `tcp.timeout`'s wording, which a timed-out TCP probe now shares (WI-27). */
const unreachable = {
    title: 'Network connection timed out',
    explanation: 'The TCP connection attempt timed out without connecting. This does not identify what blocked it.',
    nextStep: `Check the endpoint and network path, then run the diagnosis again. ${firewallSentence}`,
};
/** `access.signInRequired` (decision 0048). */
const signInRequired = {
    title: 'Sign-in required to use this connection',
    explanation:
        'The server answered, but it requires sign-in to list or read databases. This connection is set to No authentication.',
    nextStep:
        'Use Update Credentials to choose an authentication method for this connection, then run the diagnosis again.',
};

const diagnosticsScenarios = {
    'paced-run': {
        ...pacedRunScenario,
        config: pacedRunConfig,
    },
    default: {
        ...defaultScenario('connectionDiagnostics'),
        assertions: [
            ...diagnostics.styles.map((style): ScenarioAssertion => ({ kind: 'style', ...style })),
            ...diagnosticsLayout,
            checkedStatus,
            cardText(
                ['Connection successful', diagnosticsConnectedSummary],
                ['warning', 'Contacting support?', ...serverFacts],
            ),
            {
                kind: 'calls',
                name: 'Show report opens the finished run with identifiers included',
                path: 'connectionDiagnostics.showDiagnostics',
                input: { runId: 'stage0-run-connected', hideIdentifiers: false },
                count: 1,
                steps: [{ action: 'click', role: 'button', name: 'Show report' }],
            },
            {
                kind: 'calls',
                name: 'Give Feedback in the header opens the feedback view once',
                path: 'common.openFeedback',
                input: {},
                count: 1,
                steps: [{ action: 'click', role: 'button', name: 'Give Feedback' }],
            },
            {
                kind: 'calls',
                name: 'Share report copies the finished run with identifiers included, after the share warning',
                path: 'connectionDiagnostics.copyReport',
                input: { runId: 'stage0-run-connected', hideIdentifiers: false, shareWarningOutcome: 'continued' },
                count: 1,
                steps: [
                    { action: 'click', role: 'button', name: 'Share report' },
                    { action: 'click', role: 'menuitem', name: 'Copy report to clipboard' },
                ],
            },
            {
                kind: 'calls',
                name: 'Copy with identifiers asks common.confirm once, naming the action',
                path: 'common.confirm',
                input: shareWarning('Copy report'),
                count: 1,
                steps: [],
            },
            {
                kind: 'calls',
                name: 'Hide identifiers refreshes the open report for the current run',
                path: 'connectionDiagnostics.setReportIdentifiers',
                input: { runId: 'stage0-run-connected', hideIdentifiers: true },
                count: 1,
                steps: [{ action: 'click', role: 'button', name: 'Hide identifiers in the report' }],
            },
            // Three hosts: each says how long it took; the host with two attempts names both (WI-33).
            ...expandDetails('networkConnection'),
            detailsText('networkConnection', [
                'Connected to 203.0.113.10:10260 in 31 ms',
                'Could not connect to [2001:db8::10]:10260 after 2 ms',
                'Took 34 ms',
                'Took 105 ms',
            ]),
        ] satisfies readonly ScenarioAssertion[],
    },
    running: {
        config: diagnostics.config,
        rpc: {
            ...diagnostics.rpc,
            'connectionDiagnostics.run': {
                type: 'subscription',
                results: [
                    {
                        type: 'started',
                        runId: 'stage0-run-running',
                        startedAt: diagnosticsStartedAt,
                        rows: diagnosticsPendingRows,
                    },
                    {
                        type: 'rows',
                        runId: 'stage0-run-running',
                        rows: [
                            ...diagnosticsConnectedRows.slice(0, 3),
                            { id: 'networkConnection', status: 'active', segments: [{ kind: 'checking' }] },
                            ...diagnosticsPendingRows.slice(4),
                        ],
                    },
                ],
                keepOpen: true,
            },
        },
        readiness: {
            content: [...diagnosticsRowLabels, 'Checking the connection…', 'Checking…'],
            selectors: ['#connectivity-checks-networkConnection .fui-Spinner'],
            noProgressbar: false,
        },
        assertions: [
            ...diagnosticsListLayout,
            {
                kind: 'order',
                name: 'Rows 1 to 3 have settled, row 4 is checking and rows 5 to 8 wait',
                selector: '#connectivity-checks [role="listitem"]',
                texts: [
                    'Running on this computer · Linux · x64',
                    'mongodb+srv · User stage0user · 2 options',
                    'SRV record lists 3 hosts · All resolve',
                    'Checking…',
                    'pending',
                    'pending',
                    'pending',
                    'pending',
                ],
            },
            {
                kind: 'attribute',
                name: 'A settled row offers its details while the run continues',
                selector: '#connectivity-checks-serverAddress button[aria-expanded]',
                attribute: 'aria-expanded',
                expected: 'false',
            },
            {
                kind: 'attribute',
                name: 'Active and pending rows never offer details',
                selector: [
                    'networkConnection',
                    'secureConnection',
                    'serverResponse',
                    'authentication',
                    'databaseAccess',
                ]
                    .map((id): string => `#connectivity-checks-${id} button[aria-expanded]`)
                    .join(', '),
                attribute: 'aria-expanded',
                expected: null,
            },
        ],
    },
    'dns-failure': diagnosticsScenario(
        dnsFailureRun,
        [
            'Connection failed at Server address (DNS)',
            `Host name not found (${diagnosticsHost})`,
            'Not checked: Server address (DNS) did not succeed',
            supportLine,
        ],
        {
            assertions: [
                cardText(
                    [
                        'Connection failed at Server address (DNS)',
                        `Host name not found (${diagnosticsHost})`,
                        "Your system's lookup could not find this host name.",
                        'Next: Check the host name and the DNS settings used by the computer or remote host running these checks.',
                        supportLine,
                    ],
                    ['A firewall or IP allowlist'],
                ),
                {
                    kind: 'calls',
                    name: 'Save report saves the failed run after the share warning',
                    path: 'connectionDiagnostics.saveReport',
                    input: { runId: 'stage0-run-dns', hideIdentifiers: false, shareWarningOutcome: 'continued' },
                    count: 1,
                    steps: [
                        { action: 'click', role: 'button', name: 'Share report' },
                        { action: 'click', role: 'menuitem', name: 'Save report to file…' },
                    ],
                },
                {
                    kind: 'calls',
                    name: 'Save with identifiers asks common.confirm once, naming the action',
                    path: 'common.confirm',
                    input: shareWarning('Save report'),
                    count: 1,
                    steps: [],
                },
                ...expandDetails('serverAddress'),
                detailsText('serverAddress', [
                    'Host name not found',
                    'Next: Check the host name and the DNS settings',
                    `${diagnosticsHost} Your system's lookup No answer Direct DNS query No answer`,
                ]),
                pushesDown('serverAddress', 'networkConnection'),
            ],
        },
    ),
    'private-endpoint-public': diagnosticsScenario(
        privateEndpointRun,
        [...privateEndpointEvidence, 'Connection successful'],
        {
            assertions: [
                cardText(
                    ['Connection successful', diagnosticsConnectedSummary],
                    [supportLine, ...serverFacts, 'warning', literal(diagnosticsPrivateAccessHint)],
                ),
                {
                    kind: 'text',
                    name: 'The Azure alias is information, not a DNS warning',
                    selector: '#connectivity-checks-serverAddress',
                    includes: ['Server address (DNS)', ', done'],
                    excludes: ['warning'],
                },
                ...expandDetails('connectionSettings'),
                detailsText('connectionSettings', [
                    'Scheme mongodb+srv',
                    `Host ${diagnosticsHost}`,
                    'User stage0user',
                    'Authentication method Username and password',
                    'Authentication database admin (from DNS TXT record)',
                    'tls = true',
                    'appName = stage0-fixture',
                    'authSource = admin (from DNS TXT record)',
                ]),
                ...expandDetails('serverAddress'),
                detailsText('serverAddress', [
                    diagnosticsPublicAliasTitle,
                    diagnosticsPublicAliasExplanation,
                    `Query _mongodb._tcp.${diagnosticsHost}`,
                    `Hosts listed ${diagnosticsSrvTargets[0]}:10260`,
                    'TXT options authSource=admin',
                    'DNS servers 172.20.192.1',
                    `Alias chain (CNAME) ${diagnosticsPrivateLinkAlias}`,
                    `Addresses ${privateEndpointAddress} (IPv4, public)`,
                ]),
                pushesDown('serverAddress', 'networkConnection'),
                ...expandDetails('setup'),
                detailsText('setup', [
                    'Known DNS issue in this VS Code version',
                    'Checks run on a remote host',
                    'Database checks run in WSL, not on this computer.',
                    'Checks ran Running in WSL, not on this computer',
                    'Operating system Linux 6.6.87.2-microsoft-standard-WSL2',
                ]),
                ...expandDetails('networkConnection'),
                // One host and one attempt: no per-host or connect time, the badge says it (WI-33).
                detailsText(
                    'networkConnection',
                    [`Connected to ${privateEndpointAddress}:10260`],
                    ['\\bTook\\b', `${privateEndpointAddress}:10260 in `],
                ),
                ...expandDetails('secureConnection'),
                detailsText(
                    'secureConnection',
                    [
                        'Protocol TLS 1.3',
                        `Certificate for *.${diagnosticsHost}`,
                        'Issued by Microsoft Azure RSA TLS Issuing CA 03',
                        'Host name Matches the certificate',
                    ],
                    // Details word the protocol as people write it; the evidence line names none.
                    ['TLSv1', '\\bTook\\b'],
                ),
                ...expandDetails('databaseAccess'),
                detailsText(
                    'databaseAccess',
                    ['ping succeeded', 'listDatabases succeeded', 'Ping 31 ms', 'Server version 7.0.0'],
                    // Only the ping is a timing (design 5.2).
                    ['\\b(?!31\\b)\\d+ ms\\b'],
                ),
                identifiersNote(reportIdentifiersShown),
                {
                    kind: 'stableText',
                    name: 'Hide identifiers in the report changes nothing in the panel, expanded details included (0040)',
                    selector: 'main',
                    steps: [{ action: 'click', role: 'button', name: 'Hide identifiers in the report' }],
                },
                identifiersNote(reportIdentifiersHidden),
            ],
        },
    ),
    // Hide identifiers applies to the report only (decision 0040): the panel keeps every identifier.
    'private-endpoint-report-identifiers-hidden': diagnosticsScenario(
        privateEndpointRun,
        // Text both info-line states share: the last assertion switches the report back to identifiers.
        [...privateEndpointEvidence, 'Review the report before sharing.'],
        {
            steps: [{ action: 'click', role: 'button', name: 'Hide identifiers in the report' }],
            assertions: [
                identifiersNote(reportIdentifiersHidden),
                cardText(
                    ['Connection successful', diagnosticsConnectedSummary],
                    ['warning', literal(diagnosticsPrivateAccessHint)],
                ),
                ...expandDetails('serverAddress'),
                detailsText(
                    'serverAddress',
                    [
                        `Public address for this Azure host name (${diagnosticsSrvTargets[0]})`,
                        `Query _mongodb._tcp.${diagnosticsHost}`,
                        `Hosts listed ${diagnosticsSrvTargets[0]}:10260`,
                        'TXT options authSource=admin',
                        'DNS servers 172.20.192.1',
                        `Alias chain (CNAME) ${diagnosticsPrivateLinkAlias}`,
                        `Addresses ${privateEndpointAddress} (IPv4, public)`,
                    ],
                    [placeholderText],
                ),
                ...expandDetails('authentication'),
                detailsText('authentication', ['User stage0user'], [placeholderText], true),
                ...expandDetails('connectionSettings'),
                detailsText(
                    'connectionSettings',
                    [
                        `Host ${diagnosticsHost}`,
                        'User stage0user',
                        'Authentication database admin',
                        'authSource = admin',
                    ],
                    [placeholderText],
                    true,
                ),
                {
                    kind: 'stableText',
                    name: 'Show identifiers in the report changes nothing in the panel (0040)',
                    selector: 'main',
                    steps: [{ action: 'click', role: 'button', name: 'Show identifiers in the report' }],
                },
                identifiersNote(reportIdentifiersShown),
            ],
        },
    ),
    'private-endpoint-blocked': diagnosticsScenario(
        diagnosticsRun('stage0-run-private-endpoint-blocked', {
            type: 'finished',
            rows: [
                ...privateEndpointRows.slice(0, 3),
                {
                    id: 'networkConnection',
                    status: 'error',
                    segments: [{ kind: 'finding', title: 'Network connection timed out' }],
                    details: diagnosticsDetails(
                        [
                            diagnosticsFinding(
                                'error',
                                'Network connection timed out',
                                'The TCP connection attempt timed out without connecting. This does not identify what blocked it.',
                                `Check network access to this host and port. ${firewallSentence}`,
                                [diagnosticsSrvTargets[0]],
                            ),
                        ],
                        [
                            {
                                kind: 'tcpHost',
                                host: diagnosticsSrvTargets[0],
                                port: 10260,
                                failedAddresses: [{ address: privateEndpointAddress }],
                            },
                        ],
                    ),
                },
                notChecked('secureConnection', 'networkConnection'),
                notChecked('serverResponse', 'networkConnection'),
                notChecked('authentication', 'networkConnection'),
                notChecked('databaseAccess', 'networkConnection'),
            ],
            result: diagnosticsCard('failed', {
                stoppedAtRow: 'networkConnection',
                headline: {
                    title: 'Network connection timed out',
                    target: `${diagnosticsSrvTargets[0]}:10260`,
                    explanation:
                        'The TCP connection attempt timed out without connecting. This does not identify what blocked it.',
                    nextStep: `Check network access to this host and port. ${firewallSentence}`,
                },
                providerHint: diagnosticsPrivateAccessHint,
                firewallHint: true,
            }),
        }),
        [...privateEndpointEvidence, 'Connection failed at Network connection (TCP)', diagnosticsPrivateAccessHint],
        {
            assertions: [
                cardText(
                    [
                        'Connection failed at Network connection (TCP)',
                        'Network connection timed out',
                        diagnosticsPrivateAccessHint,
                        firewallSentence,
                        supportLine,
                    ],
                    ['Connection successful', 'Private endpoint resolves publicly'],
                ),
                {
                    kind: 'text',
                    name: 'The DNS alias stays informational on a failed connection',
                    selector: '#connectivity-checks-serverAddress',
                    includes: ['Server address (DNS)', ', done'],
                    excludes: ['warning'],
                },
                ...expandDetails('serverAddress'),
                detailsText(
                    'serverAddress',
                    [
                        diagnosticsPublicAliasTitle,
                        diagnosticsPublicAliasExplanation,
                        `Addresses ${privateEndpointAddress} (IPv4, public)`,
                    ],
                    ['Next:'],
                ),
                ...expandDetails('networkConnection'),
                detailsText('networkConnection', [
                    'Network connection timed out',
                    `Could not connect to ${privateEndpointAddress}:10260`,
                ]),
            ],
        },
    ),
    'several-findings': diagnosticsScenario(
        diagnosticsRun('stage0-run-several-findings', {
            type: 'finished',
            result: diagnosticsCard('failed', {
                stoppedAtRow: 'serverAddress',
                headline: {
                    title: 'Host name not found',
                    explanation: "Your system's lookup could not find this host name.",
                    nextStep:
                        'Check the host name and the DNS settings used by the computer or remote host running these checks.',
                    target: seedB,
                },
            }),
            rows: severalFindingsRows,
        }),
        [`Host name not found (${seedB}) · 1 of 2 resolve`, 'Connection failed at Server address (DNS)'],
        {
            assertions: [
                cardText(['Connection failed at Server address (DNS)']),
                ...expandDetails('serverAddress'),
                detailsText('serverAddress', [
                    `Host name not found (${seedB})`,
                    `Host name resolves to localhost (${seedA})`,
                    `${seedA} Addresses 127.0.0.1 (IPv4, loopback)`,
                    `${seedB} Your system's lookup No answer`,
                ]),
                {
                    kind: 'order',
                    name: 'The error is listed before the information',
                    selector: '#connectivity-checks-serverAddress [role="region"] li',
                    texts: ['Host name not found', 'Host name resolves to localhost'],
                },
                ...expandDetails('networkConnection'),
                detailsText('networkConnection', [
                    'Network connection refused',
                    'Could not connect to 127.0.0.1:27017',
                ]),
            ],
        },
    ),
    'tls-warning': finishedScenario(
        'stage0-run-tls-warning',
        withRows([
            {
                id: 'secureConnection',
                status: 'warning',
                segments: [{ kind: 'finding', title: 'Certificate checks weakened' }],
                details: diagnosticsDetails(
                    [
                        diagnosticsFinding(
                            'warning',
                            'Certificate checks weakened',
                            'Connection options disable certificate or host name verification.',
                            'Restore certificate verification and configure a trusted CA and matching server host name.',
                        ),
                    ],
                    // The version is in Details only, per host (decision 0050).
                    diagnosticsSrvTargets.map((host, index) => ({
                        kind: 'tlsHost' as const,
                        host,
                        protocol: 'TLSv1.2',
                        trusted: false,
                        durationMs: [512, 498, 530][index],
                    })),
                ),
            },
        ]),
        diagnosticsConnectedCard,
        ['Certificate checks weakened'],
        [
            'Connection successful, but 1 check needs attention',
            attentionLine,
            'Certificate checks weakened · Secure connection (TLS)',
            detailsPointer,
        ],
        [...serverFacts, supportLine],
    ),
    'remote-host': finishedScenario(
        'stage0-run-remote',
        withRows([
            {
                id: 'setup',
                status: 'done',
                segments: [
                    { kind: 'location', remoteKind: 'wsl' },
                    { kind: 'platform', platform: 'linux' },
                    { kind: 'arch', arch: 'x64' },
                ],
            },
        ]),
        diagnosticsConnectedCard,
        ['Running in WSL, not on this computer'],
        ['Connection successful', diagnosticsConnectedSummary],
        serverFacts,
    ),
    'ip-address-tls-off': finishedScenario(
        'stage0-run-ip',
        withRows([
            {
                id: 'connectionSettings',
                status: 'done',
                segments: [
                    { kind: 'scheme', scheme: 'mongodb' },
                    { kind: 'user', userName: 'stage0user' },
                ],
            },
            { id: 'serverAddress', status: 'skipped', segments: [{ kind: 'notApplicable', reason: 'ipAddress' }] },
            {
                id: 'networkConnection',
                status: 'done',
                segments: [
                    { kind: 'reachable', reachable: 1, total: 1 },
                    { kind: 'port', port: 10260 },
                ],
            },
            { id: 'secureConnection', status: 'skipped', segments: [{ kind: 'notApplicable', reason: 'tlsOff' }] },
            { id: 'serverResponse', status: 'done', segments: [{ kind: 'topology', topology: 'standalone' }] },
            {
                id: 'databaseAccess',
                status: 'done',
                segments: [
                    { kind: 'ping', ms: 2 },
                    { kind: 'databasesVisible', count: 1 },
                ],
            },
        ]),
        diagnosticsCard('connected', { serverLine: { serverVersion: '7.0.12', host: '10.0.0.4', pingMs: 2 } }),
        ['Not needed: the host is an IP address', 'Not used: TLS is off for this connection'],
        ['Connection successful', 'All applicable checks passed. Sign-in succeeded and the database answered.'],
        ['10.0.0.4', '7.0.12', 'Ping'],
    ),
    'timeout-limited': diagnosticsScenario(
        diagnosticsRun('stage0-run-timeout', {
            type: 'finished',
            result: diagnosticsCard('notTested', { runTimeoutBeforeAttempt: true }),
            rows: withRows([notStartedInTime('authentication'), notStartedInTime('databaseAccess')]),
            coverage: { limited: true, retryWouldHelp: true, connectionTimeoutLimited: true },
        }),
        [
            'Diagnosis stopped at the time limit',
            'Not started: time limit reached',
            'Retry with longer timeouts',
            'Retry without diagnostic timeouts',
            'This may wait until you cancel it.',
            'A timeout configured on the connection limited this check.',
        ],
        {
            assertions: [
                cardText(
                    [
                        'Diagnosis stopped at the time limit',
                        'The time limit was reached before sign-in was attempted. This does not show that the server is unreachable.',
                        supportLine,
                    ],
                    ['A firewall or IP allowlist', 'Connection failed', 'not tested'],
                ),
            ],
        },
    ),
    cancelled: diagnosticsScenario(
        diagnosticsRun('stage0-run-cancelled', {
            type: 'cancelled',
            shown: [
                diagnosticsConnectedRows[0],
                diagnosticsConnectedRows[1],
                { id: 'serverAddress', status: 'active', segments: [{ kind: 'checking' }] },
                ...diagnosticsPendingRows.slice(3),
            ],
        }),
        ['Diagnosis cancelled', 'You cancelled the diagnosis. The results so far are kept.'],
        {
            assertions: [
                cardText(
                    ['Diagnosis cancelled', 'You cancelled the diagnosis. The results so far are kept.'],
                    [supportLine, 'Connection failed'],
                ),
            ],
        },
    ),
    'report-identifiers-hidden': diagnosticsScenario(
        diagnostics.rpc['connectionDiagnostics.run'].results,
        ['Connection successful', 'The report will replace host and identity details with placeholders.'],
        {
            steps: [{ action: 'click', role: 'button', name: 'Hide identifiers in the report' }],
            assertions: [
                cardText(['Connection successful', diagnosticsConnectedSummary]),
                {
                    kind: 'calls',
                    name: 'Save report passes the hidden-identifiers choice',
                    path: 'connectionDiagnostics.saveReport',
                    input: { runId: 'stage0-run-connected', hideIdentifiers: true },
                    count: 1,
                    steps: [
                        { action: 'click', role: 'button', name: 'Share report' },
                        { action: 'click', role: 'menuitem', name: 'Save report to file…' },
                    ],
                },
                {
                    kind: 'calls',
                    name: 'With identifiers hidden, Save shows no share warning',
                    path: 'common.confirm',
                    input: shareWarning('Save report'),
                    count: 0,
                    steps: [],
                },
            ],
        },
    ),
    'entra-connected': finishedScenario(
        'stage0-run-entra',
        withRows([entraRow('done', { kind: 'account', label: entraAccount })]),
        diagnosticsConnectedCard,
        [`Microsoft Entra ID · ${entraAccount}`],
        ['Connection successful', diagnosticsConnectedSummary],
        serverFacts,
    ),
    'entra-us-gov-connected': finishedScenario(
        'stage0-run-entra-us-gov',
        withRows([
            entraRow('done', { kind: 'account', label: entraAccount }, { kind: 'cloud', cloud: 'usGovernment' }),
        ]),
        diagnosticsCard('connected', {
            serverLine: { engineVersion: '0.107.0', apiVersion: '7.0', host: entraHost, pingMs: 31 },
        }),
        [`Microsoft Entra ID · ${entraAccount} · Azure US Government`],
        ['Connection successful', diagnosticsConnectedSummary],
        [entraHost, ...serverFacts],
    ),
    'entra-no-silent-session': finishedScenario(
        'stage0-run-entra-no-session',
        afterAuthentication(entraRow('skipped', { kind: 'noSilentSignIn' }), 'dependencySkipped'),
        diagnosticsCard('notTested', {
            ...authenticationHeadline(
                'Sign-in needed',
                'No Microsoft Entra ID sign-in is available without a prompt, and connection diagnosis does not open one.',
                'Connect to the cluster once, then run the diagnosis again.',
            ),
            earlierSignInFailure: true,
        }),
        ['Microsoft Entra ID · No sign-in available without a prompt'],
        [
            'Connection not tested',
            'No Microsoft Entra ID sign-in is available without a prompt, and connection diagnosis does not open one.',
            'Next: Connect to the cluster once, then run the diagnosis again.',
            'A sign-in for this connection failed earlier. Show report has the details.',
            supportLine,
        ],
        ['Connection failed at', 'A firewall or IP allowlist'],
    ),
    'entra-cloud-mismatch': finishedScenario(
        'stage0-run-entra-cloud',
        afterAuthentication(
            explained(
                entraRow(
                    'error',
                    { kind: 'clusterCloud', cloud: 'AzureUSGovernment' },
                    { kind: 'signedInCloud', cloud: 'AzureCloud' },
                ),
                diagnosticsFinding(
                    'error',
                    'Azure cloud mismatch',
                    'The Azure cloud selected for sign-in does not match the cluster cloud.',
                    'Set microsoft-sovereign-cloud.environment to the cluster cloud, then connect again.',
                ),
            ),
            'dependencyFailed',
        ),
        diagnosticsCard(
            'failed',
            authenticationHeadline(
                'Azure cloud mismatch',
                'The Azure cloud selected for sign-in does not match the cluster cloud.',
                'Set microsoft-sovereign-cloud.environment to the cluster cloud, then connect again.',
            ),
        ),
        ['Microsoft Entra ID · Cluster in Azure US Government · Sign-in set to Azure'],
        [
            'Connection failed at Authentication',
            'The Azure cloud selected for sign-in does not match the cluster cloud.',
            'Next: Set microsoft-sovereign-cloud.environment to the cluster cloud, then connect again.',
            supportLine,
        ],
        ['A firewall or IP allowlist'],
    ),
    'entra-token-failed': finishedScenario(
        'stage0-run-entra-token',
        afterAuthentication(
            explained(
                entraRow('error', { kind: 'signInFailed' }),
                diagnosticsFinding(
                    'error',
                    'Microsoft Entra ID sign-in failed',
                    "This account does not appear to belong to the cluster's organization.",
                    'Use Update Credentials to choose another account or tenant, or ask the organization administrator to grant access.',
                ),
            ),
            'dependencyFailed',
        ),
        diagnosticsCard(
            'failed',
            authenticationHeadline(
                'Microsoft Entra ID sign-in failed',
                "This account does not appear to belong to the cluster's organization.",
                'Use Update Credentials to choose another account or tenant, or ask the organization administrator to grant access.',
            ),
        ),
        ['Microsoft Entra ID · Sign-in failed'],
        [
            'Connection failed at Authentication',
            "This account does not appear to belong to the cluster's organization.",
            'Next: Use Update Credentials to choose another account or tenant, or ask the organization administrator to grant access.',
            supportLine,
        ],
        ['A firewall or IP allowlist'],
    ),
    'entra-server-rejected': finishedScenario(
        'stage0-run-entra-rejected',
        afterAuthentication(
            explained(
                entraRow('error', { kind: 'signedInNotAccepted' }),
                diagnosticsFinding(
                    'error',
                    'Authentication rejected',
                    'Sign-in succeeded, but the cluster did not accept this identity.',
                    'Check that this identity is added as a user on the cluster.',
                ),
            ),
            'dependencyFailed',
        ),
        diagnosticsCard(
            'failed',
            authenticationHeadline(
                'Authentication rejected',
                'Sign-in succeeded, but the cluster did not accept this identity.',
                'Check that this identity is added as a user on the cluster.',
            ),
        ),
        ['Microsoft Entra ID · Token obtained · Token rejected by the cluster'],
        [
            'Connection failed at Authentication',
            'Sign-in succeeded, but the cluster did not accept this identity.',
            'Next: Check that this identity is added as a user on the cluster.',
            supportLine,
        ],
        ['A firewall or IP allowlist'],
    ),
    'managed-identity-connected': finishedScenario(
        'stage0-run-managed-identity',
        withRows([
            {
                id: 'authentication',
                status: 'done',
                segments: [
                    { kind: 'authMethod', method: 'managedIdentity' },
                    { kind: 'managedIdentityKind', identityKind: 'userAssigned' },
                ],
            },
        ]),
        diagnosticsCard('connected', {
            serverLine: { engineVersion: '0.107.0', host: diagnosticsHost, pingMs: 3 },
        }),
        ['Managed identity · User-assigned'],
        ['Connection successful', diagnosticsConnectedSummary],
        [diagnosticsHost, ...serverFacts],
    ),
    'listing-denied': finishedScenario(
        'stage0-run-listing-denied',
        withRows([
            {
                id: 'databaseAccess',
                status: 'warning',
                segments: [{ kind: 'connected' }, { kind: 'finding', title: 'Listing databases denied' }],
                details: diagnosticsDetails([
                    diagnosticsFinding(
                        'warning',
                        'Listing databases denied',
                        'The connection succeeded, but the server denied the database-list request used by the extension.',
                        'Ask the cluster administrator for permission to list the databases you need. The connection itself is working.',
                    ),
                ]),
            },
        ]),
        diagnosticsConnectedCard,
        ['Connected · Listing databases denied'],
        [
            'Connection successful, but 1 check needs attention',
            attentionLine,
            'Listing databases denied · Database access',
            detailsPointer,
        ],
        [supportLine, ...serverFacts],
    ),
    'compressor-unavailable': finishedScenario(
        'stage0-run-compressor',
        withRows([
            {
                id: 'connectionSettings',
                status: 'done',
                segments: [
                    { kind: 'scheme', scheme: 'mongodb' },
                    { kind: 'user', userName: 'stage0user' },
                    { kind: 'optionCount', count: 1 },
                ],
            },
            {
                id: 'serverResponse',
                status: 'error',
                segments: [
                    { kind: 'finding', title: 'Compressor unavailable', target: 'mongo-stage0.example.internal' },
                ],
                details: diagnosticsDetails(
                    [
                        diagnosticsFinding(
                            'error',
                            'Compressor unavailable',
                            'The server accepted snappy, but the extension cannot use it for commands after sign-in.',
                            'Remove snappy from the compressors option, or put zlib first.',
                            ['mongo-stage0.example.internal'],
                        ),
                    ],
                    [],
                ),
            },
            {
                id: 'databaseAccess',
                status: 'error',
                segments: [],
                // No finding of its own: the host's generic line still explains the status.
                details: diagnosticsDetails([
                    diagnosticsFinding(
                        'error',
                        'This check did not succeed',
                        'No further explanation is available here.',
                        'Run the diagnosis to the end, then choose Show report for the technical details.',
                    ),
                ]),
            },
        ]),
        diagnosticsCard('failed', {
            stoppedAtRow: 'databaseAccess',
            headline: {
                title: 'Compressor unavailable',
                explanation: 'The server accepted snappy, but the extension cannot use it for commands after sign-in.',
                nextStep: 'Remove snappy from the compressors option, or put zlib first.',
                target: 'mongo-stage0.example.internal:27017',
            },
        }),
        ['Compressor unavailable (mongo-stage0.example.internal)'],
        [
            'Connection failed at Database access',
            'Compressor unavailable (mongo-stage0.example.internal:27017)',
            'The server accepted snappy, but the extension cannot use it for commands after sign-in.',
            'Next: Remove snappy from the compressors option, or put zlib first.',
            supportLine,
        ],
        ['A firewall or IP allowlist'],
    ),
    // The refused host's name makes the evidence line wrap around its Details toggle at any width.
    'network-refused': withWrappedEvidence(
        finishedScenario(
            'stage0-run-network-refused',
            withRows([
                {
                    id: 'networkConnection',
                    status: 'error',
                    segments: [
                        { kind: 'finding', title: 'Network connection refused', target: diagnosticsHost },
                        { kind: 'reachable', reachable: 0, total: 1 },
                        { kind: 'port', port: 10260 },
                    ],
                    details: diagnosticsDetails(
                        [
                            diagnosticsFinding(
                                'error',
                                'Network connection refused',
                                'The TCP connection was refused. The service may be stopped or listening on a different port.',
                                `Check the port and that the database service or tunnel is running. ${firewallSentence}`,
                                [diagnosticsHost],
                            ),
                        ],
                        [
                            {
                                kind: 'tcpHost',
                                host: diagnosticsHost,
                                port: 10260,
                                failedAddresses: [{ address: '203.0.113.10' }],
                            },
                        ],
                    ),
                },
                notChecked('secureConnection', 'networkConnection'),
                notChecked('serverResponse', 'networkConnection'),
                notChecked('authentication', 'networkConnection'),
                notChecked('databaseAccess', 'networkConnection'),
            ]),
            diagnosticsCard('failed', {
                stoppedAtRow: 'networkConnection',
                headline: {
                    title: 'Network connection refused',
                    explanation:
                        'The TCP connection was refused. The service may be stopped or listening on a different port.',
                    nextStep: `Check the port and that the database service or tunnel is running. ${firewallSentence}`,
                    target: `${diagnosticsHost}:10260`,
                },
                firewallHint: true,
            }),
            [`Network connection refused (${diagnosticsHost}) · 0 of 1 hosts reachable · Port 10260`],
            [
                'Connection failed at Network connection (TCP)',
                `Network connection refused (${diagnosticsHost}:10260)`,
                'The TCP connection was refused. The service may be stopped or listening on a different port.',
                'Next: Check the port and that the database service or tunnel is running.',
                firewallSentence,
                supportLine,
            ],
        ),
        ['networkConnection'],
    ),
    // Review R6: the driver connected through another member while one seed refused the probe.
    'seed-refused-connected': withWrappedEvidence(
        finishedScenario(
            'stage0-run-seed-refused',
            withRows([
                {
                    id: 'networkConnection',
                    status: 'error',
                    segments: [
                        { kind: 'finding', title: 'Network connection refused', target: seedB },
                        { kind: 'reachable', reachable: 1, total: 2 },
                    ],
                    details: diagnosticsDetails(
                        [
                            diagnosticsFinding(
                                'error',
                                'Network connection refused',
                                'The TCP connection was refused. The service may be stopped or listening on a different port.',
                                `Check the port and that the database service or tunnel is running. ${firewallSentence}`,
                                [seedB],
                            ),
                        ],
                        [{ kind: 'tcpHost', host: seedB, port: 27017, failedAddresses: [{ address: '203.0.113.11' }] }],
                    ),
                },
            ]),
            diagnosticsConnectedCard,
            [`Network connection refused (${seedB}) · 1 of 2 hosts reachable`],
            [
                'Connection successful, but 1 check failed',
                attentionLine,
                'Network connection refused · Network connection (TCP)',
                detailsPointer,
            ],
            [supportLine, firewallSentence, ...serverFacts],
        ),
        ['networkConnection'],
    ),
    'auth-rejected-native': finishedScenario(
        'stage0-run-auth-rejected',
        afterAuthentication(
            {
                id: 'authentication',
                status: 'error',
                segments: [
                    { kind: 'authMethod', method: 'native' },
                    { kind: 'authMechanism', mechanism: 'SCRAM-SHA-256' },
                    { kind: 'credentialsRejected' },
                ],
                details: diagnosticsDetails(
                    [
                        diagnosticsFinding(
                            'error',
                            'Authentication rejected',
                            'The server rejected the selected authentication credentials.',
                            'Check the username and password, and the authentication database.',
                        ),
                    ],
                    [
                        {
                            kind: 'auth',
                            method: 'native',
                            mechanism: 'SCRAM-SHA-256',
                            mechanismNegotiated: true,
                            user: 'stage0user',
                            authSource: { value: 'admin', origin: 'default' },
                            stages: [{ stage: 'sendPassword', outcome: 'rejected' }],
                        },
                    ],
                ),
            },
            'dependencyFailed',
        ),
        diagnosticsCard(
            'failed',
            authenticationHeadline(
                'Authentication rejected',
                'The server rejected the selected authentication credentials.',
                'Check the username and password, and the authentication database.',
            ),
        ),
        ['Username and password · SCRAM-SHA-256 · Credentials rejected by the cluster'],
        [
            'Connection failed at Authentication',
            'The server rejected the selected authentication credentials.',
            'Next: Check the username and password, and the authentication database.',
            supportLine,
        ],
        ['A firewall or IP allowlist'],
    ),
    // WI-27 (decision 0047): the operator's unreachable server. TCP timed out on the only host and the
    // driver selected no server; the card leads with the TCP timeout, and the driver only corroborates it.
    'unreachable-host': withWrappedEvidence(
        diagnosticsScenario(
            diagnosticsRun('stage0-run-unreachable', {
                type: 'finished',
                rows: withRows([
                    {
                        id: 'connectionSettings',
                        status: 'done',
                        segments: [
                            { kind: 'scheme', scheme: 'mongodb' },
                            { kind: 'optionCount', count: 0 },
                        ],
                    },
                    {
                        id: 'serverAddress',
                        status: 'done',
                        segments: [{ kind: 'resolved', resolved: 1, total: 1 }],
                    },
                    {
                        id: 'networkConnection',
                        status: 'error',
                        segments: [
                            { kind: 'finding', title: unreachable.title, target: diagnosticsHost },
                            { kind: 'reachable', reachable: 0, total: 1 },
                            { kind: 'port', port: 27017 },
                        ],
                        details: diagnosticsDetails(
                            [
                                diagnosticsFinding(
                                    'error',
                                    unreachable.title,
                                    unreachable.explanation,
                                    unreachable.nextStep,
                                    [diagnosticsHost],
                                ),
                            ],
                            [{ kind: 'tcpHost', host: diagnosticsHost, port: 27017, failedAddresses: [] }],
                        ),
                    },
                    notChecked('secureConnection', 'networkConnection'),
                    notChecked('serverResponse', 'networkConnection'),
                    {
                        id: 'authentication',
                        status: 'error',
                        segments: [{ kind: 'authMethod', method: 'none' }, { kind: 'serverNotReached' }],
                        details: diagnosticsDetails(
                            [
                                diagnosticsFinding(
                                    'error',
                                    'No server selected',
                                    'The driver could not select a server before its time limit. This does not show that credentials were rejected.',
                                    `Review the per-server errors in the diagnostic report and check the cluster endpoints. If a connection timeout limited the attempt, change that connection setting before retrying. ${firewallSentence}`,
                                ),
                            ],
                            [{ kind: 'auth', method: 'none', stages: [] }],
                        ),
                    },
                    notChecked('databaseAccess', 'authentication'),
                ]),
                result: diagnosticsCard('failed', {
                    stoppedAtRow: 'networkConnection',
                    headline: { ...unreachable, target: `${diagnosticsHost}:27017` },
                    supporting: { title: 'No server selected', corroboration: 'serverSelection' },
                    firewallHint: true,
                    authenticated: false,
                }),
            }),
            [
                `${unreachable.title} (${diagnosticsHost}) · 0 of 1 hosts reachable · Port 27017`,
                'No authentication · Could not reach a server',
                'Connection failed at Network connection (TCP)',
            ],
            {
                assertions: [
                    cardText(
                        [
                            'Connection failed at Network connection (TCP)',
                            `${unreachable.title} (${diagnosticsHost}:27017)`,
                            unreachable.explanation,
                            'Next: Check the endpoint and network path, then run the diagnosis again.',
                            firewallSentence,
                            'The driver also could not reach a server.',
                            supportLine,
                        ],
                        [
                            'Connection failed at Authentication',
                            'No server selected',
                            'Also detected',
                            'Step timed out',
                            'credentials',
                        ],
                    ),
                    {
                        kind: 'text',
                        name: 'The TCP row names the timeout, not a generic "did not finish"',
                        selector: '#connectivity-checks-networkConnection',
                        includes: [`${unreachable.title} (${diagnosticsHost}) · 0 of 1 hosts reachable · Port 27017`],
                        excludes: ['Did not finish in time', 'Step timed out'],
                    },
                    {
                        kind: 'text',
                        name: 'The Authentication row says no server was reached, not a credential problem',
                        selector: '#connectivity-checks-authentication',
                        includes: ['No authentication · Could not reach a server'],
                        excludes: [literal('No authentication · No server selected')],
                    },
                ],
            },
        ),
        ['networkConnection'],
    ),
    // WI-27 (decision 0048): the operator's screenshot. Azure DocumentDB answered every probe with No
    // authentication, but the gateway refuses to list databases until the connection signs in.
    'no-auth-signin-required': diagnosticsScenario(
        diagnosticsRun('stage0-run-no-auth-signin', {
            type: 'finished',
            rows: withRows([
                {
                    id: 'connectionSettings',
                    status: 'done',
                    segments: [
                        { kind: 'scheme', scheme: 'mongodb+srv' },
                        { kind: 'optionCount', count: 2 },
                    ],
                    details: diagnosticsConnectedRows.find((row) => row.id === 'connectionSettings')?.details,
                },
                {
                    id: 'authentication',
                    status: 'done',
                    segments: [{ kind: 'authMethod', method: 'none' }],
                    details: diagnosticsDetails([], [{ kind: 'auth', method: 'none', stages: [] }]),
                },
                {
                    id: 'databaseAccess',
                    status: 'warning',
                    segments: [{ kind: 'ping', ms: 93 }, { kind: 'listingNeedsSignIn' }],
                    details: diagnosticsDetails(
                        [
                            diagnosticsFinding(
                                'warning',
                                signInRequired.title,
                                signInRequired.explanation,
                                signInRequired.nextStep,
                            ),
                        ],
                        [
                            {
                                kind: 'access',
                                commands: [
                                    { command: 'ping', outcome: 'ok' },
                                    { command: 'connectionStatus', outcome: 'signInRequired' },
                                    { command: 'listDatabases', outcome: 'signInRequired' },
                                    { command: 'buildInfo', outcome: 'ok' },
                                    { command: 'hello', outcome: 'ok' },
                                ],
                                pingMs: 93,
                                serverVersion: '7.0.0',
                            },
                        ],
                    ),
                },
            ]),
            result: diagnosticsCard('connected', {
                authenticated: false,
                signInRequired: true,
                headline: signInRequired,
                serverLine: { engineVersion: '0.107.0', apiVersion: '7.0', host: diagnosticsHost, pingMs: 93 },
            }),
        }),
        [
            'No authentication',
            'Ping 93 ms · Listing databases needs sign-in',
            'Connection works, but sign-in is required',
        ],
        {
            assertions: [
                cardText(
                    [
                        'Connection works, but sign-in is required',
                        signInRequired.explanation,
                        `Next: ${signInRequired.nextStep}`,
                    ],
                    [
                        'Connection successful',
                        'All checks passed',
                        attentionLine,
                        `${signInRequired.title} · Database access`,
                        detailsPointer,
                        supportLine,
                        ...serverFacts,
                    ],
                ),
                {
                    kind: 'text',
                    name: 'The Database access row warns that listing databases needs sign-in',
                    selector: '#connectivity-checks-databaseAccess',
                    includes: ['Ping 93 ms · Listing databases needs sign-in'],
                    excludes: [],
                },
                ...expandDetails('databaseAccess'),
                detailsText(
                    'databaseAccess',
                    [
                        signInRequired.title,
                        signInRequired.explanation,
                        'ping succeeded',
                        'connectionStatus requires sign-in',
                        'listDatabases requires sign-in',
                        'buildInfo succeeded',
                    ],
                    ['not supported', 'Unauthorized', 'not authenticated yet', '\\b13\\b'],
                    true,
                ),
            ],
        },
    ),
} as const satisfies Readonly<Record<string, Scenario<'connectionDiagnostics'>>>;

const documentViewBase = defaultScenario('documentView');
const documentEditReadiness = { ...documentViewBase.readiness, content: ['Save'] };
const saveDocumentPath = 'mongoClusters.documentView.saveDocument';
const disconnectedDocument = {
    reason: 'sessionEnded',
    title: 'Session ended',
    detail: 'Copy what you need and open a new tab.',
} as const;
const documentEditorName = 'Document Editor: Edit the document in JSON format';
const firstDocumentEdit = {
    action: 'replaceText',
    role: 'textbox',
    name: documentEditorName,
    value: '{"_id":"stage0-1","name":"First pending edit"}',
} as const;
const saveDocumentStep = { action: 'click', role: 'button', name: 'Save to the database' } as const;

const documentViewScenarios = {
    default: documentViewBase,
    add: {
        ...documentViewBase,
        config: { ...fixtures.documentView.config, mode: 'add' },
        readiness: { ...documentViewBase.readiness, content: ['Save', 'Reload'] },
        assertions: [
            {
                kind: 'attribute',
                name: 'Initial focus is Save with a visible Fluent indicator',
                selector: 'button[aria-label="Save to the database"]:focus[data-fui-focus-visible]',
                attribute: 'data-fui-focus-visible',
                expected: '',
            },
        ],
    },
    view: {
        ...documentViewBase,
        config: { ...fixtures.documentView.config, mode: 'view' },
        assertions: [
            {
                kind: 'attribute',
                name: 'Initial focus is Reload with a visible Fluent indicator',
                selector: 'button[aria-label="Reload document from the database"]:focus[data-fui-focus-visible]',
                attribute: 'data-fui-focus-visible',
                expected: '',
            },
            {
                kind: 'text',
                name: 'Collapse all works in the read-only editor',
                selector: '.monaco-editor .view-lines',
                includes: ['{'],
                excludes: ['Stage 0 document payload'],
                waitForText: true,
                steps: [
                    {
                        action: 'waitFor',
                        name: 'loaded document has a gutter arrow',
                        selector: '.monaco-editor .codicon-folding-expanded',
                    },
                    { action: 'click', role: 'button', name: 'Collapse all' },
                ],
            },
            {
                kind: 'text',
                name: 'Expand all restores the read-only document',
                selector: '.monaco-editor .view-lines',
                includes: ['Stage 0 document payload'],
                excludes: [],
                waitForText: true,
                steps: [{ action: 'click', role: 'button', name: 'Expand all' }],
            },
        ],
    },
    'structural-folding': {
        ...documentViewBase,
        readiness: documentEditReadiness,
        rpc: {
            ...documentViewBase.rpc,
            'mongoClusters.documentView.getDocumentById': {
                type: 'query',
                results: [
                    '{\n"nested": {\n"deeper": {\n"value": "fold-by-structure"\n}\n},\n"items": [\n"array-value"\n]\n}',
                ],
            },
        },
        assertions: [
            {
                kind: 'text',
                name: 'the editing view folds the nested object even without indentation',
                selector: '.monaco-editor .view-lines',
                includes: ['"nested"'],
                excludes: ['fold-by-structure'],
                waitForText: true,
                steps: [
                    {
                        action: 'waitFor',
                        name: 'root and nested gutter arrows',
                        selector: '.monaco-editor .margin-view-overlays > :nth-child(2) .codicon-folding-expanded',
                    },
                    { action: 'focus', role: 'textbox', name: documentEditorName },
                    { action: 'press', key: 'Control+Home' },
                    { action: 'press', key: 'ArrowDown' },
                    { action: 'press', key: 'Control+Shift+[' },
                ],
            },
            {
                kind: 'text',
                name: 'unfolding reveals the original nested value',
                selector: '.monaco-editor .view-lines',
                includes: ['"nested"', 'fold-by-structure'],
                excludes: [],
                waitForText: true,
                steps: [{ action: 'press', key: 'Control+Shift+]' }],
            },
            {
                kind: 'text',
                name: 'Collapse all hides the root document contents',
                selector: '.monaco-editor .view-lines',
                includes: ['{'],
                excludes: ['"nested"', 'fold-by-structure'],
                waitForText: true,
                steps: [{ action: 'click', role: 'button', name: 'Collapse all' }],
            },
            {
                kind: 'text',
                name: 'Collapse nested fields reopens the root without showing its unindented nested value',
                selector: '.monaco-editor .view-lines',
                includes: ['"nested"', '"items"'],
                excludes: ['"deeper"', 'fold-by-structure', 'array-value'],
                waitForText: true,
                steps: [{ action: 'click', role: 'button', name: 'Collapse nested fields' }],
            },
            {
                kind: 'text',
                name: 'Expand all restores the unchanged nested value',
                selector: '.monaco-editor .view-lines',
                includes: ['"nested"', 'fold-by-structure', 'array-value'],
                excludes: [],
                waitForText: true,
                steps: [{ action: 'click', role: 'button', name: 'Expand all' }],
            },
            {
                kind: 'attribute',
                name: 'folding does not mark a document dirty',
                selector: 'button[aria-label="Save to the database"]',
                attribute: 'disabled',
                expected: '',
            },
        ],
    },
    'disconnected-dirty': {
        ...documentViewBase,
        readiness: documentEditReadiness,
        rpc: {
            ...documentViewBase.rpc,
            [saveDocumentPath]: { type: 'mutation', results: [{ unavailable: disconnectedDocument }] },
            'common.reportEvent': { type: 'mutation', results: [], undefinedResult: true },
        },
        assertions: [
            {
                kind: 'attribute',
                name: 'preserves the mounted draft behind an inert overlay',
                selector: '.disconnectedOverlayBackground',
                attribute: 'inert',
                expected: '',
                steps: [
                    firstDocumentEdit,
                    saveDocumentStep,
                    { action: 'waitFor', name: 'disconnected overlay', selector: '.disconnectedOverlay' },
                ],
            },
            {
                kind: 'text',
                name: 'the rejected save does not replace the draft',
                selector: '.monaco-editor .view-lines',
                includes: ['First pending edit'],
                excludes: ['Stage 0 document payload'],
            },
        ],
    },
    'stale-save-after-reconnect': {
        ...documentViewBase,
        readiness: documentEditReadiness,
        rpc: {
            ...documentViewBase.rpc,
            [saveDocumentPath]: {
                type: 'mutation',
                hold: 'old-save',
                results: [{ documentId: '"stage0-1"', documentStringified: '{"name":"Old save reply"}' }],
            },
            'common.reportEvent': { type: 'mutation', results: [], undefinedResult: true },
            'mongoClusters.documentView.closeView': {
                type: 'mutation',
                results: [],
                undefinedResult: true,
            },
        },
        assertions: [
            {
                kind: 'attribute',
                name: 'a terminal notice preserves the editor and its draft',
                selector: '.disconnectedOverlayBackground',
                attribute: 'inert',
                expected: null,
                steps: [
                    firstDocumentEdit,
                    saveDocumentStep,
                    {
                        ...firstDocumentEdit,
                        value: '{"_id":"stage0-1","name":"Newer unsaved edit"}',
                    },
                    {
                        action: 'post',
                        name: 'disable Document View',
                        message: { type: 'documentView.connectionUnavailable', unavailable: disconnectedDocument },
                    },
                    { action: 'click', role: 'button', name: 'Dismiss notice' },
                ],
            },
            {
                kind: 'stableText',
                name: 'the old save reply cannot overwrite the newer edit',
                selector: '.monaco-editor .view-lines',
                steps: [{ action: 'releaseReply', tag: 'old-save', waitForRender: true }],
            },
            {
                kind: 'attribute',
                name: 'the newer edit stays dirty and terminal Save stays disabled',
                selector: 'button[aria-label="Save to the database"]',
                attribute: 'disabled',
                expected: '',
            },
            {
                kind: 'calls',
                name: 'the terminal tab never calls recovery or submits the newer draft',
                path: saveDocumentPath,
                count: 1,
                checkInput: false,
                steps: [],
            },
            {
                kind: 'calls',
                name: 'the terminal tab never calls the close RPC without confirmation',
                path: 'mongoClusters.documentView.closeView',
                count: 0,
                checkInput: false,
                steps: [],
            },
        ],
    },
} as const satisfies Readonly<Record<string, Scenario<'documentView'>>>;

const clusterDashboardBase = defaultScenario('clusterDashboard');
const clusterDashboardScenarios = {
    default: {
        ...clusterDashboardBase,
        assertions: [
            ...(clusterDashboardBase.assertions ?? []),
            {
                kind: 'text',
                name: 'a healthy poll keeps the Dashboard connected',
                selector: '.dashboardConnectionStatus',
                includes: ['Connected'],
                excludes: ['Disconnected'],
            },
        ],
    },
    'recoverable-health-polls': {
        ...clusterDashboardBase,
        config: { ...fixtures.clusterDashboard.config, refreshIntervalMs: 25 },
        readiness: { ...clusterDashboardBase.readiness, content: ['Disconnected'] },
        rpc: {
            ...clusterDashboardBase.rpc,
            'clusterDashboard.measureRtt': {
                ...fixtures.clusterDashboard.rpc['clusterDashboard.measureRtt'],
                afterFirst: {
                    results: [
                        {
                            unavailable: {
                                reason: 'unreachable',
                                title: 'Connection lost',
                                detail: 'Check the network or server.',
                            },
                        },
                    ],
                },
            },
            'common.displayErrorMessage': { type: 'mutation', results: [], undefinedResult: true },
        },
        assertions: [
            {
                kind: 'text',
                name: 'repeated failures are recorded in the connection status',
                selector: '.dashboardConnectionStatus',
                includes: ['Disconnected'],
                excludes: [],
            },
            {
                kind: 'attribute',
                name: 'recoverable poll failures do not show the terminal notice',
                selector: '.disconnectedOverlayBackground',
                attribute: 'inert',
                expected: null,
            },
            {
                kind: 'calls',
                name: 'background recoverable poll failures do not toast',
                path: 'common.displayErrorMessage',
                count: 0,
                checkInput: false,
                steps: [],
            },
        ],
    },
    disconnected: {
        ...clusterDashboardBase,
        config: { ...fixtures.clusterDashboard.config, refreshIntervalMs: 2000 },
        readiness: { ...clusterDashboardBase.readiness, content: ['stage0_inventory'] },
        rpc: {
            ...clusterDashboardBase.rpc,
            'clusterDashboard.measureRtt': {
                ...fixtures.clusterDashboard.rpc['clusterDashboard.measureRtt'],
                hold: 'old-health-poll',
            },
            'clusterDashboard.closeView': { type: 'mutation', results: [], undefinedResult: true },
        },
        assertions: [
            {
                kind: 'attribute',
                name: 'keeps the dashboard mounted behind the unavailable overlay',
                selector: '.disconnectedOverlayBackground',
                attribute: 'inert',
                expected: '',
                steps: [
                    {
                        action: 'fill',
                        role: 'searchbox',
                        name: 'Filter databases by name',
                        value: 'stage0',
                    },
                    {
                        action: 'post',
                        name: 'disable Cluster Dashboard',
                        message: {
                            type: 'clusterDashboard.connectionUnavailable',
                            unavailable: disconnectedDocument,
                        },
                    },
                    { action: 'waitFor', name: 'disconnected overlay', selector: '.disconnectedOverlay' },
                    { action: 'releaseReply', tag: 'old-health-poll', waitForRender: true },
                ],
            },
            {
                kind: 'text',
                name: 'keeps the last inventory and filter visible',
                selector: '.inventoryPanel',
                includes: ['stage0_inventory'],
                excludes: [],
            },
            {
                kind: 'attribute',
                name: 'keeps the inventory filter',
                selector: 'input[aria-label="Filter databases by name"]',
                attribute: 'value',
                expected: 'stage0',
            },
            {
                kind: 'attribute',
                name: 'dismissing the notice exposes the retained inventory for copying only',
                selector: '.disconnectedOverlayBackground',
                attribute: 'inert',
                expected: null,
                steps: [{ action: 'click', role: 'button', name: 'Dismiss notice' }],
            },
            {
                kind: 'calls',
                name: 'the retained Dashboard never calls close after reconnect',
                path: 'clusterDashboard.closeView',
                count: 0,
                checkInput: false,
                steps: [],
            },
        ],
    },
} as const satisfies Readonly<Record<string, Scenario<'clusterDashboard'>>>;

const collectionQueryPath = 'mongoClusters.collectionView.runFindQuery';
const collectionTablePath = 'mongoClusters.collectionView.getCurrentPageAsTable';
const collectionFilterName = 'Filter: Enter the DocumentDB query filter';
const collectionFilterSelector = `.monaco-editor:has([aria-label="${collectionFilterName}"]) .view-lines`;
const collectionFilter = {
    action: 'replaceText',
    role: 'textbox',
    name: collectionFilterName,
    value: '{"name":"Alpha"}',
} as const;
const runCollectionQuery = {
    action: 'click',
    role: 'button',
    name: 'Find Query: execute the current editor values',
} as const;
const collectionSignInRequired = {
    reason: 'signInRequired',
    title: 'Sign-in required',
    detail: 'Sign in from the connection tree.',
} as const;
const collectionViewLifecycleScenarios = {
    'disconnected-signInRequired': {
        ...collectionViewBase,
        rpc: {
            ...collectionViewBase.rpc,
            [collectionQueryPath]: {
                ...fixtures.collectionView.rpc[collectionQueryPath],
                afterFirst: { results: [{ unavailable: collectionSignInRequired }] },
            },
            'mongoClusters.collectionView.closeView': {
                type: 'mutation',
                results: [],
                undefinedResult: true,
            },
            'mongoClusters.collectionView.copyQueryToClipboard': {
                type: 'mutation',
                results: [null],
            },
            'common.confirm': { type: 'mutation', results: [{ confirmed: false }] },
            'common.displayErrorMessage': { type: 'mutation', results: [], undefinedResult: true },
            'common.reportEvent': { type: 'mutation', results: [], undefinedResult: true },
        },
        assertions: [
            {
                kind: 'attribute',
                name: 'a recoverable failure keeps the same query and controls live',
                selector: '.disconnectedOverlayBackground',
                attribute: 'inert',
                expected: null,
                steps: [
                    collectionFilter,
                    runCollectionQuery,
                    {
                        action: 'waitFor',
                        name: 'actionable sign-in error reaches the host',
                        selector: '.collectionView',
                    },
                ],
            },
            {
                kind: 'text',
                name: 'retains the filter text',
                selector: collectionFilterSelector,
                includes: ['"name":"Alpha"'],
                excludes: [],
            },
            {
                kind: 'calls',
                name: 'the failed query surfaces one actionable repair error',
                path: 'common.displayErrorMessage',
                count: 1,
                checkInput: true,
                input: {
                    message: 'Sign-in required',
                    modal: false,
                    cause: 'Sign in from the connection tree.',
                },
                steps: [],
            },
            {
                kind: 'text',
                name: 'the filter can still be copied after dismissal',
                selector: collectionFilterSelector,
                includes: ['"name":"Alpha"'],
                excludes: [],
            },
            {
                kind: 'calls',
                name: 'Copy Query works while the connection is unavailable',
                path: 'mongoClusters.collectionView.copyQueryToClipboard',
                count: 1,
                checkInput: false,
                steps: [{ action: 'click', role: 'button', name: 'Copy Query' }],
            },
            {
                kind: 'calls',
                name: 'the next explicit query runs once in the same tab after repair',
                path: collectionQueryPath,
                count: 3,
                checkInput: false,
                steps: [runCollectionQuery],
            },
            {
                kind: 'calls',
                name: 'recoverable failures never call the close RPC',
                path: 'mongoClusters.collectionView.closeView',
                count: 0,
                checkInput: false,
                steps: [],
            },
        ],
    },
    'stale-page-after-disconnect': {
        ...collectionViewBase,
        rpc: {
            ...collectionViewBase.rpc,
            [collectionTablePath]: {
                ...fixtures.collectionView.rpc[collectionTablePath],
                afterFirst: {
                    results: [{ ...fixtures.collectionView.rpc[collectionTablePath].results[0], rows: [] }],
                    hold: 'late-page',
                },
            },
            'common.reportEvent': { type: 'mutation', results: [], undefinedResult: true },
        },
        assertions: [
            {
                kind: 'calls',
                name: 'the next-page query starts before disconnect',
                path: collectionQueryPath,
                count: 2,
                checkInput: false,
                steps: [collectionFilter, { action: 'click', role: 'button', name: 'Go to next page' }],
            },
            {
                kind: 'stableText',
                name: 'applied rows survive a disconnect and a late page reply',
                requiresGrid: 'grid',
                selector: '[role="grid"]',
                steps: [
                    {
                        action: 'post',
                        name: 'disable Collection View',
                        message: { type: 'collectionView.connectionUnavailable', unavailable: disconnectedDocument },
                    },
                    { action: 'waitFor', name: 'the disconnect overlay', selector: '.disconnectedOverlay' },
                    { action: 'releaseReply', tag: 'late-page', waitForRender: true },
                ],
            },
            {
                kind: 'text',
                name: 'the late reply does not change the displayed disconnect reason',
                selector: '.disconnectedOverlay',
                includes: ['Session ended', 'Copy what you need and open a new tab.'],
                excludes: ['Retry sign-in'],
            },
        ],
    },
} as const satisfies Readonly<Record<string, Scenario<'collectionView'>>>;

export const scenarios = {
    collectionView: {
        default: collectionViewBase,
        'mixed-types': collectionViewScenario('mixed-types'),
        'missing-vs-null': collectionViewScenario('missing-vs-null'),
        heterogeneous: collectionViewScenario('heterogeneous'),
        'deep-nesting': collectionViewScenario('deep-nesting'),
        arrays: collectionViewScenario('arrays'),
        'page-500': collectionViewScenario('page-500'),
        'table-15-columns': collectionViewScenario('table-15-columns'),
        'table-16-columns': collectionViewScenario('table-16-columns'),
        'table-50-columns': collectionViewScenario('table-50-columns'),
        'wide-table': collectionViewScenario('wide-table'),
        'html-values': collectionViewScenario('html-values'),
        empty: {
            ...collectionViewScenario('empty'),
            readiness: { ...collectionViewPresetReadiness, content: ['Documents', 'No results found'] },
        },
        'no-id': collectionViewScenario('no-id'),
        'first-load': collectionViewScenario('first-load'),
        'step-in': collectionViewScenario('step-in'),
        selection: collectionViewScenario('selection'),
        identity: collectionViewScenario('identity'),
        'late-delete': collectionViewScenario('late-delete'),
        'late-query': collectionViewScenario('late-query'),
        'loading-to-results': collectionViewScenario('loading-to-results'),
        paging: collectionViewScenario('paging'),
        ...collectionViewLifecycleScenarios,
    },
    documentView: documentViewScenarios,
    clusterDashboard: clusterDashboardScenarios,
    atlasCredentials: { default: defaultScenario('atlasCredentials', atlasSteps) },
    connectionDiagnostics: diagnosticsScenarios,
    localQuickStart: {
        default: defaultScenario('localQuickStart', continueSteps),
        introduction: {
            config: base.config,
            rpc: base.rpc,
            readiness: {
                content: [
                    'Develop and test locally',
                    'DocumentDB Local gives you an open-source, fully MongoDB-compatible database for local development and testing.',
                    'Set up DocumentDB locally for development and testing with Docker or Podman.',
                    'Check your container engine',
                    'Confirms Docker or Podman is installed and can run Linux containers on this machine. You choose a preferred engine in the next step; setup uses the other if it is not installed.',
                    'Continue',
                ],
                selectors: ['h2'],
                noProgressbar: true,
            },
        },
        configure: {
            config: base.config,
            rpc: {
                ...base.rpc,
                'common.openUrl': { type: 'mutation', results: [true] },
            } as const satisfies TypedRpcFixtures,
            steps: continueSteps,
            readiness: {
                content: ['Configure setup', '10260', 'Start DocumentDB Local'],
                selectors: ['table'],
                noProgressbar: true,
            },
            assertions: [
                {
                    kind: 'calls',
                    name: 'The privacy statement link opens the DocumentDB Local privacy statement',
                    path: 'common.openUrl',
                    input: { url: 'https://github.com/documentdb/documentdb/blob/main/documentdb-local/PRIVACY.md' },
                    count: 1,
                    steps: [{ action: 'click', role: 'button', name: 'Open DocumentDB Local privacy statement' }],
                },
            ],
        },
        'configure-engine-default': {
            config: base.config,
            rpc: base.rpc,
            steps: [...continueSteps, { action: 'click', role: 'button', name: 'Change the container engine' }],
            readiness: {
                content: ['Configure setup', 'Container engine', 'Docker', 'Podman'],
                selectors: ['input[value="docker"]:checked', 'input[value="podman"]:not(:disabled)'],
                noProgressbar: true,
            },
            assertions: [
                {
                    kind: 'text',
                    name: 'Configure offers only the preference and static fallback explanation',
                    selector: 'table',
                    includes: [
                        'Container engine',
                        'Docker',
                        'Podman',
                        'Setup uses your preferred engine if installed, or the other one otherwise.',
                    ],
                    excludes: ['Found', 'Not found on PATH', 'Detected', 'CLI', 'Runs on this machine'],
                },
                {
                    kind: 'calls',
                    name: 'Opening Configure does not check readiness',
                    path: 'localQuickStart.getDockerStatus',
                    input: undefined,
                    count: 0,
                    steps: [],
                },
                {
                    kind: 'calls',
                    name: 'Opening Configure does not start an engine',
                    path: 'localQuickStart.startDockerProvider',
                    input: undefined,
                    count: 0,
                    steps: [],
                },
            ],
        },
        'configure-engine-choice': {
            config: base.config,
            rpc: {
                ...base.rpc,
                'localQuickStart.startQuickStart': { type: 'subscription', results: [], keepOpen: true },
            },
            steps: [
                ...continueSteps,
                { action: 'click', role: 'button', name: 'Change the container engine' },
                { action: 'click', role: 'radio', name: 'Podman' },
                { action: 'click', role: 'button', name: 'Back' },
                { action: 'click', role: 'button', name: 'Continue' },
            ],
            readiness: {
                content: ['Configure setup', 'Container engine', 'Podman'],
                selectors: ['input[value="podman"]:checked', 'input[value="docker"]:not(:disabled)'],
                noProgressbar: true,
            },
            assertions: [
                {
                    kind: 'text',
                    name: 'The Podman preference is not an availability prediction',
                    selector: 'table',
                    includes: ['Container engine', 'Podman'],
                    excludes: ['Found', 'Not found on PATH', 'Detected', 'CLI'],
                },
                {
                    kind: 'calls',
                    name: 'Changing preference and navigating does not check readiness',
                    path: 'localQuickStart.getDockerStatus',
                    input: undefined,
                    count: 0,
                    steps: [],
                },
                {
                    kind: 'calls',
                    name: 'Changing preference does not start an engine',
                    path: 'localQuickStart.startDockerProvider',
                    input: undefined,
                    count: 0,
                    steps: [],
                },
                {
                    kind: 'calls',
                    name: 'Execution receives the unchanged Podman preference',
                    path: 'localQuickStart.startQuickStart',
                    input: { preferredEngine: 'podman', port: 10260 },
                    count: 1,
                    steps: [
                        { action: 'click', role: 'button', name: 'Start DocumentDB Local' },
                        { action: 'click', role: 'button', name: 'Cancel' },
                    ],
                },
                {
                    kind: 'text',
                    name: 'The submitted Podman preference remains selected after cancelling the empty setup stream',
                    selector: 'table',
                    includes: ['Container engine', 'Podman'],
                    excludes: ['Found', 'Not found on PATH', 'Detected', 'CLI'],
                },
            ],
        },
        'configure-engine-recreate': {
            config: base.config,
            rpc: {
                ...base.rpc,
                'localQuickStart.getWizardContext': {
                    type: 'query',
                    results: [
                        {
                            status: { state: InstanceState.Stopped, missing: true },
                            busy: false,
                            canReuseExistingData: true,
                            suggestedPort: 10260,
                            existingInstance: { ownerEngine: 'podman' },
                            savedImagePinned: true,
                        },
                    ],
                },
                'localQuickStart.onInstanceChanged': {
                    type: 'subscription',
                    results: [
                        {
                            status: { state: InstanceState.Stopped, missing: true },
                            canReuseExistingData: true,
                            savedImagePinned: true,
                        },
                    ],
                    keepOpen: true,
                },
            },
            steps: continueSteps,
            readiness: {
                content: ['Configure recreation', 'Podman, used by the existing instance', 'Recreate container'],
                selectors: ['table'],
                noProgressbar: true,
            },
            assertions: [
                {
                    kind: 'text',
                    name: 'The existing engine is read-only, with no detected availability',
                    selector: 'table',
                    includes: ['Container engine', 'Podman, used by the existing instance', 'Saved image'],
                    excludes: ['Found', 'Not found on PATH', 'Detected', 'Preferred container engine'],
                },
                {
                    kind: 'attribute',
                    name: 'Recreate has no engine editor',
                    selector: '[aria-label="Change the container engine"]',
                    attribute: 'aria-expanded',
                    expected: null,
                },
                {
                    kind: 'calls',
                    name: 'Reading the recorded engine does not check readiness',
                    path: 'localQuickStart.getDockerStatus',
                    input: undefined,
                    count: 0,
                    steps: [],
                },
                {
                    kind: 'calls',
                    name: 'Reading the recorded engine does not start an engine',
                    path: 'localQuickStart.startDockerProvider',
                    input: undefined,
                    count: 0,
                    steps: [],
                },
            ],
        },
        provisioning: {
            config: base.config,
            rpc: {
                ...base.rpc,
                'localQuickStart.startQuickStart': {
                    type: 'subscription',
                    results: [
                        { stage: 'checking', status: 'done', dockerReadiness: readyDocker.readiness },
                        {
                            stage: 'pulling',
                            status: 'active',
                            facts: {
                                kind: 'pulling',
                                imageRef: 'ghcr.io/documentdb/documentdb-local:latest',
                                imageOrigin: 'custom',
                                progress: 'Downloading layer one',
                            },
                        },
                    ],
                    keepOpen: true,
                },
            },
            steps: setupSteps,
            readiness: {
                content: [
                    'Setting up DocumentDB Local',
                    'Checking container engine',
                    'Preparing image',
                    'Engine output: Downloading layer one',
                    'View setup log',
                ],
                selectors: ['[aria-label="Setup progress"] [role="listitem"]:nth-child(2) .fui-Spinner'],
                noProgressbar: false,
            },
            assertions: [
                {
                    kind: 'text',
                    name: 'Active pull shows literal engine activity instead of the image without invented totals',
                    selector: '[aria-label="Setup progress"] [role="listitem"]:nth-child(2)',
                    includes: ['Engine output: Downloading layer one'],
                    excludes: [
                        ...privateDetails,
                        'Image ghcr.io/documentdb/documentdb-local:latest',
                        'Custom tag',
                        '\\b\\d+\\s*%',
                        '\\b\\d+\\s*(?:MB|GB)\\b',
                    ],
                },
                {
                    kind: 'attribute',
                    name: 'Active pull has no Details disclosure',
                    selector: '[aria-label="Details for Preparing image"]',
                    attribute: 'aria-expanded',
                    expected: null,
                },
            ],
        },
        success: {
            config: base.config,
            rpc: {
                ...base.rpc,
                'localQuickStart.startQuickStart': {
                    type: 'subscription',
                    results: [
                        ...completedStages,
                        { stage: 'waiting', status: 'done' },
                        {
                            stage: 'done',
                            status: 'done',
                            message: { key: 'instanceRunning', port: 10260 },
                            boundPort: 10260,
                        },
                    ],
                },
            },
            steps: setupSteps,
            readiness: {
                content: ['DocumentDB Local is ready', 'Checking container engine', 'All set', 'Open Connection'],
                selectors: ['h2'],
                noProgressbar: true,
            },
        },
        'success-details': {
            config: base.config,
            rpc: {
                ...base.rpc,
                'localQuickStart.startQuickStart': { type: 'subscription', results: detailedStages },
            },
            steps: setupSteps,
            readiness: {
                content: ['DocumentDB Local is ready', 'All set', ...quickStartRows],
                noProgressbar: true,
            },
            assertions: [
                ...quickStartRows.map(
                    (label): ScenarioAssertion => ({
                        kind: 'attribute',
                        name: `${label} Details starts collapsed`,
                        selector: `[aria-label="Details for ${label}"]`,
                        attribute: 'aria-expanded',
                        expected: 'false',
                    }),
                ),
                ...[
                    'Docker CLI 27.0.0 found',
                    'Updated',
                    'Container vscode-documentdb-local',
                    'Running on port 10260',
                    'Accepting connections on localhost:10260',
                ].map(
                    (summary, index): ScenarioAssertion => ({
                        kind: 'text',
                        name: `${quickStartRows[index]} has a factual summary`,
                        selector: `[aria-label="Completed setup steps"] [role="listitem"]:nth-child(${index + 1})`,
                        includes: [summary],
                        excludes: privateDetails,
                    }),
                ),
                ...quickStartRows.flatMap((label, index): ScenarioAssertion[] => [
                    {
                        kind: 'attribute',
                        name: `${label} Details expands`,
                        selector: `[aria-label="Details for ${label}"]`,
                        attribute: 'aria-expanded',
                        expected: 'true',
                        steps: [{ action: 'click', role: 'button', name: `Details for ${label}` }],
                    },
                    {
                        kind: 'text',
                        name: `${label} shows its evidence`,
                        selector: `[aria-label="Completed setup steps"] [role="listitem"]:nth-child(${index + 1}) [role="region"][aria-labelledby]`,
                        includes: [
                            [
                                'Engine is ready',
                                'Docker CLI',
                                '27.0.0',
                                'Engine',
                                'Endpoint',
                                'Docker Engine',
                                'Port',
                                '10260',
                                'Free on 127.0.0.1',
                            ],
                            [
                                'Image',
                                'ghcr.io/documentdb/documentdb-local:latest',
                                'Updated',
                                'Image ID',
                                'Previous image ID',
                                'Digest',
                                '1.0.0',
                            ],
                            [
                                'vscode-documentdb-local',
                                'Container ID',
                                'sha256:12345',
                                'localhost:10260',
                                'vscode-documentdb-local-data',
                                'documentdb',
                                '(hidden)',
                            ],
                            ['State', 'Running', 'Bound port', '10260', 'Streaming to the setup log'],
                            [
                                'Endpoint',
                                'localhost:10260',
                                '2 attempts',
                                'wire 21',
                                'Sample data',
                                'Loaded',
                                'DocumentDB Local',
                            ],
                        ][index],
                        excludes: [
                            ...privateDetails,
                            ...(index === 0 ? checkingNotes : []),
                            ...(index === 4 ? ['DocumentDB version', 'Image version'] : []),
                        ],
                    },
                ]),
                {
                    kind: 'text',
                    name: 'The expanded setup contains no credentials, URI or environment values',
                    selector: 'body',
                    includes: ['All set'],
                    excludes: privateDetails,
                },
            ],
        },
        'both-clis-found': {
            config: base.config,
            rpc: {
                ...base.rpc,
                'localQuickStart.startQuickStart': {
                    type: 'subscription',
                    results: detailedStages.map((event) =>
                        event.stage === 'checking'
                            ? {
                                  ...event,
                                  dockerReadiness: {
                                      ...readyDocker.readiness,
                                      cliOnPath: { docker: true, podman: true },
                                  },
                              }
                            : event,
                    ),
                },
            },
            steps: setupSteps,
            readiness: { content: ['DocumentDB Local is ready', 'Docker CLI 27.0.0 found'], noProgressbar: true },
            assertions: [
                {
                    kind: 'attribute',
                    name: 'Checking Details expands',
                    selector: '[aria-label="Details for Checking container engine"]',
                    attribute: 'aria-expanded',
                    expected: 'true',
                    steps: [{ action: 'click', role: 'button', name: 'Details for Checking container engine' }],
                },
                {
                    kind: 'text',
                    name: 'Both CLI executables found, only selected Docker checked',
                    selector: '[aria-label="Completed setup steps"] [role="listitem"]:first-child [role="region"]',
                    includes: [
                        'Docker CLI',
                        'Found, version 27.0.0',
                        'Podman CLI',
                        'Found on PATH, not checked',
                        'Engine',
                        'Reachable',
                        'Endpoint',
                        'Unix socket',
                    ],
                    excludes: [...privateDetails, ...checkingNotes, 'Podman CLI Found, version'],
                },
            ],
        },
        'setup-engine-fallback': {
            config: base.config,
            rpc: {
                ...base.rpc,
                'localQuickStart.startQuickStart': {
                    type: 'subscription',
                    results: detailedStages.map((event) =>
                        event.stage === 'checking'
                            ? {
                                  ...event,
                                  dockerReadiness: {
                                      ...readyDocker.readiness,
                                      cli: 'podman',
                                      preferredEngine: 'docker',
                                      cliFallback: true,
                                      cliOnPath: { docker: false, podman: true },
                                      cliVersion: '5.8.3',
                                      engine: 'podman',
                                      engineEvidence: 'selectedCli',
                                      provider: 'podman',
                                  },
                              }
                            : event,
                    ),
                },
            },
            steps: setupSteps,
            readiness: {
                content: ['DocumentDB Local is ready', 'Podman 5.8.3 (Docker not found)'],
                noProgressbar: true,
            },
            assertions: [
                {
                    kind: 'text',
                    name: 'The checking summary names the selected engine and actual fallback',
                    selector: '[aria-label="Completed setup steps"] [role="listitem"]:first-child',
                    includes: ['Podman 5.8.3 (Docker not found)'],
                    excludes: ['Podman CLI 5.8.3 found'],
                },
                {
                    kind: 'attribute',
                    name: 'Checking Details expands',
                    selector: '[aria-label="Details for Checking container engine"]',
                    attribute: 'aria-expanded',
                    expected: 'true',
                    steps: [{ action: 'click', role: 'button', name: 'Details for Checking container engine' }],
                },
                {
                    kind: 'order',
                    name: 'The executed preference is next to the selected command and both CLI facts',
                    selector:
                        '[aria-label="Completed setup steps"] [role="listitem"]:first-child [role="region"] dl > div:nth-child(n+2):nth-child(-n+4) dt',
                    texts: ['Preferred engine', 'Podman CLI', 'Docker CLI'],
                },
                {
                    kind: 'text',
                    name: 'Details records the execution fallback and both PATH facts',
                    selector: '[aria-label="Completed setup steps"] [role="listitem"]:first-child [role="region"]',
                    includes: [
                        'Preferred engine',
                        'Docker · not found, used Podman',
                        'Podman CLI',
                        'Found, version 5.8.3',
                        'Docker CLI',
                        'Not found',
                    ],
                    excludes: [...privateDetails, ...checkingNotes, 'Docker CLI Found'],
                },
                {
                    kind: 'calls',
                    name: 'Execution carries its checking snapshot without a post-check query',
                    path: 'localQuickStart.getDockerStatus',
                    input: undefined,
                    count: 0,
                    steps: [],
                },
                {
                    kind: 'calls',
                    name: 'Fallback does not start another engine automatically',
                    path: 'localQuickStart.startDockerProvider',
                    input: undefined,
                    count: 0,
                    steps: [],
                },
            ],
        },
        'podman-selected': {
            config: base.config,
            rpc: {
                ...base.rpc,
                'localQuickStart.startQuickStart': {
                    type: 'subscription',
                    results: detailedStages.map((event) =>
                        event.stage === 'checking'
                            ? {
                                  ...event,
                                  dockerReadiness: {
                                      ...readyDocker.readiness,
                                      cli: 'podman',
                                      cliOnPath: { docker: false, podman: true },
                                      cliVersion: '5.0.0',
                                      provider: 'podman',
                                  },
                              }
                            : event,
                    ),
                },
            },
            steps: setupSteps,
            readiness: { content: ['DocumentDB Local is ready', 'Podman CLI 5.0.0 found'], noProgressbar: true },
            assertions: [
                {
                    kind: 'attribute',
                    name: 'Checking Details expands',
                    selector: '[aria-label="Details for Checking container engine"]',
                    attribute: 'aria-expanded',
                    expected: 'true',
                    steps: [{ action: 'click', role: 'button', name: 'Details for Checking container engine' }],
                },
                {
                    kind: 'text',
                    name: 'Selected Podman and absent Docker have truthful evidence',
                    selector: '[aria-label="Completed setup steps"] [role="listitem"]:first-child [role="region"]',
                    includes: [
                        'Podman CLI',
                        'Found, version 5.0.0',
                        'Docker CLI',
                        'Not found',
                        'Engine',
                        'Reachable',
                        'Endpoint',
                        'Unix socket',
                    ],
                    excludes: [...privateDetails, ...checkingNotes, 'Docker CLI Found'],
                },
            ],
        },
        'podman-machine-starting-initial': {
            config: base.config,
            rpc: {
                ...base.rpc,
                'localQuickStart.getDockerStatus': {
                    type: 'query',
                    results: [{ ...readyDocker, readiness: readyPodmanMachine }],
                },
                'localQuickStart.startQuickStart': {
                    type: 'subscription',
                    results: [{ stage: 'checking', status: 'error', dockerReadiness: startingPodmanMachine }],
                },
            },
            steps: podmanSetupSteps,
            readiness: {
                content: ['Ready to set up', 'Continue setup', 'Podman CLI 6.0.2 found'],
                noProgressbar: true,
            },
            assertions: [
                {
                    kind: 'sequence',
                    name: 'An already-starting Podman machine automatically enters the wait before becoming ready',
                    milestones: ['.fui-MessageBar [role="progressbar"]'],
                    minimumGapMs: 0,
                    minimumSpanMs: 0,
                },
                {
                    kind: 'text',
                    name: 'Read-only polling ends with Podman ready without starting setup again',
                    selector: 'body',
                    includes: ['Ready to set up', 'Continue setup', 'Podman CLI 6.0.2 found'],
                    excludes: ['Stop waiting', 'Waiting 00:', 'Podman could not be started'],
                },
                {
                    kind: 'calls',
                    name: 'An already-starting Podman machine never receives a startup mutation',
                    path: 'localQuickStart.startDockerProvider',
                    input: undefined,
                    count: 0,
                    steps: [],
                },
            ],
        },
        'podman-machine-stopped-mac': {
            config: base.config,
            rpc: {
                ...base.rpc,
                'localQuickStart.getDockerStatus': {
                    type: 'query',
                    results: [{ ...readyDocker, readiness: readyPodmanMachine }],
                },
                'localQuickStart.startQuickStart': {
                    type: 'subscription',
                    results: [{ stage: 'checking', status: 'error', dockerReadiness: stoppedPodmanMachine }],
                },
            },
            steps: [
                ...podmanSetupSteps,
                { action: 'click', role: 'button', name: 'Start Podman machine' },
                { action: 'click', role: 'button', name: 'Stop waiting' },
                { action: 'click', role: 'button', name: 'Start Podman machine' },
            ],
            readiness: {
                content: ['Ready to set up', 'Continue setup', 'Podman CLI 6.0.2 found'],
                noProgressbar: true,
            },
            assertions: [
                {
                    kind: 'sequence',
                    name: 'The selected Podman machine enters the existing wait without a Docker action',
                    milestones: ['.fui-MessageBar [role="progressbar"]'],
                    minimumGapMs: 0,
                    minimumSpanMs: 0,
                },
                {
                    kind: 'calls',
                    name: 'Only an explicit click starts the selected Podman machine',
                    path: 'localQuickStart.startDockerProvider',
                    input: { preferredEngine: 'podman', expectedAction: 'startPodmanMachine' },
                    count: 2,
                    steps: [],
                },
                {
                    kind: 'calls',
                    name: 'Stopping the wait does not send another startup action',
                    path: 'localQuickStart.startDockerProvider',
                    input: { preferredEngine: 'podman', expectedAction: 'startPodmanMachine' },
                    count: 2,
                    steps: [],
                },
                {
                    kind: 'text',
                    name: 'Cancel stops waiting without claiming the machine was stopped',
                    selector: 'body',
                    includes: ['Ready to set up', 'Continue setup', 'Podman CLI 6.0.2 found'],
                    excludes: [
                        'Waiting 00:',
                        'Podman could not be started',
                        'Podman machine was stopped',
                        'Start Docker Desktop',
                    ],
                },
            ],
        },
        'podman-linux-socket-down': {
            config: base.config,
            rpc: {
                ...base.rpc,
                'localQuickStart.getDockerStatus': {
                    type: 'query',
                    results: [{ ...readyDocker, readiness: linuxPodmanSocketDown }],
                },
                'localQuickStart.startQuickStart': {
                    type: 'subscription',
                    results: [{ stage: 'checking', status: 'error', dockerReadiness: linuxPodmanSocketDown }],
                },
            },
            steps: podmanSetupSteps,
            readiness: {
                content: ['Start the Podman user socket', 'systemctl --user start podman.socket', 'Copy'],
                noProgressbar: true,
            },
            assertions: [
                {
                    kind: 'text',
                    name: 'Linux offers Podman socket guidance, never a machine or Docker start',
                    selector: 'body',
                    includes: ['systemctl --user start podman.socket', 'Copy'],
                    excludes: ['Start Podman machine', 'Start Docker Desktop', 'sudo systemctl start docker'],
                },
                {
                    kind: 'calls',
                    name: 'A Linux Podman failure never launches a local machine',
                    path: 'localQuickStart.startDockerProvider',
                    input: undefined,
                    count: 0,
                    steps: [],
                },
                {
                    kind: 'calls',
                    name: 'Copy requests only the approved Podman socket command',
                    path: 'localQuickStart.copyRecoveryCommand',
                    input: { id: 'linuxStartPodmanSocket' },
                    count: 1,
                    steps: [{ action: 'click', role: 'button', name: 'Copy' }],
                },
            ],
        },
        'podman-wsl-windows-machine': {
            config: base.config,
            rpc: {
                ...base.rpc,
                'localQuickStart.getDockerStatus': {
                    type: 'query',
                    results: [{ ...readyDocker, readiness: wslWindowsPodmanMachineDown }],
                },
                'localQuickStart.startQuickStart': {
                    type: 'subscription',
                    results: [{ stage: 'checking', status: 'error', dockerReadiness: wslWindowsPodmanMachineDown }],
                },
            },
            steps: podmanSetupSteps,
            readiness: {
                content: [
                    'Podman in this WSL distribution uses the Podman machine "podman-machine-default" on Windows',
                    'podman machine start podman-machine-default',
                    'Run in a Windows terminal',
                    'Copy',
                ],
                noProgressbar: true,
            },
            assertions: [
                {
                    kind: 'text',
                    name: 'WSL names the Windows machine and the terminal for its copy-only recovery',
                    selector: 'body',
                    includes: [
                        'Start it on Windows with this command or from Podman Desktop, then check again.',
                        'podman machine start podman-machine-default',
                        'Run in a Windows terminal',
                    ],
                    excludes: [
                        'systemctl --user start podman.socket',
                        'Start Podman machine',
                        'Start Docker Desktop',
                        'podman.exe',
                    ],
                },
                {
                    kind: 'calls',
                    name: 'WSL never starts the Windows machine through interop',
                    path: 'localQuickStart.startDockerProvider',
                    input: undefined,
                    count: 0,
                    steps: [],
                },
                {
                    kind: 'calls',
                    name: 'Copy sends only the Windows command id and machine name to the host',
                    path: 'localQuickStart.copyRecoveryCommand',
                    input: { id: 'podmanMachineStartOnWindows', machineName: 'podman-machine-default' },
                    count: 1,
                    steps: [{ action: 'click', role: 'button', name: 'Copy' }],
                },
            ],
        },
        'podman-remote-connection': {
            config: base.config,
            rpc: {
                ...base.rpc,
                'localQuickStart.getDockerStatus': {
                    type: 'query',
                    results: [{ ...readyDocker, readiness: remotePodmanConnectionDown }],
                },
                'localQuickStart.startQuickStart': {
                    type: 'subscription',
                    results: [{ stage: 'checking', status: 'error', dockerReadiness: remotePodmanConnectionDown }],
                },
            },
            steps: podmanSetupSteps,
            readiness: {
                content: ['Podman is connected to another computer, which cannot be reached from here.'],
                noProgressbar: true,
            },
            assertions: [
                {
                    kind: 'text',
                    name: 'A remote Podman connection has connection guidance, not local recovery',
                    selector: 'body',
                    includes: ['Check its connection with "podman system connection list", then check again.'],
                    excludes: [
                        'systemctl --user start podman.socket',
                        'Start Podman machine',
                        'Start Docker Desktop',
                        'Copy',
                    ],
                },
                {
                    kind: 'calls',
                    name: 'A remote Podman connection never starts a local engine',
                    path: 'localQuickStart.startDockerProvider',
                    input: undefined,
                    count: 0,
                    steps: [],
                },
                {
                    kind: 'calls',
                    name: 'A remote Podman connection has no recovery command to copy',
                    path: 'localQuickStart.copyRecoveryCommand',
                    input: { id: 'linuxStartPodmanSocket' },
                    count: 0,
                    steps: [],
                },
            ],
        },
        'podman-linux-unreachable': {
            config: base.config,
            rpc: {
                ...base.rpc,
                'localQuickStart.getDockerStatus': {
                    type: 'query',
                    results: [{ ...readyDocker, readiness: linuxPodmanUnreachable }],
                },
                'localQuickStart.startQuickStart': {
                    type: 'subscription',
                    results: [{ stage: 'checking', status: 'error', dockerReadiness: linuxPodmanUnreachable }],
                },
            },
            steps: podmanSetupSteps,
            readiness: {
                content: [
                    'Podman is not reachable. Check its connection with "podman system connection list", then check again.',
                ],
                noProgressbar: true,
            },
            assertions: [
                {
                    kind: 'text',
                    name: 'An unrecognised Linux Podman target gets connection guidance, never machine or socket recovery',
                    selector: 'body',
                    includes: ['podman system connection list'],
                    excludes: [
                        'Podman Desktop',
                        'systemctl --user start podman.socket',
                        'Start Podman machine',
                        'Start Docker Desktop',
                        'Copy',
                    ],
                },
                {
                    kind: 'calls',
                    name: 'An unrecognised Linux Podman target never starts a local engine',
                    path: 'localQuickStart.startDockerProvider',
                    input: undefined,
                    count: 0,
                    steps: [],
                },
                {
                    kind: 'calls',
                    name: 'An unrecognised Linux Podman target has no recovery command to copy',
                    path: 'localQuickStart.copyRecoveryCommand',
                    input: { id: 'linuxStartPodmanSocket' },
                    count: 0,
                    steps: [],
                },
            ],
        },
        'failed-check-details': dockerMissing(
            { ...missingReadiness, environment: 'linux', endpointKind: 'unixSocket' },
            'Open Docker install guide',
            'https://docs.docker.com/engine/install/',
        ),
        'success-sample-data-not-loaded': {
            config: base.config,
            rpc: {
                ...base.rpc,
                'localQuickStart.startQuickStart': {
                    type: 'subscription',
                    results: [
                        ...detailedStages.slice(0, 4),
                        {
                            stage: 'waiting',
                            status: 'done',
                            facts: { kind: 'waiting', port: 10260, attempts: 2, sampleData: 'failed' },
                        },
                        detailedStages[5],
                    ],
                },
            },
            steps: setupSteps,
            readiness: {
                content: [
                    'DocumentDB Local is ready',
                    'All set',
                    'Sample data was not loaded. View the setup log for the reason.',
                ],
                noProgressbar: true,
            },
            assertions: [
                {
                    kind: 'attribute',
                    name: 'Waiting Details starts collapsed',
                    selector: '[aria-label="Details for Waiting for DocumentDB to accept connections"]',
                    attribute: 'aria-expanded',
                    expected: 'false',
                },
                {
                    kind: 'attribute',
                    name: 'Waiting Details expands',
                    selector: '[aria-label="Details for Waiting for DocumentDB to accept connections"]',
                    attribute: 'aria-expanded',
                    expected: 'true',
                    steps: [
                        {
                            action: 'click',
                            role: 'button',
                            name: 'Details for Waiting for DocumentDB to accept connections',
                        },
                    ],
                },
                {
                    kind: 'text',
                    name: 'Waiting Details explains the sample data result',
                    selector:
                        '[aria-label="Completed setup steps"] [role="listitem"]:nth-child(5) [role="region"][aria-labelledby]',
                    includes: [
                        'Info:',
                        'Sample data was not loaded',
                        'The instance is ready to use without sample data.',
                        'View setup log',
                        'Not loaded',
                    ],
                    excludes: [...privateDetails, 'Server'],
                },
            ],
        },
        'failed-port-in-use': {
            config: base.config,
            rpc: {
                ...base.rpc,
                'localQuickStart.startQuickStart': {
                    type: 'subscription',
                    results: [
                        {
                            stage: 'checking',
                            status: 'error',
                            dockerReadiness: readyDocker.readiness,
                            message: { key: 'portInUse', port: 10260 },
                        },
                    ],
                },
            },
            steps: setupSteps,
            readiness: {
                content: ['Checking container engine', 'Port 10260 is already in use.', 'Retry setup'],
                noProgressbar: true,
            },
        },
        'failed-timeout': {
            config: base.config,
            rpc: {
                ...base.rpc,
                'localQuickStart.startQuickStart': {
                    type: 'subscription',
                    results: [
                        ...completedStages,
                        { stage: 'waiting', status: 'error', message: { key: 'readinessTimeout' }, timedOut: true },
                    ],
                },
            },
            steps: setupSteps,
            readiness: {
                content: [
                    'Checking container engine',
                    'DocumentDB did not accept connections in time.',
                    'Wait longer',
                    'Start over',
                ],
                noProgressbar: true,
            },
        },
        'docker-missing-windows': dockerMissing(
            missingReadiness,
            'Get Docker Desktop for Windows',
            'https://docs.docker.com/desktop/setup/install/windows-install/',
        ),
        'docker-missing-mac': dockerMissing(
            { ...missingReadiness, environment: 'macos', endpointKind: 'unixSocket' },
            'Get Docker Desktop for Mac',
            'https://docs.docker.com/desktop/setup/install/mac-install/',
        ),
        'docker-missing-linux': dockerMissing(
            { ...missingReadiness, environment: 'linux', endpointKind: 'unixSocket' },
            'Open Docker install guide',
            'https://docs.docker.com/engine/install/',
        ),
    },
} as const satisfies ScenarioTable;

export const themes = ['dark', 'light', 'high-contrast'] as const;
export type ScenarioTheme = (typeof themes)[number];

export interface ScenarioRoute {
    readonly view: WebviewName;
    readonly scenario: string;
    readonly theme: ScenarioTheme;
    readonly path: string;
}

export function scenarioRoutes(): ScenarioRoute[] {
    return Object.entries(scenarios).flatMap(([view, entries]): ScenarioRoute[] =>
        Object.keys(entries).flatMap((scenario): ScenarioRoute[] =>
            themes.map(
                (theme): ScenarioRoute => ({
                    view: view as WebviewName,
                    scenario,
                    theme,
                    path: `/${view}/${scenario}/${theme}`,
                }),
            ),
        ),
    );
}

export function findScenario(route: ScenarioRoute): Scenario {
    const entries: Readonly<Record<string, Scenario>> = scenarios[route.view];
    const scenario = entries[route.scenario];
    if (!scenario) {
        throw new Error(`Unknown scenario: ${route.path}`);
    }
    if (route.view === 'collectionView' && route.scenario === 'mixed-types') {
        const palette = {
            dark: { background: 'rgb(31, 31, 31)', foreground: 'rgb(204, 204, 204)' },
            light: { background: 'rgb(255, 255, 255)', foreground: 'rgb(59, 59, 59)' },
            'high-contrast': { background: 'rgb(0, 0, 0)', foreground: 'rgb(255, 255, 255)' },
        }[route.theme];
        return {
            ...scenario,
            assertions: scenario.assertions?.map(
                (assertion): ScenarioAssertion =>
                    assertion.kind === 'style' && assertion.requiresGrid
                        ? {
                              ...assertion,
                              expected: assertion.property === 'color' ? palette.foreground : palette.background,
                          }
                        : assertion,
            ),
        };
    }
    return scenario;
}

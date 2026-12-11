/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type HarnessCall } from './core/fakeVsCodeApi';
import { type IntegratedPage } from './playwright';
import { type Scenario, type ScenarioRoute, type ScenarioStep } from './scenarios';

export interface ScenarioReport {
    readonly route: string;
    readonly ready: boolean;
    readonly errors: readonly string[];
    readonly assertions: readonly { name: string; passed: boolean; actual: unknown; expected: unknown }[];
    readonly calls: readonly HarnessCall[];
}

// Serialized by the serve-only plugin. All executable helpers must stay inside this function.
export async function runScenario(page: IntegratedPage, origin: string, route: ScenarioRoute): Promise<ScenarioReport> {
    const errors: string[] = [];
    const assertions: ScenarioReport['assertions'][number][] = [];
    const onConsole = (message: { type(): string; text(): string }): void => {
        if (message.type() === 'error' || message.type() === 'warning') {
            errors.push(`console.${message.type()}: ${message.text()}`);
        }
    };
    const onError = (error: Error): void => {
        errors.push(`pageerror: ${error.message}`);
    };
    const wait = async <A>(
        predicate: (argument: A) => boolean,
        argument: A,
        description: string,
        timeoutMs = 60000,
    ): Promise<void> => {
        const deadline = Date.now() + timeoutMs;
        while (!(await page.evaluate(predicate, argument))) {
            if (Date.now() > deadline) {
                throw new Error(`Timed out waiting for ${description}`);
            }
            await new Promise<void>((resolve): void => {
                setTimeout(resolve, 50);
            });
        }
    };
    const steps = async (items: readonly ScenarioStep[], guarded = false): Promise<string | undefined> => {
        for (const step of items) {
            const description =
                step.action === 'press' ? step.key : step.action === 'releaseReply' ? step.tag : step.name;
            const exact = !guarded || !('role' in step) || !['gridcell', 'row'].includes(step.role);
            if (await page.evaluate((): boolean => document.documentElement.dataset.ready === 'failed')) {
                throw new Error(`Page failed before step: ${description}`);
            }
            if (guarded && 'role' in step) {
                // A cell's name may include its type indicator as well as the displayed value.
                const available = await page
                    .getByRole(step.role, { name: step.name, exact })
                    .evaluateAll((elements: Element[]): boolean =>
                        elements.some(
                            (element): boolean =>
                                !element.closest('[inert], [aria-hidden="true"], [aria-disabled="true"]') &&
                                !element.matches(':disabled'),
                        ),
                    );
                if (!available) return `Unavailable accessible ${step.role}: ${step.name}`;
            }
            switch (step.action) {
                case 'releaseReply': {
                    // The held request can be sent asynchronously after the preceding step.
                    await wait(
                        (tag: string): boolean => window.__releaseScenarioReply?.isHeld?.(tag) ?? true,
                        step.tag,
                        `held scenario reply ${step.tag}`,
                    );
                    const released = await page.evaluate(
                        (tag: string): boolean => window.__releaseScenarioReply?.(tag) ?? false,
                        step.tag,
                    );
                    if (!released) throw new Error(`No held scenario reply: ${step.tag}`);
                    if (step.waitForRender === true) {
                        // The reply is an asynchronous message. Give the app a render before reading the result.
                        await page.evaluate(
                            () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
                        );
                    }
                    break;
                }
                case 'post':
                    await page.evaluate(
                        (message): void => window.postMessage(message, window.location.origin),
                        step.message,
                    );
                    break;
                case 'waitFor':
                    await wait((selector) => document.querySelector(selector) !== null, step.selector, step.name);
                    break;
                case 'press':
                    if ('role' in step) {
                        await page.getByRole(step.role, { name: step.name, exact }).press(step.key, { timeout: 60000 });
                    } else {
                        await page.keyboard.press(step.key);
                    }
                    break;
                case 'replaceText': {
                    const locator = page.getByRole(step.role, { name: step.name, exact });
                    const modifier = await page.evaluate(() =>
                        /Mac|iPhone|iPad/.test(navigator.platform) ? 'Meta' : 'Control',
                    );
                    const renderedEditor = `.monaco-editor:has([aria-label="${step.name}"]) .view-lines`;
                    await locator.press(`${modifier}+A`, { timeout: 60000 });
                    await locator.press('Backspace', { timeout: 60000 });
                    await wait(
                        (selector) => document.querySelector(selector)?.textContent?.trim() === '',
                        renderedEditor,
                        'cleared editor',
                    );
                    await page.keyboard.insertText(step.value);
                    await wait(
                        ({ selector, value }) =>
                            document
                                .querySelector(selector)
                                ?.textContent?.replace(/\u00a0/g, ' ')
                                .includes(value) === true,
                        { selector: renderedEditor, value: step.value },
                        'editor text to render',
                    );
                    break;
                }
                case 'click':
                    await page.getByRole(step.role, { name: step.name, exact }).click({ timeout: 60000 });
                    break;
                case 'fill':
                    await page.getByRole(step.role, { name: step.name, exact }).fill(step.value, { timeout: 60000 });
                    break;
                case 'dblclick':
                    await page.getByRole(step.role, { name: step.name, exact }).dblclick({ timeout: 60000 });
                    break;
                case 'focus':
                    await page.getByRole(step.role, { name: step.name, exact }).focus({ timeout: 60000 });
                    break;
            }
        }
        return undefined;
    };
    await page.goto('about:blank', { waitUntil: 'domcontentloaded', timeout: 60000 });
    page.on('console', onConsole);
    page.on('pageerror', onError);
    try {
        try {
            await page.goto(`${origin}${route.path}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
            await page.bringToFront();
            await wait(
                (): boolean => !!window.__scenario || document.documentElement.dataset.ready === 'failed',
                undefined,
                'scenario boot',
            );
            if (await page.evaluate((): boolean => document.documentElement.dataset.ready !== 'failed')) {
                const data: Scenario = await page.evaluate((): Scenario => window.__scenario.data);
                await steps(data.steps ?? []);
                await wait(
                    (): boolean => ['true', 'failed'].includes(document.documentElement.dataset.ready ?? ''),
                    undefined,
                    'data-ready',
                );
                if (await page.evaluate((): boolean => document.documentElement.dataset.ready === 'true')) {
                    for (const assertion of data.assertions ?? []) {
                        if (assertion.requiresGrid) {
                            const accessible = await page
                                .locator(`[role="${assertion.requiresGrid}"]`)
                                .evaluateAll((elements: Element[]): boolean =>
                                    elements.some((element): boolean => {
                                        if (element.closest('[inert], [aria-hidden="true"]')) return false;
                                        for (
                                            let ancestor: Element | null = element;
                                            ancestor;
                                            ancestor = ancestor.parentElement
                                        ) {
                                            const style = getComputedStyle(ancestor);
                                            if (style.display === 'none' || style.visibility === 'hidden') return false;
                                        }
                                        const box = element.getBoundingClientRect();
                                        return box.width > 0 && box.height > 0;
                                    }),
                                );
                            if (!accessible) {
                                assertions.push({
                                    name: assertion.name ?? 'Grid contract',
                                    passed: false,
                                    actual: `Absent accessible ${assertion.requiresGrid} (hidden/inert placeholders do not qualify)`,
                                    expected: assertion.requiresGrid,
                                });
                                continue;
                            }
                        }
                        if ('steps' in assertion && assertion.kind !== 'stableText') {
                            const unavailable = await steps(assertion.steps ?? [], !!assertion.requiresGrid);
                            if (unavailable) {
                                assertions.push({
                                    name: assertion.name,
                                    passed: false,
                                    actual: unavailable,
                                    expected: 'available accessible step target',
                                });
                                continue;
                            }
                        }
                        if (assertion.kind === 'calls') {
                            await wait(
                                (expected: { path: string; count: number }): boolean =>
                                    document.documentElement.dataset.ready === 'failed' ||
                                    window.__harnessCalls.filter((call): boolean => call.path === expected.path)
                                        .length >= expected.count,
                                { path: assertion.path, count: assertion.count },
                                'expected host call',
                            );
                            const actual = await page.evaluate(
                                (expected: typeof assertion): { count: number; matching: number } => {
                                    const calls = window.__harnessCalls.filter(
                                        (call): boolean => call.path === expected.path,
                                    );
                                    return {
                                        count: calls.length,
                                        matching: calls.filter(
                                            (call): boolean =>
                                                expected.checkInput === false ||
                                                JSON.stringify(call.input) === JSON.stringify(expected.input),
                                        ).length,
                                    };
                                },
                                assertion,
                            );
                            assertions.push({
                                name: assertion.name,
                                passed: actual.count === assertion.count && actual.matching === assertion.count,
                                actual,
                                expected:
                                    assertion.checkInput === false
                                        ? { count: assertion.count }
                                        : { count: assertion.count, input: assertion.input },
                            });
                        } else if (assertion.kind === 'order') {
                            const actual = await page.evaluate(
                                (selector: string): string[] =>
                                    [...document.querySelectorAll(selector)].map((element): string =>
                                        (element instanceof HTMLElement
                                            ? element.innerText
                                            : (element.textContent ?? '')
                                        )
                                            .replace(/\s+/g, ' ')
                                            .trim(),
                                    ),
                                assertion.selector,
                            );
                            assertions.push({
                                name: assertion.name,
                                passed:
                                    actual.length === assertion.texts.length &&
                                    assertion.texts.every((text, index): boolean => actual[index].includes(text)),
                                actual,
                                expected: assertion.texts,
                            });
                        } else if (assertion.kind === 'below') {
                            const actual = await page.evaluate(
                                (expected: {
                                    above: string;
                                    below: string;
                                }): { follows: boolean; gap: number } | null => {
                                    const above = document.querySelector(expected.above);
                                    const below = document.querySelector(expected.below);
                                    if (!above || !below) {
                                        return null;
                                    }
                                    return {
                                        follows:
                                            (above.compareDocumentPosition(below) &
                                                Node.DOCUMENT_POSITION_FOLLOWING) !==
                                            0,
                                        gap: below.getBoundingClientRect().top - above.getBoundingClientRect().bottom,
                                    };
                                },
                                { above: assertion.above, below: assertion.below },
                            );
                            assertions.push({
                                name: assertion.name,
                                passed: actual !== null && actual.follows && actual.gap >= 0,
                                actual,
                                expected: { follows: true, gap: '>= 0' },
                            });
                        } else if (assertion.kind === 'text') {
                            let synchronized = true;
                            if (assertion.waitForText) {
                                try {
                                    await wait(
                                        (expected: typeof assertion): boolean => {
                                            if (document.documentElement.dataset.ready === 'failed') {
                                                throw new Error(`Page failed while waiting for ${expected.name}`);
                                            }
                                            const element = document.querySelector(expected.selector);
                                            if (!element) return false;
                                            const text = (
                                                element instanceof HTMLElement
                                                    ? element.innerText
                                                    : (element.textContent ?? '')
                                            )
                                                .replace(/\s+/g, ' ')
                                                .trim();
                                            return (
                                                expected.includes.every((value): boolean => text.includes(value)) &&
                                                expected.excludes.every(
                                                    (pattern): boolean => !new RegExp(pattern, 'i').test(text),
                                                )
                                            );
                                        },
                                        assertion,
                                        assertion.name,
                                        3000,
                                    );
                                } catch (error) {
                                    synchronized = false;
                                    errors.push(error instanceof Error ? error.message : String(error));
                                }
                            }
                            const text = await page.evaluate((selector: string): string | null => {
                                const element = document.querySelector(selector);
                                if (!element) {
                                    return null;
                                }
                                return (
                                    element instanceof HTMLElement ? element.innerText : (element.textContent ?? '')
                                )
                                    .replace(/\s+/g, ' ')
                                    .trim();
                            }, assertion.selector);
                            const missing =
                                text === null
                                    ? [...assertion.includes]
                                    : assertion.includes.filter((expected): boolean => !text.includes(expected));
                            const found =
                                text === null
                                    ? []
                                    : assertion.excludes.filter((pattern): boolean =>
                                          new RegExp(pattern, 'i').test(text),
                                      );
                            assertions.push({
                                name: assertion.name,
                                passed: synchronized && text !== null && missing.length === 0 && found.length === 0,
                                actual: { text, missing, found },
                                expected: { includes: assertion.includes, excludes: assertion.excludes },
                            });
                        } else if (assertion.kind === 'rowHeights') {
                            const actual = await page.evaluate(
                                (expected: {
                                    list: string;
                                    selector: string;
                                }): {
                                    width: number;
                                    listTop: number | null;
                                    heights: number[];
                                } => {
                                    const list = document.querySelector(expected.list);
                                    return {
                                        width: window.innerWidth,
                                        listTop: list ? list.getBoundingClientRect().top + window.scrollY : null,
                                        heights: [...document.querySelectorAll(expected.selector)].map(
                                            (element): number => element.getBoundingClientRect().height,
                                        ),
                                    };
                                },
                                { list: assertion.list, selector: assertion.selector },
                            );
                            const spread = actual.heights.length
                                ? Math.max(...actual.heights) - Math.min(...actual.heights)
                                : 0;
                            assertions.push({
                                name: assertion.name,
                                passed:
                                    actual.heights.length === assertion.count &&
                                    actual.heights.every((height): boolean => height > 0) &&
                                    spread <= assertion.tolerance,
                                actual: { ...actual, spread },
                                expected: { count: assertion.count, spread: `<= ${assertion.tolerance}` },
                            });
                        } else if (assertion.kind === 'inside') {
                            const actual = await page.evaluate(
                                (expected: {
                                    container: string;
                                    inner: string;
                                    under: string | null;
                                }): {
                                    top: number;
                                    bottom: number;
                                    floor: number | null;
                                    inner: { top: number; centre: number }[];
                                }[] =>
                                    [...document.querySelectorAll(expected.container)].map((container) => {
                                        const box = container.getBoundingClientRect();
                                        const under =
                                            expected.under === null ? null : container.querySelector(expected.under);
                                        return {
                                            top: box.top,
                                            bottom: box.bottom,
                                            // Null without `under`; NaN when `under` matches nothing, which fails.
                                            floor:
                                                expected.under === null
                                                    ? null
                                                    : (under?.getBoundingClientRect().bottom ?? Number.NaN),
                                            inner: [...container.querySelectorAll(expected.inner)].map((element) => {
                                                const inner = element.getBoundingClientRect();
                                                return { top: inner.top, centre: inner.top + inner.height / 2 };
                                            }),
                                        };
                                    }),
                                {
                                    container: assertion.container,
                                    inner: assertion.inner,
                                    under: assertion.under ?? null,
                                },
                            );
                            const count = actual.reduce((total, row): number => total + row.inner.length, 0);
                            assertions.push({
                                name: assertion.name,
                                passed:
                                    count >= assertion.minimum &&
                                    actual.every((row): boolean =>
                                        row.inner.every(
                                            (inner): boolean =>
                                                inner.centre >= row.top &&
                                                inner.centre <= row.bottom &&
                                                // Half a pixel for sub-pixel layout.
                                                (row.floor === null || inner.top >= row.floor - 0.5),
                                        ),
                                    ),
                                actual: { count, rows: actual },
                                expected: {
                                    minimum: assertion.minimum,
                                    centre: 'within its own container',
                                    ...(assertion.under === undefined
                                        ? {}
                                        : { top: `>= bottom of ${assertion.under}` }),
                                },
                            });
                        } else if (assertion.kind === 'attribute') {
                            const actual = await page.evaluate(
                                (expected: { selector: string; attribute: string }): string | null =>
                                    document.querySelector(expected.selector)?.getAttribute(expected.attribute) ?? null,
                                { selector: assertion.selector, attribute: assertion.attribute },
                            );
                            assertions.push({
                                name: assertion.name,
                                passed: actual === assertion.expected,
                                actual,
                                expected: assertion.expected,
                            });
                        } else if (assertion.kind === 'focused') {
                            const locator =
                                'selector' in assertion.target
                                    ? page.locator(assertion.target.selector)
                                    : page.getByRole(assertion.target.role, {
                                          name: assertion.target.name,
                                          exact:
                                              !assertion.requiresGrid ||
                                              !['gridcell', 'row'].includes(assertion.target.role),
                                      });
                            const actual = await locator.evaluateAll((elements: Element[]): boolean =>
                                elements.some((element): boolean => element === document.activeElement),
                            );
                            assertions.push({
                                name: assertion.name,
                                passed: actual,
                                actual,
                                expected: true,
                            });
                        } else if (assertion.kind === 'stableText') {
                            const read = (): Promise<string | null> =>
                                page.evaluate((selector: string): string | null => {
                                    const element = document.querySelector(selector);
                                    if (!element) {
                                        return null;
                                    }
                                    return (
                                        element instanceof HTMLElement ? element.innerText : (element.textContent ?? '')
                                    )
                                        .replace(/\s+/g, ' ')
                                        .trim();
                                }, assertion.selector);
                            const before = await read();
                            const unavailable = await steps(assertion.steps, !!assertion.requiresGrid);
                            if (unavailable) {
                                assertions.push({
                                    name: assertion.name,
                                    passed: false,
                                    actual: unavailable,
                                    expected: 'available accessible step target',
                                });
                                continue;
                            }
                            const after = await read();
                            assertions.push({
                                name: assertion.name,
                                passed: before !== null && before === after,
                                actual: { before, after },
                                expected: 'the same text after the steps',
                            });
                        } else if (assertion.kind === 'sequence') {
                            const times = await page.evaluate(
                                (name: string): (number | null)[] => window.__scenarioTimeline?.[name] ?? [],
                                assertion.name,
                            );
                            const first = times[0] ?? 0;
                            const offsets = times.map((time): number | null =>
                                time === null ? null : Math.round(time - first),
                            );
                            const gaps = offsets
                                .slice(1)
                                .map((offset, index): number | null =>
                                    offset === null || offsets[index] === null ? null : offset - (offsets[index] ?? 0),
                                );
                            const span = offsets[offsets.length - 1] ?? null;
                            assertions.push({
                                name: assertion.name,
                                passed:
                                    offsets.length === assertion.milestones.length &&
                                    gaps.every((gap): boolean => gap !== null && gap >= assertion.minimumGapMs) &&
                                    span !== null &&
                                    span >= assertion.minimumSpanMs,
                                actual: { offsets, gaps, span },
                                expected: {
                                    minimumGapMs: assertion.minimumGapMs,
                                    minimumSpanMs: assertion.minimumSpanMs,
                                },
                            });
                        } else if (assertion.kind === 'top') {
                            const actual = await page.evaluate((selector: string): number | null => {
                                const element = document.querySelector(selector);
                                return element ? element.getBoundingClientRect().top + window.scrollY : null;
                            }, assertion.selector);
                            assertions.push({
                                name: assertion.name,
                                passed: actual !== null && Math.round(actual) === assertion.top,
                                actual,
                                expected: assertion.top,
                            });
                        } else if (assertion.kind === 'countAtMost') {
                            const actual = await page
                                .locator(assertion.selector)
                                .evaluateAll((elements: Element[]): number => elements.length);
                            assertions.push({
                                name: assertion.name,
                                passed: actual <= assertion.max,
                                actual,
                                expected: `<= ${assertion.max}`,
                            });
                        } else {
                            const actual = await page.evaluate((expected: typeof assertion): string => {
                                const element = document.querySelector(expected.selector);
                                return element
                                    ? getComputedStyle(element).getPropertyValue(expected.property)
                                    : '<missing>';
                            }, assertion);
                            assertions.push({
                                name: assertion.name ?? `${assertion.selector} ${assertion.property}`,
                                passed: actual === assertion.expected,
                                actual,
                                expected: assertion.expected,
                            });
                        }
                    }
                }
            }
        } catch (error) {
            errors.push(error instanceof Error ? error.message : String(error));
        }
        // Transfer browser-only diagnostics (including import errors) into the page failure signal.
        await page.evaluate((observed: string[]): void => {
            window.__harnessErrors ??= [];
            for (const error of observed) {
                if (!window.__harnessErrors.includes(error)) window.__harnessErrors.push(error);
            }
            window.__scenario?.check();
            if (window.__harnessErrors.length) document.documentElement.dataset.ready = 'failed';
        }, errors);
        const report = await page.evaluate(
            (path: string): ScenarioReport => ({
                route: path,
                ready: document.documentElement.dataset.ready === 'true',
                errors: [...new Set(window.__harnessErrors ?? [])],
                assertions: [],
                calls: window.__harnessCalls ?? [],
            }),
            route.path,
        );
        return { ...report, assertions };
    } finally {
        page.off('console', onConsole);
        page.off('pageerror', onError);
    }
}

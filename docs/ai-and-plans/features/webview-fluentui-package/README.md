---
feature: webview-fluentui-package
kind: notes
status: active
created: 2026-08-18
code:
  - packages/vscode-ext-webview-fluentui/**
  - src/webviews/index.tsx
---

# `@microsoft/vscode-ext-webview-fluentui`

**Status:** 2.0.0 prepared; 1.2.0 is the latest published version; increments 1-6 implemented and accepted · **Created:** 2026-08-18

> The React theming layer and a small set of components, extracted so other VS Code extensions can
> make Fluent UI look correct inside a webview without rebuilding it.

This is the **second** package extracted from this extension's webview stack. The first,
[`@microsoft/vscode-ext-webview`](../webview-ext-package/README.md), carries the transport: tRPC over
`postMessage`, the controller lifecycle, the middleware seams.

The two are independent by design. Neither depends on the other, in either direction.

## Why this exists

When the transport package was extracted, UI helpers were **deliberately** left out.
[webview-ext-package/iterations/01-preview-hardening.md](../webview-ext-package/iterations/01-preview-hardening.md)
records the reason: accessibility helpers were re-homed into the extension rather than the package,
because _"a UX kit grows fast and accumulates opinions that not every consumer shares. A transport
package is easy to maintain, easy to review, and easy to adopt."_

**This package is the UX kit that decision deferred.** It therefore has to carry its own scope
discipline, or it becomes exactly the opinion sink that was feared. That is decision 0001, and it is
the most important thing in this folder.

## What problem it actually solves

Fluent UI inside a VS Code webview looks like Microsoft Teams, not like VS Code. Its neutral color
ramp is a fixed gray produced by `createLightTheme`/`createDarkTheme` and it ignores the user's
active workbench theme entirely.

The theming layer fixes that in two moves:

1. Reads the user's accent color off the DOM and synthesizes a Fluent brand ramp from it through
   LCH/LAB palette math.
2. Remaps roughly fifty Fluent neutral tokens onto `var(--vscode-*)` with fallback chains, so
   surfaces track the active theme - including community themes that leave the ideal token
   undefined.

Plus a stylesheet of component-scoped escapes for the cases where a Fluent recipe cannot be reached
through tokens at all.

## The second consumer already exists, as a fork

The scope gate in decision 0001 asks whether a thing plausibly has two consumers. For the theming
layer this is not a projection: `microsoft/vscode-cosmosdb` carries a near-identical **copy** of it -
`src/webviews/theme/DynamicThemeProvider.tsx`, `state/ThemeContext.tsx`, `state/ThemeState.tsx` with
the same `monaco-editor` type import, `themeGenerator.ts`, and the same `utils/csswg.ts` palette
math.

The two copies have already drifted - their context exports `getVSCodeTheme` where this one exports
`getVSCodeThemeKind`, and their `WithTheme` takes a defaulted optional prop where this one takes a
required one. Every fix to one of them is invisible to the other.

So this extraction is not speculative reuse. It converges an existing fork, which is also why the
peer ranges in design.md §7 are chosen to satisfy both repositories at once.

## Code map

After increments 1-6:

- `packages/vscode-ext-webview-fluentui/**` - the package
- `src/webviews/index.tsx` - the consumer wiring, now rendering through `VSCodeFluentProvider`
- `src/webviews/components/MonacoEditor.tsx` - consumes `useVSCodeMonacoTheme()` from the package's
  `./monaco` entry. The extension's own `monacoTheme.ts` and 832-line `vscodeThemeTokens.ts` are
  deleted (0032, reversing 0013)
- `src/webviews/index.scss` - the `--documentdb-*` field stroke aliases, kept extension-side (0012)
- `src/webviews/slickgrid.scss` - product-specific, moved out of the dissolved `theme/` folder
- `packages/vscode-ext-webview-fluentui/src/components/` - `Container`, `StepList`, `StatusList`,
  `Wizard`, `MetricGrid`, `MetricCard`, and `FocusableBadge`, with their supporting components
- Local Quick Start and Atlas Credentials consume the wizard components; Query Insights and
  Indexes consume the metric and badge components. Formatting and product logic stay extension-side.

`ContainerBody` and `Wizard` leave content width unconstrained by default. Their optional
`contentMaxWidth` prop limits navigation and main regions without limiting the header or its action.
Local Quick Start and Atlas Credentials explicitly set `contentMaxWidth="760px"`; this width is an
extension choice, not a package default. In side-navigation layouts, the cap applies to each region
independently.

`src/webviews/theme/` no longer exists.

## Architecture (intent - code is authoritative for behavior)

[design.md](./design.md) is the durable document. The load-bearing ideas:

- **Three front doors, one implementation.** A facade for greenfield consumers, a composable pair
  for consumers who own their own `FluentProvider`, and the raw generators for consumers who
  post-process Fluent themes. The facade is built only from the public lower tiers.
- **Components do not require the package's theming.** `components/` may not import `theme/`. This
  is what lets a consumer adopt a component without adopting a whole visual philosophy.
- **The stylesheet ships itself.** Importing the package's main entry injects the Fluent overrides;
  there is no stylesheet import for a consumer to forget, and no opt-out.
- **The layering is one-directional and React-free at the bottom**, so splitting the package later
  is mechanical rather than archaeological.

## Timeline

| Date       | PR   | What changed                                                                                                                                                                               | Docs                                                                                                                                       |
| ---------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 2026-08-18 | -    | Design and decisions settled; increment 1 planned                                                                                                                                          | [iterations/01-theme-and-first-component.md](./iterations/01-theme-and-first-component.md)                                                 |
| 2026-08-18 | #895 | Increment 1 implemented and visually verified: package on disk, theming layer and `WizardBreadcrumb` moved, no publish                                                                     | [iterations/01-theme-and-first-component.md](./iterations/01-theme-and-first-component.md)                                                 |
| 2026-08-20 | #895 | Increment 2 completed: shared wizard surface; Local Quick Start and Atlas Credentials migrated                                                                                             | [iterations/02-wizard-shell-and-components.md](./iterations/02-wizard-shell-and-components.md)                                             |
| 2026-08-21 | #895 | Increment 3 completed: metric cards, grid and summary-cell convergence                                                                                                                     | [iterations/03-metric-card.md](./iterations/03-metric-card.md)                                                                             |
| 2026-09-10 | #895 | Increment 4 implemented in `b4aee678`; operator confirmed acceptance tests complete                                                                                                        | [iterations/04-focusable-badge-and-accessible-names.md](./iterations/04-focusable-badge-and-accessible-names.md)                           |
| 2026-09-10 | #895 | Operator confirmed the package is already being published; workspace-only restriction retired                                                                                              | [Decision 0027](./decisions.md#0027--the-package-is-published-not-workspace-only)                                                          |
| 2026-09-10 | #895 | Review corrections: `role="group"` on the named containers, repaired decision table, `publishConfig`, a11y skill                                                                           | [Decision 0030](./decisions.md#0030---named-focusable-containers-carry-rolegroup)                                                          |
| 2026-09-11 | #895 | Increment 5: add `scroll` and `sticky-navigation` wizard header behaviors; abandon the experimental `sticky-dynamic` mode                                                                  | [Decision 0031](./decisions.md#0031---keep-wizard-behavior-to-scrolling-and-sticky-navigation)                                             |
| 2026-09-11 | #895 | Increment 6: unified Monaco theming through a new `./monaco` entry and a shared internal colour source; 937 lines deleted extension-side                                                   | [iterations/06-monaco-theming.md](./iterations/06-monaco-theming.md)                                                                       |
| 2026-09-11 | #895 | Operator confirmed the increment 6 visual acceptance pass across several themes; increment accepted                                                                                        | [Decision 0032](./decisions.md#0032---monaco-theming-ships-from-monaco-structurally-typed)                                                 |
| 2026-11-02 | -    | `StatusList` details content (connectivity troubleshooter WI-25): the disclosure region owns the frame and base200 type; documented type scale; `StatusListDetails{Section,Facts,Message}` | [StatusList README, Details content](../../../../packages/vscode-ext-webview-fluentui/src/components/StatusList/README.md#details-content) |

## Decisions

[decisions.md](./decisions.md) - thirty-two entries covering scope, layering, module format,
styling delivery, public naming, the wizard's sticky chrome, and Monaco theming.

The highest-signal ones, because they reverse what was originally proposed:

- **0009** - the `adaptive` flag is deleted rather than defaulted to `true`
- **0010** - the stylesheet is injected at module scope rather than imported by the consumer
- **0012** - no public CSS custom properties ship in v1
- **0031** - only `scroll` and `sticky-navigation` ship; the experimental `sticky-dynamic` mode
  was abandoned after it caused layout and usability issues

And the four that only implementation could have produced:

- **0017** - `moduleResolution: bundler` emits ESM that no bundler will load
- **0018** - a context-backed hook cannot serve the composable tier it exists for
- **0019** - adapt Fluent by re-pointing its tokens, never by out-specifying its classes
- **0020** - opaque stencils must stay opaque; `translucent` is what consumers should use

The later increments also settled that `MessageBlock` and `Announcer` stay extension-local,
components and theming are independently adoptable, badges and metrics share an explicit
name/description contract, and the package is already being published (0022-0027).

## Acceptance and publishing

On 2026-09-10 the operator confirmed that the requested increment 4 acceptance tests were complete
and satisfactory. The review of `b4aee678` also passed `npm run build` and all 18 focused tests
across the badge, metric-card and components-entry suites. Detailed browser evidence is in the
increment 4 work log; no screen-reader transcript or exact operator test matrix was supplied.
On 2026-11-24 the operator confirmed a successful extension debug review with Fluent components
9.75.2 and icons 2.0.345.

The package manifest is now `2.0.0`; the latest published version is `1.2.0`.
The prepared `1.3.0` adds the `StatusList` skipped state, expandable disclosures with motion,
details-content components, an aside slot and optional row highlighting. It also adds
`@fluentui/react-motion-components-preview` (`^0.15.6`) as a peer and widens the
`@fluentui/react-components` peer to `~9.74 || ~9.75.1`. See the
[package changelog](../../../../packages/vscode-ext-webview-fluentui/CHANGELOG.md#130).
The prepared `2.0.0` replaces the row-highlight booleans with `StatusList.rowHighlight`: hover and
visible keyboard focus can each be enabled without the other. The mode type is exported as
`StatusListRowHighlight`, and the list and its items own their ARIA roles. It also adds neutral custom properties
for pointer-only row hover colors and transition. See the
[package changelog](../../../../packages/vscode-ext-webview-fluentui/CHANGELOG.md#200).

The earlier `1.1.0` changes include:

- the wizard's `scroll` and `sticky-navigation` header behaviors described in decision 0031;
- the `./monaco` entry, including the React hook and imperative theme factory described in decision
  0032; and
- the shared VS Code color source used to keep Fluent and Monaco surfaces aligned across live theme
  changes.

Preview versions were already being published; the absence of `private: true` remains intentional
(0027). The changes prepared since `1.2.0` have not been published to the registry.

During extraction, the operator confirmed there were no external package consumers. Breaking API
changes were permitted before the `1.0.0` release-version bump (0029); that permission does not
apply to the published 1.x API. The copied theming implementation in the other repository was not
adoption of the published package at that point.
Full-webview sizing with `100vh` is the accepted default (0028); the component READMEs document
bounded-parent embedding workarounds for both `Container` and `Wizard`.

## Open gaps

- **Sticky navigation acceptance is partly operator-reported.** The operator confirmed that the
  current consumers render correctly. The review used browser probes, not an extension-host
  accessibility session; keyboard and reduced-motion acceptance in the host remains useful.
  The current two-mode API and abandoned `sticky-dynamic` experiment are recorded in
  [decision 0031](./decisions.md#0031---keep-wizard-behavior-to-scrolling-and-sticky-navigation).
- **Fluent internals coupling.** The overrides key off `fui-*` class names, which are Fluent
  implementation details rather than public API. A narrow peer range and the
  `fluentOverrides` test suite are the only tripwires. Increment 1 widened that suite: it now also
  asserts that every selector is `:where()`-wrapped, and that Fluent's indeterminate ProgressBar
  recipe still reads the three tokens the adaptation re-points (0019).
- **Theme coverage is still incomplete.** [#811](https://github.com/microsoft/vscode-documentdb/issues/811)
  keeps four items after increment 1 mapped `colorNeutralBackground3`: the tertiary foregrounds, the
  global neutral strokes, `colorSubtleBackgroundSelected`, and high-contrast theme kinds, which
  bypass the generator entirely and fall back to the static Teams themes.
- **Type-checking resolves built output, not source** (0016). The package must be built before the
  root `tsc` runs - already guaranteed by the `prebuild` fan-out, and true of the other five
  workspace packages too. Modernising resolution repo-wide is filed as future work.
- **Computed-accessibility regression tests remain optional follow-up.** The badge and metric
  suites assert ARIA relationships, with computed names and descriptions checked in the recorded
  browser measurements. Evaluate `dom-accessibility-api` with the broader testing infrastructure
  in [#918](https://github.com/microsoft/vscode-documentdb/issues/918). Manual acceptance is complete,
  not blocked on this dependency.
- **The details building blocks have two consumers.** `StatusListDetailsSection`, `...Facts` and
  `...Message` (1.3.0) are parts of `StatusList`, added on the operator's request that the package own
  how row details are shown; Diagnose connection and Local Quick Start use them. The components
  gate's condition 3 ("who is the second consumer?") was not applied to them as to a new component.
  Facts lists also exist, separately styled, in the cluster dashboard and index details; neither is
  inside a `StatusList`, so neither was migrated.
- **API Extractor remains deferred.** No dependency or lockfile change was made as a side effect
  of the component extractions.

## Reading order for newcomers

1. This README
2. [decisions.md](./decisions.md)
3. [design.md](./design.md)
4. [webview-ext-package/README.md](../webview-ext-package/README.md) for the sibling package whose
   shape this one follows; both packages now ship ESM only

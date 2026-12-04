# @microsoft/vscode-ext-webview-fluentui

Three things for building [Fluent UI React v9](https://react.fluentui.dev/) webviews inside VS Code,
usable on their own or mixed together: a **theming layer** that makes Fluent track the user's
active VS Code theme, a small set of **reusable components** that Fluent itself does not ship, and
**Monaco theming** that paints the editor from the same colors, so the two engines agree.

All three were extracted from the webview stack that ships in the battle-tested
[DocumentDB extension for Visual Studio Code](https://github.com/microsoft/vscode-documentdb), where they
style the production collection, document, and query views that people use every day. Dropping in
`VSCodeFluentProvider` is a one-line change; everything past that is optional.

Its sibling, [`@microsoft/vscode-ext-webview`](https://github.com/microsoft/vscode-documentdb/blob/main/packages/vscode-ext-webview/README.md), carries the
transport (tRPC over `postMessage`). Neither package in this pairing depends on the other.

## Migrating to 2.0.0

On `StatusList`, replace `highlightRowsOnHover` and `disableHighlightOnHover` with `rowHighlight`.
If you never passed either prop, no change to row highlighting is needed.

| Old `highlightRowsOnHover` | Old `disableHighlightOnHover` | New `rowHighlight`   |
| -------------------------- | ----------------------------- | -------------------- |
| Omitted or `false`         | Any value                     | Omit it, or `"none"` |
| `true`                     | Omitted or `false`            | `"hover-and-focus"`  |
| `true`                     | `true`                        | `"focus"`            |

If a preference controls hover, keep the preference and change only how you pass it to the list:

```diff
-<StatusList ariaLabel="Checks" highlightRowsOnHover disableHighlightOnHover={disableHover}>
+<StatusList ariaLabel="Checks" rowHighlight={disableHover ? 'focus' : 'hover-and-focus'}>
```

Use `rowHighlight="hover"` if you want pointer-only row shading. It has no equivalent in the old
API. In every mode, buttons and links inside the row keep their own focus indicators.

Remove any `role` prop from `StatusList` or `StatusListItem`. They always render `role="list"`
and `role="listitem"`, respectively. If another role belongs to the surrounding UI, put it on
a separate element instead of replacing the list semantics.

## Theming

Two theming layers derive from the same live VS Code theme: **Fluent theming**, for every Fluent UI
component in your webview, and **Monaco theming**, for the Monaco editor. Adopting one never
requires the other, and both agree on the same colors.

### Fluent theming

Out of the box, Fluent looks like Microsoft Teams: its neutral ramp is a fixed gray produced by
`createLightTheme`/`createDarkTheme`, and it ignores the user's workbench theme entirely.
`VSCodeFluentProvider` synthesizes a Fluent theme from the user's live VS Code theme and keeps every
Fluent component under it in sync as the user switches themes.

See [Fluent theming quick start](#fluent-theming-quick-start) for the common path, and
[Fluent theming in detail](#fluent-theming-in-detail) for the mechanism, the CSP requirement, and
edge cases such as which `Skeleton` appearance to use.

### Monaco theming

Monaco ships its own `vs` and `vs-dark` approximations of a VS Code theme, which do not follow the
user's actual workbench theme. `useVSCodeMonacoTheme()` derives a real one, from the same colors the
Fluent layer reads - so a Monaco hover widget and a Fluent popover sitting side by side resolve a
shared surface the same way, including on themes that leave the ideal color unset.

It costs you **no Monaco dependency**: the returned data is structurally assignable to
`monaco.editor.IStandaloneThemeData`, so you pass it straight to `defineTheme` with no cast, and
this package never imports `monaco-editor`.

See [Monaco theming quick start](#monaco-theming-quick-start) and the
[Monaco guide](https://github.com/microsoft/vscode-documentdb/blob/main/packages/vscode-ext-webview-fluentui/src/monaco/README.md) for complete React, customization, and imperative examples.

## Fluent-compatible components

`Container`, `FocusableBadge`, `MetricGrid`, `StepList`, `StatusList`, and `Wizard` are reusable
layout, navigation and data-display components, built to work under any Fluent UI v9
`FluentProvider`. They style themselves from Fluent `tokens.*`, so they work with or without this
package's theming, and importing them injects no stylesheet of their own.

See [Quick start: Fluent-compatible components](#quick-start-fluent-compatible-components) for the
common path, and [Component guide](https://github.com/microsoft/vscode-documentdb/blob/main/packages/vscode-ext-webview-fluentui/src/components/README.md) for the full catalog, how the components
compose, and how to build a wizard-like surface from `Container` and `StepList` directly.

All three halves are independent: adopting the theming does not require the components, using a
component does not require this package's provider, and `./monaco` pulls in neither Fluent nor the
stylesheet.

## Install

```bash
npm install @microsoft/vscode-ext-webview-fluentui
```

Peer dependencies, which you already have if you are using Fluent:

| Peer                                        | Range                |
| ------------------------------------------- | -------------------- |
| `react`                                     | `>=19`               |
| `@fluentui/react-components`                | `~9.74 \|\| ~9.75.1` |
| `@fluentui/react-icons`                     | `~2.0`               |
| `@fluentui/react-motion-components-preview` | `^0.15.6`            |

`StatusListItem` disclosures use Fluent's default `Collapse` motion from the motion peer,
including its built-in `prefers-reduced-motion` support.

`monaco-editor` is deliberately **not** a peer, even though `./monaco` exists. The theme data is
structurally typed, so there is no version to agree on and consumers who never open an editor carry
nothing.

The Fluent range is narrow on purpose. The stylesheet keys off `fui-*` class names and, in one
case, the absence of an `aria-valuenow` attribute. Those are Fluent implementation details rather
than public API. A minor Fluent release can restructure them, and the overrides would then silently
stop applying.

## Quick start: theming

### Fluent theming quick start

```tsx
import { VSCodeFluentProvider } from '@microsoft/vscode-ext-webview-fluentui';

createRoot(container).render(
    <VSCodeFluentProvider>
        <App />
    </VSCodeFluentProvider>,
);
```

That covers most consumers: every Fluent component rendered under `VSCodeFluentProvider` now tracks
the active VS Code theme, including a theme switch while the webview stays open.

Already own a `FluentProvider`? Use the same reactive theme hook as the provider above. It tracks
both theme-kind changes and same-kind color changes, including `workbench.colorCustomizations`.

```tsx
import { useActiveVSCodeTheme } from '@microsoft/vscode-ext-webview-fluentui';

const { theme } = useActiveVSCodeTheme();

return (
    <FluentProvider theme={theme} /* …your own props… */>
        <App />
    </FluentProvider>
);
```

`useActiveVSCodeTheme()` returns `{ themeKind, theme }`. The lower-level
`useActiveVSCodeThemeKind()` and `createVSCodeFluentTheme()` remain available for consumers that
manage their own color-change invalidation.

Post-processing the generated theme, and everything else about the theming, is covered in
[Fluent theming in detail](#fluent-theming-in-detail) below.

### Monaco theming quick start

```tsx
import { useVSCodeMonacoTheme } from '@microsoft/vscode-ext-webview-fluentui/monaco';

const monaco = useMonaco();
const monacoTheme = useVSCodeMonacoTheme();

useEffect(() => {
    if (!monaco) return;
    monaco.editor.defineTheme(monacoTheme.themeName, monacoTheme.data);
    monaco.editor.setTheme(monacoTheme.themeName);
}, [monaco, monacoTheme]);
```

Applying the theme is left to you, because doing it here would mean depending on Monaco. That is
the whole boundary: the package works out what the user's colors are, and you decide what Monaco
does with them.

The returned object's identity is stable until the derived theme actually changes, so that effect
does not re-run, and Monaco does not repaint, on an unrelated render. It re-derives when the user
switches themes - including between two dark themes, where the theme _kind_ does not change but
every color does, and including `workbench.colorCustomizations` edits that change no theme at all.

`createVSCodeMonacoTheme()` is the same derivation without React, and takes `colors` and `rules`
overrides for consumers who want to post-process. Syntax token colors are **not** derived: `rules`
is empty by default, so Monaco colorizes syntax from its built-in palette. VS Code publishes no
TextMate colors as CSS variables, so anything else would be an approximation this package is not in
a position to choose for you.

See the [Monaco guide](https://github.com/microsoft/vscode-documentdb/blob/main/packages/vscode-ext-webview-fluentui/src/monaco/README.md) for a complete editor component, custom colors and
syntax rules, an imperative integration with cleanup, and the API options. Your application still
owns its Monaco installation and loader/worker setup. The guide also explains what is derived and
why the color list is shorter than the one VS Code publishes.

## Quick start: Fluent-compatible components

```tsx
import { FocusableBadge, Wizard, WizardStep } from '@microsoft/vscode-ext-webview-fluentui/components';
```

Six components ship today, each usable on its own. `Container` is the shell of a full-window surface: scrolling header and
content, over a footer pinned to the bottom. `StepList` is a step indicator that collapses into an
overflow menu and never hides the current step. `StatusList` is a bordered list of stages, each
with a status glyph and a line of evidence, an optional short value (such as a duration) at the end
of its label line, and optional expandable details whose content follows a
documented type scale. Its [`rowHighlight`](./src/components/StatusList/README.md#rowhighlight)
prop selects pointer hover, visible keyboard focus, both, or neither. `Wizard` is all three of those assembled into a
complete wizard surface, for the common case where you do not want to wire them yourself.
`MetricGrid` and `MetricCard` are a dashboard strip: one measurement per card, told apart from
"loading" and "unavailable" without the layout moving, in a grid that goes from one column to four.
`FocusableBadge` is the exception for a badge whose tooltip-only details must be reachable by
keyboard; its visible content names it and the tooltip describes it.

Components style themselves from Fluent `tokens.*`, which resolve against whatever
`FluentProvider` is above them. They work without this package's theming, and importing
`./components` injects no stylesheet.

None of them carry localized strings: every user-visible string is a prop with an English default.
The package ships no translations at all, because string extractors do not scan `node_modules`, so
a string owned here could never be translated by a consumer.

See the [Component guide](https://github.com/microsoft/vscode-documentdb/blob/main/packages/vscode-ext-webview-fluentui/src/components/README.md) for the full catalog, how the
components compose, and how to decompose `Wizard` into `Container` and `StepList` when you need a
layout it does not offer. The [MetricGrid guide](https://github.com/microsoft/vscode-documentdb/blob/main/packages/vscode-ext-webview-fluentui/src/components/MetricGrid/README.md#consumer-formatting-recipes)
also links to duration, count, ratio, and composed-grid recipes from the DocumentDB extension.

## Fluent theming in detail

Everything past the quick start: the mechanism, the things that surprise people, and the one place
a Fluent prop choice decides whether the theming can even apply.

### What it does, mechanically

1. Reads the user's accent color off the DOM and synthesizes a Fluent brand ramp from it through
   LCH/LAB palette math.
2. Remaps roughly fifty Fluent neutral tokens onto `var(--vscode-*)` with fallback chains, so
   surfaces track the active theme, including community themes that leave the ideal token
   undefined.
3. Injects a stylesheet of component-scoped escapes for the cases a Fluent recipe cannot be
   reached through tokens at all.

It follows the user live: VS Code rewrites `data-vscode-theme-kind` on the webview body when the
theme changes, and the hooks observe that attribute.

### Post-process the generated theme

`generateAdaptiveLightTheme()` and `generateAdaptiveDarkTheme()` return the raw Fluent `Theme`
objects, for consumers who want to override individual tokens on top.

### Things to know before you adopt it

**The stylesheet ships itself, and there is no opt-out.** Importing anything from the main entry
injects the overrides. There is no import to forget, no ordering to get right, and no flag to
disable them. If you want unadapted Fluent, use Fluent directly; it costs you nothing.

**The overrides are document-global.** They apply to _every_ Fluent component in your webview,
including ones you rendered without thinking about this package, and including portaled surfaces
such as dialogs, menus and tooltips. That reach is deliberate: portals are exactly why the escapes
are class-based rather than provider-scoped.

**They are still overridable.** Every rule is wrapped in `:where()`, so it carries zero
specificity. Your own plain `.fui-Input { … }` wins regardless of which `<style>` element came
first.

**Content Security Policy.** Griffel, Fluent's own styling engine, injects `<style>` elements at
runtime, and so does this package. Your webview CSP needs `style-src 'unsafe-inline'`, which is
what Fluent already required of you.

**Unit tests under Node.js.** The package imports named exports from `@fluentui/react-components`
and `@fluentui/react-icons`, as webview bundlers need for tree-shaking. Fluent UI 9.74 resolves to a
CommonJS build whose named exports Node.js cannot detect. With that version, let your test runner
transform this package, for example by setting
`test.server.deps.inline: ['@microsoft/vscode-ext-webview-fluentui']` in Vitest.

Fluent UI 9.75 uses native ESM in Node.js and imports the icons' ESM build. Older icons builds,
including 2.0.324, use extensionless imports that Node.js cannot resolve. This repository uses
2.0.345, whose ESM imports include file extensions, and has verified Node-based tests without
Fluent-specific inlining. This is a tested version, not a claim that every earlier icons release is
incompatible.

### Component guidance: Skeleton

The one place the theming cannot decide for you, where the choice of Fluent prop determines
whether the result tracks the theme at all.

Fluent's `Skeleton` and `SkeletonItem` default to `appearance="opaque"`. Pass `translucent`
instead, on the `<Skeleton>` wrapper or on a bare `<SkeletonItem>`:

```tsx
<Skeleton appearance="translucent">
    <SkeletonItem size={24} />
</Skeleton>
```

The two appearances are not two visual styles. They are two different compositing models, and
only one of them can work on an unknown surface:

| Appearance    | Resting fill                      | Sweep                                       | Composites over the card? |
| ------------- | --------------------------------- | ------------------------------------------- | ------------------------- |
| `opaque`      | solid `colorNeutralStencil1`      | `Stencil1 → Stencil2 → Stencil1`, opaque    | no, it paints over it     |
| `translucent` | alpha `colorNeutralStencil1Alpha` | `transparent → Stencil1Alpha → transparent` | yes                       |

An opaque skeleton has to be mixed against the colour of whatever card it sits on. A theme token
cannot know that, so any value is wrong on some surface. This package mixes against
`--vscode-editor-background`, which is right for the default surface and visible as a rectangle on
any other. Translucent has no such problem: it is an alpha overlay, so it picks up the card's own
colour and hue for free, on every theme.

Two consequences worth knowing:

- The sweep runs in **opposite directions**. Opaque peaks at `Stencil2`, which sits closer to the
  surface, so the band reads lighter on a light theme. Translucent adds `Stencil1Alpha` to its own
  base, so its band can only read darker. Mixing the two appearances in one view looks like a bug.
- Translucent needs nothing from this package. Its `*Alpha` tokens come from Fluent's own
  light/dark themes and are already theme-kind correct, which is why it is the appearance that
  survives contact with community themes.

## Public surface

| Entry          | Exports                                                                                                                                                            |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `.`            | `VSCodeFluentProvider`, `useActiveVSCodeTheme`, `useActiveVSCodeThemeKind`, `createVSCodeFluentTheme`, `generateAdaptive{Light,Dark}Theme`                         |
| `./components` | `Container` and its family, `FocusableBadge`, `MetricGrid`, `MetricCard`, `StepList`, `StatusList` and its details building blocks, `Wizard`, and their prop types |
| `./monaco`     | `createVSCodeMonacoTheme`, `useVSCodeMonacoTheme`, `DEFAULT_MONACO_THEME_NAME`, and their option and theme types                                                   |

The palette math and color-ID list are internal. The Monaco entry produces structurally typed
theme data without a peer or runtime dependency on `monaco-editor`; consumers provide their own
editor integration.

## License

MIT

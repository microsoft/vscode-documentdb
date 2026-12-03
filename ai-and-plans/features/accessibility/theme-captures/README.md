# Accessibility theme captures and contrast matrix

These are reproducible inputs for the first-pass assessment of #775, #382, #771 and
the focused Table-row text symptom of #778. They were collected from installed
Visual Studio Code **1.147.0** with four isolated profiles and no
`workbench.colorCustomizations`.

## Captures

[`captures/vscode-1.147.0/`](./captures/vscode-1.147.0/) contains the resolved
`--vscode-*` variables injected into a real VS Code webview, plus the active theme
name and kind, body theme classes and data attributes, color-customization
inspection, browser details, and `forced-colors` / `prefers-contrast` media-query
results.

| Exact `workbench.colorTheme` value | Capture file                                                   | Theme kind                   |
| ---------------------------------- | -------------------------------------------------------------- | ---------------------------- |
| `Light 2026`                       | [`light-2026.json`](./captures/vscode-1.147.0/light-2026.json) | `vscode-light`               |
| `Dark 2026`                        | [`dark-2026.json`](./captures/vscode-1.147.0/dark-2026.json)   | `vscode-dark`                |
| `Default High Contrast`            | [`hc-dark.json`](./captures/vscode-1.147.0/hc-dark.json)       | `vscode-high-contrast`       |
| `Default High Contrast Light`      | [`hc-light.json`](./captures/vscode-1.147.0/hc-light.json)     | `vscode-high-contrast-light` |

Both `workbench.colorCustomizations` and its inspected default are empty in these
profiles. The capture records also show that all four VS Code themes report
`forced-colors: false` and `prefers-contrast: false` inside the webview. A VS Code
high-contrast theme therefore does not, by itself, activate the CSS
`@media (forced-colors: active)` branch.

## Reproduce the capture

On Windows, with Node.js and VS Code installed:

```powershell
cd docs\ai-and-plans\features\accessibility\theme-captures
$version = '1.147.0'
node .\capture-themes.mjs --code "$env:LOCALAPPDATA\Programs\Microsoft VS Code\Code.exe" --out ".\captures\vscode-$version"
```

Set `$version` to the installed VS Code version. To capture one theme, add
`--only light-2026`, `--only dark-2026`, `--only hc-dark`, or `--only hc-light`.
The script writes one JSON file per selected theme.

The script starts VS Code with a throwaway `--user-data-dir` and
`--extensions-dir`, setting only the requested theme and disabling automatic
light/dark and high-contrast theme switching. The extension-development probe
opens a webview, reads the resolved variables VS Code places on
`document.documentElement.style`, and posts those values and theme metadata back
to the extension host, which writes the capture. It does not read or modify the
operator's normal VS Code profile. The temporary profile and extension directories
are removed after capture.

The probe source is in [`probe-extension/`](./probe-extension/); the runner is
[`capture-themes.mjs`](./capture-themes.mjs). The probe is development-only and
must not be packaged as an extension.

## Open the contrast matrix

Start the L2-dev views server from the repository root:

```powershell
npm run watch:views
```

Then open the matrix in a browser using Vite's filesystem route (replace the path
with the absolute path to this checkout):

```text
http://localhost:18080/@fs/<absolute-checkout-path>/docs/ai-and-plans/features/accessibility/theme-captures/contrast-matrix.html
```

The page loads all four captures in parallel, imports this branch's
`dataGridTheme.scss` and react-data-grid's installed stylesheet, and uses the
extension's `createVSCodeFluentTheme`, `TypedValueCell` and `MetricCard` sources
for their corresponding preview tokens and glyphs. It computes contrast in the
page after compositing alpha colors over the captured, resolved row surface.
Focus examples are visual state samples; they do not prove keyboard behavior or
screen-reader output.

The matrix is a browser-based first pass, **not an installed-workbench
measurement**. The backgrounds and foregrounds come from the captured themes,
but the page does not run inside a real `vscode-webview://` Collection View. It
does not emulate OS forced-colors. Confirm the final behavior in an installed
workbench, including user color customizations and an actual focused Table.

The page's sliders vary the Table type-marker opacity, Query Insights info-icon
opacity, and single-color focus-ring width across all four theme panels. It also
summarizes the relevant WCAG contrast criteria and the original issue/closeout
requests. The info-icon samples compare the existing Fluent foreground token
with VS Code's customizable `descriptionForeground` token. Slider results remain
**calculated from theme definitions**; changing a slider does not change VS Code
settings or product code.

`type-marker-proposals.html`, served the same way, covers only the Table type
marker (`Ab`, `{ }` and the other `TypedValueCell` glyphs). For each theme it
renders the real component in the ordinary, hover, selected and selected-hover
row states against candidate opacities and `descriptionForeground`. It also
reports the worst 4.5:1 case across all themes.

The outcome of these comparisons is recorded in
[decisions 0010-0012](../decisions.md). Both pages pin the pre-change type-marker and
info-glyph styles in their "current" samples, so they remain a baseline after the
product change.

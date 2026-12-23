---
feature: accessibility
kind: review
status: active
---

# Create Index vector field accessibility review

OpenAI Codex reviewed the shared field picker and its four callers against `db7d33fb`.

## Vector field name and required state

- [#1223](https://github.com/microsoft/vscode-documentdb/issues/1223) (severity 2). The Vector tab displayed “Vector field” but the input exposed “Field name”. Reuse the localized heading so speech input and the visible label agree.
- [#1224](https://github.com/microsoft/vscode-documentdb/issues/1224) (severity 2). The visible required marker belonged to the section. The combobox now exposes the same requirement through `aria-required`, leaving form validation unchanged.

The implementation commit “Expose the Vector field name and required state in Create Index” scopes both options to the vector caller. A global change would incorrectly rename the Standard and Wildcard pickers. The DOM regression test renders the actual Fluent drawer and switches from Standard to Vector. The Standard control retained its original name and omitted the required state. On the base revision the test could not find the vector input by its visible label. After the change, the label and required assertion both passed.

Copilot review, independent cross-vendor validation and human decisions are pending. The DOM checks do not establish Windows screen reader announcements or voice control behavior. The accessibility testers still need to verify both issues.

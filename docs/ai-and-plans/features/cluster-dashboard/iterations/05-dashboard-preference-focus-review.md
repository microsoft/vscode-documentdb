---
feature: cluster-dashboard
kind: review
status: draft
created: 2026-12-20
---

# Keyboard focus during dashboard preference saves

For #1204, pressing Space on **Show dashboard when connecting** disabled the focused input. Chrome moved focus to the document while the write was pending. Re-enabling the input did not restore its place in the tab order for that interaction.

The checkbox now exposes the pending state with `aria-disabled`. The change handler ignores further toggles until the write settles. This preserves the optimistic check mark and the existing rollback on failure. There is no call to refocus the checkbox, so a user can navigate away during a slow save.

## Verification

- The two dashboard regression cases failed against the native disabled input and passed with the guard. Both exercise a second activation while the write is pending.
- A local Chrome fixture with a stubbed extension client reproduced focus loss with Space before the change. After the change, focus stayed on the input through both a failed save and a successful retry.
- Windows VS Code at 200% text size, screen reader output and independent review remain pending.

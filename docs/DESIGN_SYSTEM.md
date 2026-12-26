# UI proposal

[Static design sheet](WIREFRAMES.html) shows the desktop overview, mobile home, entry sheet and duplicate review. Figures are synthetic. The sheet illustrates hierarchy and spacing. Its labels represent proposed controls. It contains no application logic.

## Layout and interaction

| Width | Overview and activity | Quick entry |
|---|---|---|
| 320 / 375 / 390 px | One column, safe-area bottom navigation for Home, Activity, Add, Analytics, More. Cards grouped by date, full-screen filters. More holds secondary pages, workspace, profile and theme. | Persistent center Add, bottom sheet, numeric keyboard, amount focused, sticky submit above keyboard. Scroll within sheet when short. |
| 768 px | Collapsible rail or menu, two columns where content fits, touch-sized rows. | Drawer with keyboard-safe actions. |
| 1024 / 1440 px and up | Collapsible sidebar with all nine destinations, family, profile, theme and active state. Constrain reading width. Summary and charts beside budget and activity. Transactions table with detail drawer. | Header action opens a right drawer. Keyboard shortcut when focus is outside inputs. Escape restores trigger focus. |

Quick entry follows amount → type → category → wallet → local date → save. Default expense, today and last authorized wallet. Suggest frequent categories and merchant matches locally from scoped history, allow inline category creation and expose optional description, merchant, notes, member, tags and reference under Details. Transfer replaces category with distinct destination, shows both legs and a separate fee. Save & add another resets key and amount only after commit. Failed requests retain input. A disabled submit and server idempotency protect against double taps.

Use one period selector for month, previous month, last three or six months, year to date and custom range. Label chart lookback explicitly. Compare partial months against equivalent elapsed days and show exact dates. Current balance stays dated today, with a separate period-end figure. Drill down from cash flow, category donut and ranked spending into filtered activity. Text and data table equivalents accompany every chart. Keep private search terms, descriptions, amounts and credentials out of URLs. Shareable filters only include non-sensitive range and sort settings.

## Tokens and states

- Inter, self-hosted with system fallback. Tabular IDR numerals. Body 16 px, supporting text 14 px, titles 20–24 px, key figure 28–36 px. Allow wrapping and expansion in both languages.
- Primary #059669, deep #064E3B, expense/error #DC2626, warning #D97706, text #0F172A, secondary #64748B, surface #F1F5F9. Use #047857 for white-label buttons, #475569 for small muted text, #92400E for warning labels on light surfaces. Pair color with signs, labels, distinct markers and patterns.
- Dark proposal uses #0F172A canvas, #1E293B surfaces, #F1F5F9 text, #CBD5E1 secondary, #6EE7B7 positive and #FCA5A5 negative. Persist light/dark/system and locale only as non-sensitive preferences.
- 4/8/16/24/32 px spacing, 12–16 px corners, 44 px minimum targets, 150–200 ms motion with reduced-motion override. No required hover or swipe-only action.
- Loading skeleton with busy state, empty state with next action, inline correction and retry, live-region success toast. Announce pending status and quota failures. Confirm void, bulk changes, credentials, category merges and period decisions with impact descriptions.
- Aim for [WCAG 2.2 AA](https://www.w3.org/TR/WCAG22/). Test 4.5:1 normal text, 3:1 large text and UI boundaries, visible focus, semantic labels, tab order, keyboard traps, modal focus return, 200% zoom and reflow. Validate translated strings and screen readers separately.
- The production build includes a manifest, icons and standalone shell. Cache Storage holds one versioned static fallback. Use immutable HTTP caching for fingerprinted public assets. Offline state explicitly marks data unavailable. No financial data, drafts or auth responses in a service worker cache.

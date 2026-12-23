# The look: paper register

The pictures are in [design/mockups.html](design/mockups.html): the day's entry, sign-in and the admin dashboard. Open that file in a browser before any design task. Where this document and the mockup disagree, the mockup wins for those three screens and this document wins everywhere else.

## 1. The idea

Cooks and storekeepers already keep ruled ledger books: names down the left, figures down the right, a total under a double rule, a signature when the day is closed. The app is the tidy version of that book.

- **Character:** plain, sturdy, readable in a hot kitchen.
- **Signature:** every total sits under a double rule (`border-top: 3px double`). Totals only. Nothing else in the app uses a double rule.
- **Two rich places:** the day's entry (large figures in ruled rows) and the register (a grid of days, entered or red). Every other screen stays quiet.

## 2. Tokens

Defined once in `app/src/index.css` as Tailwind theme variables. Screens use the token names, never raw colours or Tailwind's built-in palette (`slate-*`, `gray-*`, `red-*` and so on).

| Token | Value | Use |
|---|---|---|
| `paper` | `#fbfbfa` | page background |
| `surface` | `#ffffff` | inputs, bottom bar, side bar |
| `ink` | `#1a1c1b` | main text, strong rules |
| `ink-2` | `#565b58` | secondary text |
| `ink-3` | `#707572` (was `#868b88`, darkened in T42 to reach 4.5:1 on paper and white) | faint text: "of 42", column heads, axis labels. Never for text someone must read to act |
| `rule` | ink at 12% | row lines |
| `rule-2` | ink at 22% | input borders, frame lines |
| `accent` | `#1f5c43` by default | main button, selection, "entered". **Comes from the client's config** |
| `accent-soft` | accent mixed 10% into white | selected choice background |
| `red` / `red-soft` | `#b3261e` / `#f9e9e7` | missing, negative, refused, destructive |
| `amber` / `amber-soft` | `#7a5200` / `#f8efd9` | low stock, waiting to send, warnings |

Rules:
- One accent. It is never used for decoration, headings or icons.
- Red and amber only carry meaning. There is no green "success" colour besides the accent.
- No gradients, no shadows, no glows, no coloured backgrounds on sections.
- Light theme only.
- The client's accent must reach 4.5:1 contrast against white. The config loader refuses one that does not.

**Type.** Atkinson Hyperlegible Next, bundled with the app (no web request), weights 400, 500, 600. `font-variant-numeric: tabular-nums` everywhere. Sizes: 12, 13, 14, 15, 16, 17, 20, 22, 26, 34, 44. Hierarchy comes from size and ink step before weight. Sentence case everywhere; no uppercase labels, no italics, no letter-spacing changes.

**Space.** Multiples of 4. Page edge 16 on phones, 32 on wide screens. Inside a group 8 to 12; between groups 20 to 36.

**Corners.** Controls 8. Small marks 3 to 6. Nothing is a pill or a circle except status dots.

**Lines instead of boxes.** A section is a title with a 1px `ink` rule under it, then rows divided by 1px `rule` lines. No cards, no card-in-card, no bordered panels around groups of rows.

**Touch.** Anything tappable is at least 48 high on phones. Entry rows are 56 to 60 high. Number boxes are 88 wide, 44 high, right-aligned, 20px figures.

**Icons.** `lucide-react`, 20px, stroke 1.5, in the colour of their text. Used in the bottom bar, for previous/next, and for a few actions (camera, download, close). Never beside section titles or in figures. No emoji anywhere.

**Motion.** Colour and opacity changes of 120ms on press and focus. Nothing loops, bounces, slides in or scales.

## 3. Words

- A screen's title is the date, the place or the thing ("Friday 18 December", "Market Road kitchen", "Invoices"). Never a greeting.
- Short labels. No exclamation marks. No full stop on labels, buttons or single-line notes.
- Sync status is plain text: "All sent 14:32", "3 waiting to send", "Offline".
- A figure says what it is measured against: "201 served of 248", "3 l left after, reorder at 5", "91% average this month".
- Numbers and dates are formatted for the place's locale through the existing helpers.
- Every new or changed string goes into every language file.

## 4. Shared parts

All in `app/src/ui/`. Screens are built from these and from plain layout; a screen does not style its own buttons or inputs.

| Part | What it is |
|---|---|
| `Button` | `primary` (accent, one per screen), `plain` (ink text, rule-2 border), `quiet` (accent text, no border), `danger` (red text, red border). Height 48, or 36 with `size="small"` on wide screens |
| `IconButton` | 48 square, needs an accessible label |
| `TextField`, `Select`, `TextArea` | label above in 14px ink-2, 52 high (36 in dense desktop filters), rule-2 border, error text below in red |
| `NumberField` | the right-aligned figure box. `empty` state with a darker border when a value is still expected. Optional unit shown after it |
| `Choice` | the toggle for multi-select (menu), with a tick when on |
| `Section` | title, optional right-hand note, the ink rule |
| `Row` | name (with optional second line), optional faint note, trailing content. Fixed min height |
| `TotalRow` | the double rule, label, figure. The only place the double rule lives |
| `Tabs` | text tabs on an ink baseline |
| `PageHeader` | title, optional subtitle, optional actions or filters on the right |
| `Figure` | label, large number, one line saying what it compares to. No icon, no mini chart |
| `Notice` | one-line message with a status dot; `amber` or `red`; optional action |
| `StatusDot` | 8px dot: accent, amber or red |
| `DayMark` | the register square: entered, missing, not a working day, today |
| `Dialog` | for the correction reason and confirmations. Full-width sheet from the bottom on phones |
| `EmptyState` | one sentence and, where it helps, one button. No illustration |
| `DataTable` | existing; restyled: faint 13px column heads, row rules, right-aligned figures, unit in its own narrow column |

## 5. Screen patterns

- **Entry screen (phone).** Top line: place on the left, sync status on the right. Then the date with previous and next. Sections of rows. A fixed bottom area with the running total and the one primary button, above the bottom bar. See the mockup.
- **List screen.** `PageHeader`, optional filter row, then rows. Each row: main text, a second faint line, and a status or figure at the right. The whole row is the tap target.
- **Detail screen.** `PageHeader` with a back control. Facts as label and value rows. Lines as a table with a `TotalRow`. Actions at the bottom on phones, top right on wide screens.
- **Ledger.** A ruled table: Date, Movement, In, Out, Balance, with the closing under the double rule. No signs: the column says which way it went. One number of decimals for the whole page; the unit once, in the subtitle. On phones the date sits under the movement.
- **Calendar month (wide).** A line under each week, the day's number and then its mark.
- **Form screen.** One column, fields in the order someone would say them aloud, one primary button at the end. On wide screens the column is at most 560 wide.
- **Dashboard (wide).** Side bar 224 with text-only navigation. A strip of `Figure`s, the first larger. One large chart. A ranked list beside it. The register below. See the mockup.
- **Phone navigation.** Bottom bar, at most five items, icon above a 12px label, current item in ink and 600.
- **Wide navigation.** Side bar, text only, groups under a faint label, current item on `paper` with a hairline.

## 6. Charts

- One main chart per screen. Lines for trends, a ranked list with thin bars for comparisons between places.
- The tracked series is the accent; the thing it is compared with is a dashed `ink-3` line; a problem point is a hollow red circle with a short red label.
- Grid lines in `rule`, axis labels 12px `ink-3`, a solid ink baseline.
- If the scale does not start at zero, the chart's note says where it starts.
- No line, target or other label runs through a label (`modules/watch/labelSpot.ts` finds the place).
- No legends in boxes, no area fills, no rounded bars, no more than two series unless the data needs it.

## 7. Never

Gradients. Shadows. Cards inside cards. Pills. Emoji. Coloured icons. "Welcome back". Uppercase spaced labels. Rows of identical stat cards with icons or sparklines. Centered hero layouts. Skeleton shimmer. Any colour or font size not in section 2.

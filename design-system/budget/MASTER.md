# Budget app design system

Direction: **calm monochrome + green** (chosen 2026-12-01). Tokens live in
`apps/mobile/src/ui/theme.ts`; components in `apps/mobile/src/ui/components.tsx`. This file is
the why, so future screens stay consistent.

## Colour

| Token | Value | Use |
| --- | --- | --- |
| `background` | `#F7F8F7` | Every screen (cool off-white, never pure white) |
| `card` | `#FFFFFF` | Cards, with a hairline `border` (`#E6E9E7`), no shadows |
| `text` / `primary` | `#111413` | Body text, primary buttons, selected chips, active tab |
| `muted` | `#6B7270` | Secondary text, captions, inactive tabs |
| `primarySoft` | `#EEF1EF` | Secondary buttons, icon circles, pressed rows |
| `positive` | `#1F8A5B` | **Only** money coming in and progress. Never decoration |
| `warning` | `#8A5A00` | Money taken back out of goals or the fund; over-budget categories |
| `danger` | `#C0362C` | Destructive actions and errors |

Rule: if green appears, it must mean "money in" or "progress". Black is the action colour.

## Type

System font (SF Pro on iPhone). Every amount uses tabular figures (`fontVariant: ["tabular-nums"]`).

| Style | Size / weight | Use |
| --- | --- | --- |
| `display` | 40 / 700 (steps down to fit one line) | The "Free to spend" balance only |
| `title` | 28 / 700 | Screen greeting |
| `bodyStrong` | 16 / 600 | Card and goal titles |
| `body` | 16 / 400 | Row titles, text |
| `amount` | 16 / 600, tabular | Amounts in rows |
| `caption` | 13 / 400, muted | Details under titles |
| `overline` | 12 / 600, uppercase, tracked | Section headers and card titles |

## Shape and spacing

- Radius: cards 20, buttons and inputs 14, tags 10, chips fully round.
- Spacing scale: 4 / 8 / 12 / 16 / 24 / 32. Screens pad 16; cards pad 16.
- Touch targets at least 44pt (chips 40 + hit slop, icon buttons 44).

## Components

- **Button**: primary (black), secondary (soft), danger (soft red). Disabled is a flat grey,
  never a faded version of the pressed state.
- **Card**: white, hairline border. Group related rows inside one card with `Divider`s rather
  than one card per row.
- **ListRow**: icon circle, title (up to 2 lines), detail (up to 2 lines), amount. Amounts
  never truncate; under 360pt wide the amount moves under the title.
- **SectionHeader**: overline label outside the card, optional action ("See all").
- **IconCircle**: soft circle; `positive` tone for income, `warning` for money taken out.
- **DateChips**: Today / Yesterday / Other date (reveals a field that echoes the date in words).

## Motion

- Press feedback on buttons and cards: scale 0.97, ~120ms strong ease-out
  (`cubic-bezier(0.23, 1, 0.32, 1)`), a Reanimated shared value with `withTiming` on the UI
  thread (no React render per press). With Reduce Motion: a slight dim instead.
- List rows only tint when pressed (tapped often, so quiet feedback).
- No animation on progress bars, tab switches or data. Screen transitions are the platform's.

## Content

- Long names wrap (they identify things); details may clamp at 2 lines; amounts never truncate.
- Dates read as words ("25 Nov 2026", "Sat 29 Nov"); never show raw `YYYY-MM-DD` except in
  an input.
- Worst-case data (long names, ZiG amounts in the millions, 320pt screens) is the test, not the
  demo data.

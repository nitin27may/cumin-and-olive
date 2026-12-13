# Design

The rules the screens follow. Tokens live in `app/globals.css`, shared controls in `components/ui.tsx`. Words are in
[words.md](words.md). Where the app does not yet follow a rule, it is listed under Known gaps.

## Principles

1. A screen says what it is for and offers one primary action, at 390 px and at 1440 px.
2. Phone first. The desktop layout adds columns; it does not add different features.
3. Colour is never the only signal. Pair it with a word, a number or an icon.
4. Ask for the least at first run. Optional settings come later.

## Type

Body text is Atkinson Hyperlegible Next. Headings and large figures are Bricolage Grotesque (`font-display`).

| Role | Classes |
|---|---|
| Page title (one `h1` per page) | `text-2xl font-bold leading-tight`, through `PageTitle` where the page has a title bar |
| Section title | `text-lg font-semibold` |
| Card title in a list | `font-semibold leading-snug` |
| Body | base size, 16 px |
| Secondary | `text-sm text-muted` |
| Large figure | `font-display text-2xl font-bold tabular-nums` or larger |

Numerals: the body face draws a slashed zero. Keep it in body text, where it separates 0 from O. Headings and large
figures use the display face, which does not. Figures that line up in columns use `tabular-nums`.

## Space and shape

| Use | Value |
|---|---|
| Page gutter | `px-4`; `lg:px-6` on `main` |
| Card padding | `p-4`, `lg:p-5` for form sections; `p-3` for cards in a two-column phone grid |
| Between cards | `space-y-4` or `gap-3` |
| Reading and form width | `max-w-md` for sign-in, `max-w-xl` for short text pages |
| Corners | `rounded-control` (buttons, fields), `rounded-card`, `rounded-sheet` |
| Desktop | from `lg` (1024 px): side rail replaces the header and bottom bar |

## Colour

Teal (`primary`) for actions and the current location. `ok`, `warn` and `bad` for state only. `accent` (amber) sparingly.
Each has a `soft` background. Both themes are defined as tokens; never write a raw colour in a component.
`tests/contrast.test.ts` checks the pairs.

## Buttons

| Variant | Use |
|---|---|
| `primary` | The one thing this screen is for. At most one in view |
| `secondary` | Other real actions |
| `ghost` | Alternatives and dismissals, such as other ways to sign in |
| `danger` | Deleting |

A button that goes somewhere is a `LinkButton`. Tap targets are at least 44 px. A control may be tighter only with
`lg:pointer-fine:` (a wide screen with a mouse or trackpad), never by width alone: a tablet in landscape is wide and
touched.

## Controls

Pick one of a few short options: `Segmented`. Pick several: `Chip`. On or off: `SwitchRow`. A choice that needs a line of
explanation: `ChoiceCard`. Text: `Field` with `Input`, `Select` or `SearchField`.

A radio group or tab list is one tab stop and moves with the arrow keys, Home and End (`lib/ui/roving.ts`). Do not
disable its options while a choice is saving, because the focused option would lose focus.

`Field` links the hint or error to its control and marks it invalid, provided the control is its direct child with
`id` equal to `htmlFor`. Show an error only after the person has typed in the field or tried to submit, and turn the
browser's own bubbles off (`noValidate`).

## Without a photo

Most recipes and ingredients have none, so no card reserves room for one. A recipe in the library gets a small course icon
on a cuisine tint (`CourseTile`); an ingredient gets its aisle icon; meal cards and list rows show text only.

## States

Every list has an empty state that says why it is empty and what to do (`EmptyState`). Every action answers next to where
it was made (`Banner`, or the button's `loading`). Errors are in plain words, with the next step.

Today and the plan page show a skeleton (`PageSkeleton`) while the server builds them. The plan page uses `Suspense`
inside the page, because a `loading.tsx` above a `notFound()` would turn a 404 into a 200. Without a connection,
`OfflineNotice` says so under the header on every page.

## First run

| Path | Taps (typing not counted) |
|---|---|
| Home to a plan on this device: Make a plan, Next four times, Generate plan | 6 |
| That plan to an account: Save plan, Email me a code, Continue, then date of birth and Save profile | 5 |

The device plan is carried into the new household after the profile is saved; `tests/e2e/anonymous-plan.spec.ts` covers
it. A signed-in person without a profile is offered "Finish setup", never sign-up again. A visitor with a device plan is
offered that plan first.

## Printing and sharing

Pages printed from the browser use `app/print.css`: no header, side rail, bottom bar, sheets or controls, black on white in
both themes, and no forced paper size. Mark new screens up rather than adding selectors: `data-print="hide"` for what
does nothing on paper, `"keep"` for a button whose text is content, `"open"` for a closed `details` that must print, and
`"days"` or `"columns"` for two columns. Every other button is hidden.

The plan's Print or share sheet makes the PDFs, sends them or the week as text to the device share sheet, and always
offers download or copy beside it. There are no public links. The paper size (A4 until changed) is kept on the device.

## Known gaps

None recorded.

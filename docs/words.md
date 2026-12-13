# Words

One name per thing. Use the name in the first column for headings, navigation, buttons, file names a person sees and
documentation. "Also seen" lists wording that should be replaced when the file is next edited. The plan list and the week
pack are named here ahead of the pull requests that add them.

## Places and documents

| Name | What it is | Also seen |
|---|---|---|
| Today | A member's home page | "Plan" (navigation label for `/`) |
| Plan | A set of days with meals. `/plan/[id]` shows one | |
| Plans | The list of plans | |
| Groceries | The shopping list page. In running text, "grocery list" | "Grocery list" as a heading, "Shopping list", "What to buy", "Open list", "Open grocery list" |
| Prep guide | What to cook or soak ahead, by day | "Meal prep guide", "Open prep guide" |
| Cook mode | Full-screen steps with timers | |
| Recipes | The recipe library | |
| Ingredients | The ingredient library | "Foods" (phone bottom bar) |
| Your foods | Packaged foods a household added from labels | "Foods" |
| Week pack | The PDF to cook and shop from | "Full report (PDF)", "Download PDF" |
| Fridge schedule | The one-page PDF for the fridge | |
| Excel | The spreadsheet download | "Download Excel" |

## People

| Name | Meaning |
|---|---|
| Account | The email address a person signs in with |
| Meal profile | One person's targets and portions. "Profile" once the context is clear |
| Household | The people who share plans and the grocery list |
| Kitchen | Only in the automatic household name, such as "Sam's kitchen". Do not use it for the household elsewhere |
| Owner, member | The two household roles |

## Actions

| Use | Not |
|---|---|
| Make a plan | Create a plan, Generate (except the wizard's final "Generate plan" button) |
| Sign in | Log in |
| Create account | Sign up, Register |
| Email me a code | Send OTP |
| Share as text, Copy as text, Send the PDF | "Export" |
| Swap, Lock, Portions | |

## Copy rules

- Say "code", never "OTP" or "token".
- An error says what happened and what to do next: "That code has expired. Send a new code."
- A warning leads with the consequence, then the fix.
- No library or provider wording reaches the screen. Map it first (see `lib/auth/browser.ts`).
- No emojis. Sentence case for headings and buttons.
- Do not type the product name into new code. It is moving to a single module before the rename.

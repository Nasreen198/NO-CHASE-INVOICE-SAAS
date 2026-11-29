# Milestone 8: design, currency conversion and Settings

Branch `milestone-08-design-currency-settings`. Source: Razeen's list (D54 #2, #3, #4, #7, #8), decisions D56–D59, change CHG-20.
WhatsApp stays on hold (D55). Invoice creation is M9; client email (Composio) M10; accounting sync M11 (D60).

## Goal
The dashboard tells a business owner, in one number and in their own currency, what is owed and what came in, while the
app gets a calmer colour set, a fixed foldable sidebar and a proper Settings area.

## Scope and requirements
| ID | What | Source |
|---|---|---|
| REQ-UI-010 | Colour set F: midnight-blue sidebar, warm off-white page, white cards, gold highlights, midnight-blue buttons; red tint only for urgent items; lateness shades gold → red; light and dark themes; WCAG AA text contrast | D56 |
| REQ-UI-011 | Sidebar fixed while the page scrolls; fold button shrinks it to icons (labels as tooltips and screen-reader names); remembered in this browser. **Changed on screen (Nasreen, 2026-11-29, D62):** phones and tablets get the same side menu; on phones it starts folded and slides over the page when unfolded; Light/Dark lives in the menu | D58, D62 |
| REQ-FX-001 | Daily exchange rates from ExchangeRate-API open access, kept in `public.fx_rates` (reference data, readable by signed-in users, written only by the background job) | D57 |
| REQ-FX-002 | Dashboard: Outstanding, Overdue, Received, age rings and the money-coming-in wave converted into the home currency (≈, rates' date, source credit); each currency's own amount listed under the total; currency switch removed | CHG-20 |
| REQ-FX-003 | Without usable rates (none, or older than 7 days), or for a currency the source doesn't list: show per-currency figures and say why. Nothing outside the dashboard is converted | CHG-20 |
| REQ-SET-001 | Settings area with sections: Profile (your name, D62), Business, Reminder rules, Sending, Appearance, Team, Audit log, Integrations, NoChase health (staff only); old links keep working | D59, D62 |
| (D62) | The round initial at the top right shows the person's name and email; the greeting uses the first name when set | D62 |

## Database (new migration `20261128002400_m8_fx_rates.sql`)
- `public.fx_rates (day date, currency char(3), per_usd numeric > 0, source text, fetched_at timestamptz, pk (day, currency))`.
  No `business_id`: shared reference data like `public.currencies`. RLS on; `select` for `authenticated` and `api_user`; no writes.
- `private.fx_save(p_day date, p_rates jsonb, p_source text)`: security definer, upsert; only `nochase_api` (the worker) may call it. Checks codes `^[A-Z]{3}$` and positive rates.
- `private.enqueue_daily_jobs()` also queues one `fx_refresh` job (no business). `private.enqueue_fx_refresh()` for the operator after deploy.
- Rates older than 30 days are removed when new ones are saved.

## API
- Job handler `fx_refresh`: GET `https://open.er-api.com/v6/latest/USD` (10 s timeout), checks `result = success`, saves via `fx_save` with the source's update date. Provider is injectable (fake in tests). Idempotent.
- `GET /dashboard/outstanding` and `GET /dashboard/overview` gain `converted`: home currency and exponent, `rates_as_of`, `source`, converted totals in home minor units (BigInt maths; rates scaled to 10^12; half-up rounding), and `not_converted` currencies. `null` with a `reason` when rates are missing or stale.

## Web
- `index.css` tokens for set F (light + dark) and sidebar tokens.
- `AppShell`: sticky full-height sidebar; fold button; Audit log, Team and Health move into Settings.
- `Dashboard`: converted key figures with per-currency chips; converted age rings; converted wave; credit line; fallback.
- `Settings`: section layout (`/settings/:section`): Business, Reminder rules, Sending, Appearance (theme, folded sidebar), Team, Audit log, Integrations, Health (staff).

## Acceptance
- A business with INR home currency and USD + EUR invoices sees one INR Outstanding figure equal to the sum of the converted balances, and each currency's own total.
- No rates, or rates older than 7 days: per-currency figures and a plain note; nothing breaks.
- Reminders, invoice pages, priority and imports still show each invoice's own currency.
- The sidebar stays in place while scrolling and folds to icons; the choice survives a reload.
- Old links (/audit, /team, /ops) still open the right page.
- Web, API and browser tests pass; no sideways scrolling at 375 px; text contrast AA in both themes.

## Risks
- Rates source changes or goes down → fallback to per-currency figures; job failure shows on the staff health screen.
- Converted figures read as exact → always marked ≈ with the date.

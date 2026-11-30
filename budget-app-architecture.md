# Budget App — System Architecture

Version: 2026-10-19 · Owner: Calvin (Cavy)

> **For the coding agent:** this is the phase-one spec. Build in the order given under *Roadmap*. All money logic lives on the server (the allocation engine). Never use floats for money. Ask before changing any decision listed here; list anything ambiguous under *Open questions* instead of guessing.

## Overview

Phase one is a goal-based budgeting app. Users type in the money they receive, the app allocates it toward an emergency fund and wishlist goals, and progress is sent over WhatsApp. It ships on iOS first and Android later, from one codebase.

**Selling point:** budgeting towards something, not saving for nothing. Each wishlist goal has a price, a priority weight and an optional target date. The app shows when the user will be able to afford it.

**Phase one includes:**

- **Income and expenses:** manual entry of income (salary, incentives, side deals) and expenses, in any currency
- **Emergency fund:** always topped up first
- **Wishlist goals:** priority weights, calculated target dates, and emergency withdrawals that are repaid automatically
- **WhatsApp:** progress nudges and saving tips, sent as approved templates

**Out of scope (deliberately):**

- **Bank or mobile-money integration.** Manual entry keeps the app free of bank credentials and builds trust.
- **The AI financial advisor (chat or voice).** This is phase two, once there is enough user data to learn from.

## Architecture at a glance

```mermaid
flowchart LR
  subgraph Client
    APP[Expo iPhone app<br/>logs money, goals<br/>Face ID lock]
  end
  COG[Cognito<br/>sign-up, sign-in, MFA]
  APIGW[API Gateway HTTP API<br/>validates Cognito JWT]
  subgraph VPC[VPC - private subnets]
    API[Lambda: api<br/>Express app + allocation engine]
    OUTBOX[Lambda: outbox<br/>claims due messages, records sends]
    RDS[(RDS PostgreSQL<br/>IAM auth, encrypted)]
  end
  EB[EventBridge Scheduler<br/>every 5 min + weekly digest]
  SENDER[Lambda: sender<br/>outside the VPC]
  META[Meta WhatsApp Cloud API<br/>approved templates]
  PHONE[User's WhatsApp<br/>only after opt-in]

  APP <-->|sign in| COG
  APP <-->|HTTPS + JWT| APIGW
  APIGW --> API
  API <--> RDS
  OUTBOX <--> RDS
  EB --> SENDER
  SENDER -->|invoke via Lambda API| OUTBOX
  SENDER -->|send template| META
  META -->|delivers| PHONE
  META -->|delivery status webhook| APIGW
```

How the parts relate:

- **App:** signs in with Cognito and only ever calls API Gateway.
- **`api` Lambda:** runs the allocation inside the VPC, and writes money changes and outgoing messages to RDS in the same transaction.
- **`sender` Lambda:** outside the VPC. Delivers those messages to WhatsApp and never touches money.

## Tech stack

| Layer | Choice | Why |
| --- | --- | --- |
| Mobile app | React Native + Expo, TypeScript | One codebase for iOS and Android |
| Navigation | Expo Router | File-based routes |
| Server state | TanStack Query | Caching, retries, offline-friendly fetching |
| Backend API | Node.js + Express on AWS Lambda (via `serverless-http`) | Same Express code runs locally and in the cloud |
| Auth | Amazon Cognito + API Gateway JWT authorizer | No custom password code |
| Validation | Zod | One schema shared by app and API (shared package) |
| Database | Amazon RDS for PostgreSQL | Managed backups, patching, encryption |
| Data access | Drizzle ORM | Typed queries and migrations; light on Lambda |
| Jobs | Amazon EventBridge Scheduler + Lambda | Cron in the cloud |
| Messaging | Meta WhatsApp Cloud API | Direct, no middleman |
| Infrastructure | AWS CDK in TypeScript | All AWS resources as code |
| CI/CD | GitHub Actions, OIDC role into AWS | Deploy on merge, no long-lived keys |
| Monitoring | Amazon CloudWatch + AWS Budgets | Logs, alarms, spend alerts |

**Development environment:** Windows PC, with an iPhone for testing.

- **Day to day:** run the app with Expo Go on the iPhone.
- **Native features:** when something needs native code, use EAS Build development builds, which compile iOS in the cloud. No Mac is needed.
- **Android:** use the emulator on the PC when that phase starts.

**Suggested repo layout (monorepo, pnpm workspaces):**

```
/apps/mobile        Expo app
/apps/api           Express app + Lambda handlers (api, outbox, sender)
/packages/shared    Zod schemas, types, money helpers
/infra              AWS CDK app
/.github/workflows  CI (checks, integration tests, Floci end to end) and AWS deploys
```

## AWS deployment

The backend is serverless: API Gateway and Lambda at the front, RDS PostgreSQL in private subnets, and **no NAT Gateway**, to keep costs low.

| Service | Role |
| --- | --- |
| API Gateway (HTTP API) | Public HTTPS entry point; validates Cognito tokens before any Lambda runs |
| Lambda `api` (inside VPC) | Express app and allocation engine; reaches RDS privately |
| RDS for PostgreSQL (db.t4g.micro, single AZ to start) | All app data; no public access |
| Cognito user pool | Sign-up, sign-in, MFA; the app talks to it directly |
| Lambda `outbox` (inside VPC) | Claims due WhatsApp messages from the DB; records each send result |
| Lambda `sender` (outside VPC) | Reads the WhatsApp token from Secrets Manager; calls Meta's API |
| EventBridge Scheduler | Triggers `sender` every 5 minutes, plus a weekly digest job |
| Secrets Manager | WhatsApp access token |
| S3 | User data exports |
| CloudWatch + AWS Budgets | Logs, error alarms, spend alerts |

**Why there's no NAT Gateway.** A Lambda inside a VPC can reach RDS but not the internet unless a NAT Gateway is added, and that's billed per hour and per GB. Only one job needs the internet (calling Meta), so it lives outside the VPC. Messages get from the app's database to Meta like this (the transactional outbox pattern):

1. **Write to the outbox.** When money changes, `api` writes the WhatsApp message to a `message_outbox` table, in the same transaction as the money change.
2. **Trigger the sender.** EventBridge Scheduler runs `sender` (outside the VPC) every 5 minutes.
3. **Claim due messages.** `sender` invokes `outbox` synchronously through the Lambda API, which works across the VPC boundary. `outbox` claims the due rows (`SELECT ... FOR UPDATE SKIP LOCKED`), marks them as claimed, and returns them.
4. **Send and record.** `sender` calls Meta for each message, then invokes `outbox` again with the results. `outbox` writes them to `notification_log` and marks each row as sent or failed. Failed rows are retried, with a maximum attempt count.

If Meta is down, messages wait in the outbox and are retried. None are lost.

**Database access.** The VPC Lambdas connect to RDS using IAM database authentication. The token is signed locally, so there's no DB password and no Secrets Manager call from inside the VPC. Keep each Lambda's pool size at 1. Add RDS Proxy only if connections become a problem.

**Costs and guardrails:**

- **Credits.** New AWS accounts get US$100 in credits at sign-up, and up to US$200 after onboarding tasks.
- **Use the Paid plan.** The Free plan ends after 6 months or when the credits run out, and AWS then closes the account. The Paid plan gets the same credits.
- **RDS is the main cost.** It draws from the credits. Lambda, API Gateway, EventBridge and Cognito should cost close to nothing at this scale.
- **Budget alerts.** Set AWS Budgets alerts at US$5, US$15 and US$25 a month before deploying anything.

## Data model

Every amount is stored with its own currency and converted only when the user asks. USD and ZiG are never mixed implicitly.

| Table | Key fields | Purpose |
| --- | --- | --- |
| users | id, cognito_sub, name, phone_e164, base_currency, whatsapp_opt_in_at, timezone | Account and WhatsApp consent |
| wallets | id, user_id, currency, balance | One balance per currency held |
| income_entries | id, user_id, wallet_id, amount, source_type (salary / incentive / side_deal / other), received_on, note, essentials_reserved, allocation (jsonb) | Money in; each entry triggers allocation, and stores its exact split so it can be undone |
| expense_entries | id, user_id, wallet_id, amount, category_id, spent_on, note | Spending, logged in two taps |
| categories | id, user_id, name, monthly_limit, currency | Rent, food, transport, and so on |
| emergency_fund | user_id, currency, target_amount | Goal zero, always funded first |
| emergency_fund_contributions | id, user_id, currency, income_entry_id (nullable), amount, created_at | Money put into the fund (null income when added by hand); saved = contributions − withdrawals, derived like goals |
| emergency_fund_withdrawals | id, user_id, currency, amount, reason, withdrawn_on, created_at | Emergency dips from the fund; refilled by later income before goals |
| goals | id, user_id, name, price, currency, priority_weight, target_date (nullable), status (active / paused / achieved) | The wishlist |
| goal_contributions | id, goal_id, income_entry_id (nullable), amount, created_at | Every allocation, traceable to its income; null when added by hand ("Add money") |
| goal_withdrawals | id, goal_id, amount, reason, withdrawn_on, amount_repaid, repaid_at | Emergency dips owed back to the goal |
| allocation_rules | user_id, essentials_amount, goals_share_pct | How each new income is split |
| currency_conversions | id, user_id, from_currency, to_currency, from_amount, to_amount, zig_per_usd, converted_on, created_at | Money moved between wallets at the rate the user typed |
| exchange_rates | base, quote, rate, fetched_at | Unused: rates are typed by the user (decided 2026-11-30). Kept for a possible fetched-rate hint later |
| message_outbox | id, user_id, template_name, payload (jsonb), status (pending / claimed / sent / failed), attempts, available_at, created_at | WhatsApp messages waiting to be sent |
| notification_log | id, user_id, template_name, payload, meta_message_id, sent_at, status | Send history; dedupe; delivery status |

**Money rules:**

- **Storage type:** store amounts as `NUMERIC(14,2)`, never floats. In TypeScript, use a decimal library (e.g. `decimal.js`), or integer cents.
- **Transactions:** every write in one income's allocation runs inside a single DB transaction.
- **Saved amount:** a goal's saved amount is derived as contributions minus unrepaid withdrawals. It is never stored, so it can't drift.
- **Currency:** each goal has one currency. Income in another currency funds it only after the user converts it.

## Allocation engine

Each new income runs through a fixed order: essentials, emergency fund, repayments, goals by weight, and then free money. It runs on the server, in one transaction, and returns a breakdown.

1. **Reserve essentials.** Set aside the user's `essentials_amount` for the month's spending categories.
2. **Top up the emergency fund.** If the fund is below its target, allocate up to the shortfall, or everything that's left if the shortfall is bigger.
3. **Repay goal withdrawals.** Pay off unrepaid withdrawals, oldest first, until they're cleared or the money runs out.
4. **Fund goals by weight.** Take `goals_share_pct` of what remains and split it across active goals by `priority_weight`, normalised to 100%. Apply the deadline override (below) first.
5. **Leave the rest free.** Any remainder stays in the wallet as spendable money.

**Deadline override.** For each goal with a target date:

```
required_g = (price_g - saved_g) / max(1, months_left_g)
```

- **Behind schedule:** if a goal's weighted share is below `required_g`, raise it to `required_g`. Take the difference from the other goals in proportion to their weights.
- **Not enough money:** if the money can't cover every goal that's behind, fund the nearest target date first.
- **Logging:** log each override so it can trigger a `deadline_boost` WhatsApp message.

**Estimated date (goals without a target date).**

```
months = remaining_amount / avg_monthly_contribution(last 3 months)
estimated_date = today + months
```

Compute this on every read and never store it. A goal with no contributions yet returns `null`, and the app shows "add money to see a date".

**Tests.** Unit-test every rule, including:

- The emergency fund partly filled
- Several withdrawals partly repaid
- Weights that don't add up to 100
- Two goals behind schedule with too little money
- Rounding to cents, with the remainder going to free money

## API design

The REST API lives under `/api/v1`. Every route needs a Cognito JWT, validated by API Gateway. The Express app reads the user from the token's `sub` claim. There are no auth routes in the API, because the app signs in with Cognito directly.

`POST /income` returns the full allocation breakdown, so the app can show where the money went straight away.

| Method | Route | Does |
| --- | --- | --- |
| POST | /income | Log income, run allocation, return the breakdown |
| GET | /income?from=&to= | Income history |
| GET / PATCH | /income/:id | One income with its split; edit the note only |
| DELETE | /income/:id | Undo an income: reverses its split exactly, only if nothing has built on it (409 otherwise) |
| POST / GET | /expenses | Log and list spending |
| GET / PATCH / DELETE | /expenses/:id | Fix or delete an expense; the wallet moves by the difference |
| GET | /activity?from=&to= | Everything that moved money, newest first: income, expenses, goal and fund withdrawals, money added by hand, conversions |
| GET / PUT | /emergency-fund | Read or set the target |
| POST | /emergency-fund/contributions | Add spendable money to the fund by hand, up to its target |
| POST | /emergency-fund/withdrawals | Take money out for an emergency; later income refills the fund first |
| POST | /wallets/convert | Move spendable money between USD and ZiG at a rate the user typed |
| GET | /wallets/conversions | Past conversions, newest first (`?limit=1` pre-fills the rate) |
| GET / PUT | /me | Profile setup (name, base currency, timezone, phone); creating it opens a USD and a ZiG wallet |
| GET / POST | /categories | List and create spending categories |
| GET / POST | /goals | List with saved amount and estimated date; create |
| PATCH | /goals/:id | Change weight, date or status |
| POST | /goals/:id/withdrawals | Record an emergency dip with a reason |
| POST | /goals/:id/contributions | Add spendable money to a goal by hand; repays its withdrawals first |
| GET / PUT | /allocation-rules | Essentials amount and goals share |
| GET | /dashboard | Balances, goal progress, month summary |
| PUT | /notifications/preferences | WhatsApp opt-in and frequency |
| GET / POST | /webhooks/whatsapp | Meta verification and delivery status (no JWT; verify Meta's signature instead) |

## WhatsApp notifications

All messages are pre-approved templates, sent through Meta's WhatsApp Cloud API, and only to users who opted in inside the app.

| Template | Trigger | Example |
| --- | --- | --- |
| weekly_progress | Weekly scheduler | You're 64% of the way to your laptop, about 3 months to go |
| goal_date_moved | Income pulls a date closer | That extra deal moved your laptop 3 weeks closer |
| deadline_boost | Deadline override fired | I put extra toward your laptop this month to keep it on track |
| goal_achieved | Goal fully funded | You did it: your laptop is fully saved |
| emergency_fund_full | Fund hits its target | Your emergency fund is complete |
| saving_tip | Weekly or monthly scheduler | A short tip from a curated library |
| log_reminder | No entries for 7 days | Got paid? Log it to keep your goals moving |

How messages behave:

- **One path for everything.** Event messages and scheduled ones are both written to `message_outbox`. `sender` delivers them every 5 minutes.
- **Limits.** A user gets at most one message per day, and the same template never goes to the same user twice within a short window. Both are checked against `notification_log`.
- **Delivery status.** Meta's webhook reports delivered, read or failed, and updates `notification_log`.
- **Prerequisites.** A Meta Business account, a verified business phone number, and approval for each template.

## Security and trust

The app never holds bank details, card numbers or bank logins.

- **Login.** A Cognito user pool handles sign-up, password policy and MFA. API Gateway rejects requests without a valid token.
- **Tokens.** Tokens are kept in `expo-secure-store` and revoked on logout.
- **App lock.** Face ID through `expo-local-authentication`.
- **Network.** RDS has no public access. Its security group accepts only the VPC Lambdas' security group.
- **Least privilege.** Each Lambda has its own IAM role. Only `sender` can read the WhatsApp secret.
- **Encryption.** HTTPS everywhere. RDS and S3 are encrypted at rest with KMS, with automated RDS backups.
- **Abuse limits.** API Gateway throttling (one limit shared by all callers, sized for the database), AWS WAF per-IP rate limits on real AWS, a 100 KB request body cap, and Zod validation on every input.
- **User control.** Data export (to S3, delivered as a presigned download link) and account deletion. This prepares for Zimbabwe's Cyber and Data Protection Act.
- **No ads, no data selling.**

## Build and release

The iOS app is built and shipped entirely from the PC using Expo's cloud services. It needs an Apple Developer account (US$99 a year).

1. **Develop.** Run the Expo dev server and Expo Go on the iPhone, with the API running locally behind a tunnel.
2. **Development build.** `eas build --profile development --platform ios`, once native modules are needed.
3. **Beta.** `eas build --profile production`, then `eas submit` to TestFlight.
4. **App Store.** Submit for Apple review. A privacy policy and in-app account deletion are required.
5. **Updates.** EAS Update for JavaScript-only fixes.
6. **Android.** Same codebase, built with `--platform android`. Needs a Google Play account (US$25 one-off).

**Environments:**

- **Local:** Express and Postgres in Docker on the PC. This is the same code that runs inside the `api` Lambda.
- **Local cloud (Floci):** the real CDK stacks deployed to [Floci](https://github.com/floci-io/floci), a free AWS emulator in Docker, so the AWS setup can be built and learned without a bill. It runs the same templates, Lambdas, Cognito tokens and RDS IAM login, but doesn't enforce VPC isolation or IAM permissions. See `infra/README.md`.
- **Staging and production:** separate AWS accounts under AWS Organizations, deployed by CDK from GitHub Actions. Merging to `main` deploys to staging; a tagged release deploys to production.
- **WhatsApp numbers:** production has its own WhatsApp number.

## Roadmap

1. **AWS foundation:** account on the Paid plan, budget alerts, an IAM Identity Center user (no root use), and CDK stacks for the VPC, RDS and Cognito.
2. **Backend core:** schema and migrations, the allocation engine with full unit tests, and the `api` Lambda behind API Gateway.
3. **CI/CD:** GitHub Actions using an OIDC role, with staging and production.
4. **iOS app:** onboarding, income and expense logging, goals, the dashboard, then a TestFlight build.
5. **WhatsApp:** Meta setup, template approval, `message_outbox`, and the `outbox` and `sender` Lambdas with EventBridge Scheduler.
6. **Hardening:** CloudWatch alarms, a security review, data export and deletion, then the App Store release.
7. **Android:** release on Google Play.
8. **Phase two:** the AI advisor (chat, then voice), likely using Amazon Bedrock.

## Open questions

- [x] Expenses and category limits: every expense comes out of the one spendable balance. A category's monthly limit is a soft budget: an expense that crosses it is saved, and `POST /expenses` returns the category's `budget` (spent vs limit, `overLimit`) so the app warns. *(Decided 2026-11-30.)*
- [x] Exchange rates: typed in by the user when converting, because ZiG's official and street rates can differ and only the user knows the rate they got. The last rate used is pre-filled. The rate is always "1 USD = X ZiG", converted amounts are rounded down to the cent, and only spendable money moves; each conversion is recorded in `currency_conversions`. *(Decided 2026-11-30.)*
- [x] Moving spendable money into a goal by hand (e.g. after a conversion): "Add money" on a goal, `POST /goals/:id/contributions`. Same rules as an income's share: it repays that goal's open withdrawals first, can't exceed what the goal still needs or what's spendable, and marks the goal achieved when complete. The contribution has no `income_entry_id`. *(Decided 2026-11-30.)*
- [x] The same for the emergency fund: "Add money" on the fund card, `POST /emergency-fund/contributions`. The fund needs a target, never goes past it, and the amount can't exceed what's spendable; filling it queues `emergency_fund_full`. The contribution has no `income_entry_id`. *(Decided 2026-11-30.)*
- [x] Recurring income: stays manual, since only logged money is real. The app offers a one-tap "Log salary again" that pre-fills the last salary; a payday WhatsApp reminder can follow. The app finds it with `GET /income?sourceType=salary&limit=1`. *(Decided 2026-11-30.)*
- [x] Goals share: one fixed percentage for all income. Revisit if users ask for a separate side-money share. *(Decided 2026-11-30.)*
- [x] Fixing mistakes: expenses can be edited (amount, category, date, note; the wallet moves by the difference and can't go below zero) or deleted. An income can't be edited in place, because it was already split; it can be undone, which reverses its stored split exactly (including withdrawal repayments), but only while it's the latest income in its wallet, its spendable part is still in the wallet, and its goal and fund money hasn't been withdrawn. Then it's logged again. Incomes from before the split was stored can't be undone. *(Decided 2026-11-30.)*
- [ ] Business model for franchising: one-off price, subscription, or freemium?
- [ ] AWS region: af-south-1 (Cape Town, closest, must be enabled, usually pricier) or eu-west-1? Check data-residency needs.
- [x] Allocation order: essentials stay before the emergency fund. *(Decided 2026-11-30.)*
- [x] Running migrations in AWS: a `migrate` Lambda inside the VPC applies them. The isolated VPC can't reach Secrets Manager without a NAT Gateway or a paid endpoint, so `pnpm infra:migrate` reads the master password from Secrets Manager on the PC and passes it in the invocation. The API itself logs in as `app_user` with IAM tokens only. *(Decided 2026-11-27.)*
- [ ] AWS Organizations with separate staging and production accounts: not set up yet. Everything runs on Floci until the first real AWS deploy.
- [x] Emergency fund balance: recorded in `emergency_fund_contributions`, one row per income that tops it up. *(Decided 2026-10-19.)*
- [x] Essentials: a monthly reserve in the user's base currency, taken from that month's incomes (by `received_on`) until covered; income in other currencies skips it. Each income records what it reserved in `essentials_reserved`. *(Decided 2026-10-19.)*
- [x] Wallet balance means spendable money: income adds essentials + free money; goal and emergency-fund allocations are set aside, not in the balance; expenses subtract; goal withdrawals add back. *(Confirmed 2026-11-30.)*
- [x] Overspending: an expense larger than the wallet's spendable balance is refused (`400 insufficient_funds`), and the app suggests withdrawing from a goal or the emergency fund. *(Decided 2026-11-30.)*
- [x] Emergency fund withdrawals: allowed, like goal withdrawals. Money moves to the wallet, and because the fund is topped up before goals, later income refills it first. Recorded in `emergency_fund_withdrawals`; the fund's saved amount is contributions minus withdrawals. *(Decided 2026-11-30.)*
- [ ] `PUT /notifications/preferences`: the schema has no column for message frequency. Add one, or opt-in only? Decide with the WhatsApp work (roadmap step 5), along with the webhook.
- [x] Overfunding: the engine caps each goal at what it still needs and spreads the excess across the other goals by weight; anything left over becomes free money. *(Confirmed 2026-11-30.)*

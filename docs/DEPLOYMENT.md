# Deploying Drop Studios

## 1. Supabase project

1. Create a project at supabase.com (region: `eu-west-1` Ireland is closest).
2. Link and push the schema:
   ```bash
   npx supabase login
   npx supabase link --project-ref <project-ref>
   npx supabase db push
   ```
   This applies `supabase/migrations/*`, including the five membership plans,
   the dance styles and the weekly timetable. It does **not** run
   `supabase/seed.sql` (local-only test data).
3. Scheduled jobs: the migrations enable **pg_cron** (available on hosted
   Supabase) and schedule:
   - `drop-generate-sessions`: daily, publishes 5 weeks of classes from the weekly timetable.
   - `drop-expiry-reminders`: daily, queues reminders (when enabled in Admin → Settings).
   - `drop-release-holds`: every 10 minutes, frees workshop spots whose checkout was never paid.
   Check them under Database → Cron after pushing.
4. Auth settings: set **Site URL** to your domain and add
   `https://<domain>/reset-password` to the redirect URLs. Keep email
   confirmations on in production. Configure custom SMTP for branded emails.

> **Production status (7 Nov 2026):** all migrations up to
> `20261105000002_square_checkout.sql` were applied to the live project through
> the Supabase Management API. Supabase recorded them under that day's
> timestamps (same names, different version numbers). Before using
> `supabase db push` from the CLI for the first time, align the history with
> `npx supabase migration list` and `npx supabase migration repair`.

## 2. First admin

Register through the app, then in the SQL editor:
```sql
update public.profiles set role = 'admin' where email = 'you@dropstudios.ie';
```
Further admins can be promoted from Admin → Customers.

## 3. Check the timetable

`db push` installs the confirmed weekly timetable (migration
`20261030000003_drop_timetable.sql`): 11 classes in the Ground Floor Studio,
30 spots each, with their instructors. Monday Heels ends on 14 December 2026.
Private sessions and room rentals are not part of the app. After any change in
Admin → Timetable, press **Publish next 5 weeks**.

### Instructors

Each teacher registers on the website like a member. Then in Admin → Instructors,
tap **Edit** on their instructor profile and choose their account under **App login**
(or "Someone else…" and type the email they registered with). The page warns about
instructor accounts that aren't linked yet. Which classes they teach is set per
class in Admin → Timetable. Instructors (and admins) can also book any class for
themselves for free; it takes a spot and shows as "Instructor · free" on the list. They become an
instructor and get **My classes**: the next two weeks of the classes they teach,
with how many are booked, each class list (photos, **New** for someone's first
class at Drop, 🎂 birthdays), attendance, and **Add a member** (booked with the
member's own membership). Teachers only see their own classes; members never
see booking numbers, only "Class almost full" (10 or fewer spots left) and
"Class fully booked". The first time a teacher opens My classes they must add
their date of birth. Admin → Instructors shows each teacher's birthday (or
"Not added yet"), and every admin gets a reminder a week before and on the day
(from 09:00, `drop-instructor-birthdays` cron job, every 15 minutes).

## 4. Square (real payments)

Online payments use **Square**, the same account as the studio's card reader, so
online and in-studio sales share one dashboard and payout. Test in Square's
**sandbox** first.

1. At developer.squareup.com sign in with the studio's Square account and create
   an application (e.g. "Drop Studios app").
2. Under **Credentials** copy the access token (Sandbox while testing, Production
   when live). Under **Locations** copy the location ID of the studio.
3. Under **Webhooks → Subscriptions** add an endpoint
   `https://<project-ref>.supabase.co/functions/v1/square-webhook` for events
   `payment.created`, `payment.updated`, `refund.created`, `refund.updated`, and
   copy its **signature key**.
4. Save them as Supabase secrets (never in Vercel or the frontend):
   ```bash
   npx supabase secrets set SQUARE_ENVIRONMENT=sandbox SQUARE_ACCESS_TOKEN=... \
     SQUARE_LOCATION_ID=... SQUARE_WEBHOOK_SIGNATURE_KEY=... \
     SQUARE_WEBHOOK_URL=https://<project-ref>.supabase.co/functions/v1/square-webhook \
     SITE_URL=https://www.dropstudios.ie ALLOWED_ORIGINS=https://www.dropstudios.ie,https://drop-studios-pwa.vercel.app \
     SUPPORT_EMAIL=dropstudioie@gmail.com
   ```
   `SQUARE_WEBHOOK_URL` must match the URL registered in step 3 exactly, or every
   notification is rejected.
5. Deploy the functions:
   ```bash
   npx supabase functions deploy create-checkout
   npx supabase functions deploy square-webhook --no-verify-jwt
   ```
   Do **not** deploy `dev-checkout` to production (it also refuses to run when
   `SQUARE_ENVIRONMENT=production` or without `ALLOW_TEST_PAYMENTS=true`).
6. Buy the Intro Offer in the app and pay with a Square sandbox test card. The
   membership should appear in My Membership within seconds.
7. To go live, repeat steps 2–4 with the **Production** token, location ID and a
   production webhook subscription, and set `SQUARE_ENVIRONMENT=production`.

### Monthly memberships (before switching them on)

1. Apply migrations `20261111000001_recurring_ledger_kinds.sql` and
   `20261111000002_recurring_memberships.sql`. This turns Single Style,
   Multi-Style, Committed and All In into monthly plans of 3 payments
   (existing members keep what they bought).
2. In Square → Webhooks → your subscription, also tick `invoice.payment_made`,
   `invoice.scheduled_charge_failed`, `subscription.created` and
   `subscription.updated`.
3. Deploy `create-checkout`, `square-webhook` and the new `manage-subscription`,
   `admin-refund` and `subscription-jobs` (`--no-verify-jwt`; schedule it hourly
   with the same cron secret as send-notifications, see section 7).
4. Notifications must be working (section 7) so members get the payment
   reminders (5 days before each payment) and the end-of-membership message.
5. Test in the Sandbox: buy each monthly plan, then in Square's sandbox
   dashboard check the subscription and its invoices.

How it works: the app creates a Square payment link priced from the database;
Square's signed `payment.*` webhook activates the membership once the payment is
`COMPLETED`. Square sends webhooks for every payment on the account, including
card-reader sales; those are ignored. Tipping is turned off on app checkouts.

Refunds: issue them in the Square Dashboard. Each refund is written to the audit
log; a full refund also marks the payment `refunded`. Whether to remove any
remaining classes is a studio decision: Admin → Customers → *Grant / revoke
classes* with a reason.

### Workshop tickets

In Admin → Timetable, tick **Special event** on a recurring or one-off class and
enter a **Ticket price**. Customers then see *Buy ticket* instead of booking with
a membership. Starting checkout holds their spot for about 30 minutes; the
webhook confirms it, and a cron job releases unpaid holds after about 35 minutes. Paid tickets can’t be cancelled in the
app. Refunds are issued by the studio in Square. If a payment ever arrives after
its spot was lost, or the studio cancels the event, the Admin overview shows
“tickets need a refund” and the audit log lists them as `ticket_refund_required`.

## 5. Frontend hosting (Vercel, Netlify or Cloudflare Pages)

Build command `npm run build`, output `dist`. Environment variables:

| Variable | Value |
|---|---|
| `VITE_SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | the project’s anon/public key |
| `VITE_PAYMENTS_MODE` | `live` |
| `VITE_VAPID_PUBLIC_KEY` | optional, for push |

`vercel.json` in the repository sets this up on Vercel: every app link (such as
`/terms` or `/timetable`) falls back to `index.html`, `sw.js` is served with
`Cache-Control: no-cache` so updates roll out, and basic security headers are
added. On Netlify, add `/* /index.html 200` to a `_redirects` file instead. HTTPS is
required for the service worker and install prompts.

## 6. Local development

```bash
npm install
npx supabase start            # needs Docker
npx supabase db reset         # applies migrations (incl. the real timetable)
cp .env.example .env.local    # fill from `supabase status`; set VITE_PAYMENTS_MODE=test
cp supabase/functions/.env.example supabase/functions/.env   # ALLOW_TEST_PAYMENTS=true
npx supabase functions serve --env-file supabase/functions/.env
npm run dev
```

Tests:
```bash
npm run test:unit                                                     # domain + components
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres npm run test:db
```
The database suite creates a throwaway database, applies the real migrations
over a small Supabase shim (`auth.uid()`, roles) and runs as
`anon` / `authenticated` / `service_role`.

## 7. Notifications (expiry reminders, class cancellations)

Messages are queued in `notification_outbox`: expiry reminders when enabled in
Admin → Settings; a message to each booked customer when the studio cancels a
class; and, every 5 minutes (`drop-birthday-alerts` cron job), a note to the
teacher the day before and 10 minutes before a class that a birthday member is
booked into; and, a week before and on the day, a note to each admin about an
instructor's birthday. Teachers and admins get these by email and, if they tap *Enable
notifications* in My Membership, as phone notifications and delivered by the `send-notifications` edge function. Email and push
are independent; configure one or both.

1. **Email** via [Resend](https://resend.com): verify your sending domain, then
   `npx supabase secrets set RESEND_API_KEY=re_... EMAIL_FROM="Drop Studios <hello@dropstudios.ie>"`
2. **Web push** (optional): `npx web-push generate-vapid-keys`, then
   `npx supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:hello@dropstudios.ie`
   and set the same public key as `VITE_VAPID_PUBLIC_KEY` in the frontend. Customers
   enable it with *Enable notifications* in My Membership.
3. Protect and deploy the sender:
   ```bash
   npx supabase secrets set CRON_SECRET=$(openssl rand -hex 24)
   npx supabase functions deploy send-notifications --no-verify-jwt
   ```
4. Schedule it every 5 minutes (SQL editor; enable the `pg_net` extension first).
   Store the secret in Vault rather than in the job text:
   ```sql
   select vault.create_secret('<the CRON_SECRET value>', 'cron_secret');
   select cron.schedule('drop-send-notifications', '*/5 * * * *', $$
     select net.http_post(
       url := 'https://<project-ref>.supabase.co/functions/v1/send-notifications',
       headers := jsonb_build_object(
         'Content-Type', 'application/json',
         'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
       )
     )
   $$);
   ```

Failed deliveries are retried up to 5 times; the last error is kept on the
outbox row. Messages for customers with neither an email nor a push
subscription are marked done.

## 8. Wellhub (classes bookable by Wellhub members)

Wellhub users book Drop classes in the Wellhub app. Each Wellhub booking takes a
real spot (members and Wellhub users can't overbook each other), shows on the
class list under **Wellhub**, and is checked in with the Wellhub app at the
studio. Workshops are never listed.

How it fits together:
- `wellhub-sync` (every 10 minutes) lists one Wellhub class per dance style and
  one slot per class in the booking window (21 days), with its times, teacher,
  capacity and how many are booked. Changes in Admin → Timetable reach Wellhub at
  the next run; a cancelled class has its slot deleted, which cancels its
  Wellhub bookings and frees their spots. It also retries anything below that
  didn't get through.
- `wellhub-webhook` receives Wellhub's signed events:
  - **booking requested**: takes a spot if there is one and answers Wellhub
    RESERVED or REJECTED (full, cancelled, already started, already booked).
    Wellhub rejects bookings it hasn't heard back about within 15 minutes; if our
    answer never got through, the spot is given back.
  - **booking cancelled / late cancelled**: frees the spot.
  - **check-in**: for a class running now (from 1 hour before it starts until
    it ends). With a Wellhub booking, they're marked as checked in. Without one
    (a walk-in), they take a free spot in that class if there is room and are
    marked as checked in (shown as "walk-in" on the class list). Either way the
    visit is validated with the Access Control API (the validated visit is what
    Wellhub pays for). With no class running, or a full class, the check-in is
    recorded (`wellhub_checkins.unmatched_reason`) but not validated.
- `wellhub-staff` (signed-in staff): from the class list, a teacher checks a
  Wellhub guest in by hand (Wellhub still only pays once the guest has checked
  in on the Wellhub app too) or undoes it; an admin cancels a Wellhub booking
  (Wellhub is told first). From Admin → Wellhub, an admin resends a booking
  answer or asks Wellhub again to confirm a visit.
- Everything is stored per environment (`sandbox` / `production`), so test data
  never mixes with live data.

Reports:
- **Admin → Wellhub** (all admins): for any dates, live or test, everything on
  bookings, visits, walk-ins, no-shows, cancellations, bookings turned down,
  people (new, returning, who became Drop members), by style, teacher, day and
  time, every class, booking and check-in, with spreadsheet downloads, plus
  anything that needs a look. Finance admins also see money: the per-visit rate
  from the Wellhub contract (dated, entered there), estimated earnings, payouts
  recorded per month against the estimate, and what converted members spent.
  Managers see counts and names only.
- **Overview** shows a Wellhub summary for the chosen dates, **Finance** a
  Wellhub month-by-month table, **Bookings** a "Wellhub bookings" filter.

Alerts (`wellhub_alerts`, every 15 minutes, live only): admins with finance access get an
email and app notification when a Wellhub booking couldn't be answered (one per booking), when
the timetable hasn't reached Wellhub for over an hour (at most once a day; each `wellhub-sync`
run is recorded in `wellhub_status`), and a daily summary of visits Wellhub hasn't confirmed
and check-ins that weren't counted. They need `send-notifications` deployed with the
`wellhub_alert` template.

Thamires: `assistant_knowledge()` includes a `wellhub` answer (how to book and check in) once
Drop's classes are listed on live Wellhub; until then she says Drop doesn't take Wellhub yet.

Data kept (Privacy Policy section 10; `wellhub_cleanup`, daily at 03:41):
Wellhub's raw messages 90 days (stored without location or phone number);
names and emails 12 months after the class; Wellhub IDs and the booking and
visit records 6 years.

Status on the live project (8 Dec 2026): migrations applied (step 1), the three Wellhub
functions and the `wellhub_alert` email template (`send-notifications`) deployed (step 3), and
`drop-wellhub-sync` scheduled every 10 minutes (step 5). Without the Wellhub secrets the sync
answers "not configured" and the webhook refuses every message. Still to do: the secrets
(step 2), the dry run (step 4), registering the webhook with Wellhub, and `WELLHUB_ON_SITE`.

Setup (sandbox first):
1. Apply migrations `20270112000001_wellhub.sql`, `20270112000002_wellhub_admin.sql`,
   `20270112000003_wellhub_alerts.sql` and `20270112000004_wellhub_assistant.sql`
   (all applied to the live database on 8 Dec 2026), then
   `20270112000006_wellhub_one_class_a_day.sql`: Wellhub pays for one visit per member per day,
   so a second booking for the same (Dublin) day is turned down (`USAGE_RESTRICTION`) and a
   walk-in after a class that day gets no spot.
2. Save the secrets (the API token and webhook secret come from Wellhub; never
   commit them or put them in Vercel):
   ```bash
   npx supabase secrets set WELLHUB_ENV=sandbox WELLHUB_GYM_ID=891 \
     WELLHUB_API_TOKEN=... WELLHUB_WEBHOOK_SECRET=...
   ```
   `WELLHUB_PRODUCT_ID` is only needed if the gym has more than one product
   (`GET /setup/v1/gyms/<gym>/products`); with one, it is picked automatically.
   `WELLHUB_GYM_CANCEL_STATUS` sets the status sent when the studio cancels a
   Wellhub booking (default `CANCELLED_BY_GYM`, the v2 value; v1 used `5`).
   Every rejected booking is sent with a `reason_category` (`CLASS_IS_FULL`, `CLASS_HAS_BEEN_CANCELED`,
   `CHECK_IN_AND_CANCELATION_WINDOWS_CLOSED`, `USER_IS_ALREADY_BOOKED`, `CLASS_NOT_FOUND`, else `GENERAL_ERROR`).
   The webhook replies within Wellhub's 1-second limit and makes its Wellhub calls after the reply;
   wellhub-sync retries any that fail. Wellhub's reference for all of this is their
   "wellhub-ots-integration" skill (v0.3.3, docs snapshot 2026-11).
3. Deploy:
   ```bash
   npx supabase functions deploy wellhub-sync --no-verify-jwt
   npx supabase functions deploy wellhub-webhook --no-verify-jwt
   npx supabase functions deploy wellhub-staff
   ```
4. Check the plan without changing anything on Wellhub, then run it for real:
   ```bash
   curl -X POST https://<project-ref>.supabase.co/functions/v1/wellhub-sync \
     -H "x-cron-secret: <CRON_SECRET>" -d '{"dry_run": true}'
   ```
5. Schedule it every 10 minutes, like send-notifications (section 7):
   ```sql
   select cron.schedule('drop-wellhub-sync', '*/10 * * * *', $$
     select net.http_post(
       url := 'https://<project-ref>.supabase.co/functions/v1/wellhub-sync',
       headers := jsonb_build_object('Content-Type', 'application/json',
         'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret'))
     )
   $$);
   ```
6. Give Wellhub the webhook URL
   `https://<project-ref>.supabase.co/functions/v1/wellhub-webhook` for booking
   requested, booking cancelled, booking late cancelled and check-in.
7. Test with Wellhub's simulation endpoints (`/helper/v1/gyms/<gym>/simulate/...`):
   book, cancel, late-cancel and check in with their test users
   (1000000000001–1000000000010). Each should appear on the class list.
8. Going live: see "Go-live checklist" below.
9. Finance: in Admin → Wellhub, add the per-visit rate from the Wellhub
   contract, and record each monthly payout when Wellhub's statement arrives.

### Wellhub go-live checklist

Status on 14 Dec 2026: sandbox fully tested (sync, bookings, cancellations,
refusals, check-in validation, signed webhooks); waiting on Wellhub for
production access. Do these in order on go-live day.

Before:
- [ ] From Wellhub: production API token, production gym id, the product(s)
      the classes go under, the production webhook secret (one-time links,
      opened by the owner only), and confirmation that they registered the
      webhook URL for booking-requested, booking-canceled,
      booking-late-canceled, checkin-booking-occurred and checkin.
- [ ] Per-visit rate entered in Admin → Wellhub (finance).
- [ ] Teachers briefed (the "How Wellhub guests check in" note on the class
      list), and the owner can log in to the Wellhub Partners Portal.

Switch over (owner enters every secret value; nobody pastes them in chat):
1. Pause the sync so nothing is sent half-way:
   `select cron.alter_job((select jobid from cron.job where jobname = 'drop-wellhub-sync'), active := false);`
2. Supabase → Edge Functions → Secrets: replace `WELLHUB_API_TOKEN` and
   `WELLHUB_WEBHOOK_SECRET` with the production values; set
   `WELLHUB_ENV=production`, `WELLHUB_GYM_ID` and `WELLHUB_PRODUCT_ID` to the
   production ones. Update the vault copy too (it signs test messages):
   `select vault.update_secret((select id from vault.secrets where name = 'wellhub_webhook_secret'), '<secret>');`
3. Dry run (step 4 above) and check the list of classes and sessions it would
   create. Only then run it for real and turn the sync back on
   (`active := true`).
4. Check in the Wellhub Partners Portal (or ask Wellhub) that the classes
   appear with the right times, teachers and spaces.
5. First real booking: a staff member with Wellhub books a class, checks in on
   the app, and it shows green ("Visit confirmed by Wellhub") on the class
   list and as Confirmed in Admin → Wellhub.
6. Turn on the website links: `WELLHUB_ON_SITE = true` in
   `src/config/studio.ts`, merge, and check `/wellhub`, the menu and the
   Memberships page. Thamires starts talking about Wellhub by herself once
   live classes are listed.

After:
- Admin → Wellhub "Needs a look" and the daily alert email cover unanswered
  bookings, a stopped sync and unconfirmed visits.
- If our system is down when a guest checks in, the owner confirms the visit
  by hand on the check-in validation page of the Wellhub Partners Portal,
  within 20 minutes of the guest's app check-in.
- Sandbox rows (environment `sandbox`) stay separate and are cleaned up by the
  normal retention job; they never count in the live report.

## 9. "Get the app" link

The app installs from the browser (no app store). Share `https://<your domain>/app`:
it shows the install steps for iPhone and Android, an Install button where the
browser supports it, and a QR code to print for the studio.

## 10. Logo files

`design/logo/` holds the original stencil letters. `npm run icons` rebuilds the
logo (`public/brand/*.svg`: colour, white, one-colour wordmark and app icons),
the favicon, the in-app logo data and the PWA icons.

## 11. Still to do

- **Studio details.** Fill in `src/config/studio.ts` (address, email, phone, Instagram).
- **Legal pages.** `/terms` and `/privacy` are drafts written to match how the app works.
  Have a solicitor review them before launch, add your registered business name
  (`legalName` in `src/config/studio.ts`), keep `DATA_PROCESSORS` in line with the
  services you actually use, and update `POLICIES_UPDATED` whenever the text changes.
  Account deletion requests are handled by email for now.
- **Home-page wording.** The headline and intro text are placeholders; replace them with your own.
- **Live verification.** Run a Square sandbox payment (membership and ticket) and a
  reminder email end-to-end against your Supabase project before launch.

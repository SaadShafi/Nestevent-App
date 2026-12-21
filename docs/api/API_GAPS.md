# Nest Event — API Integration Status & Gaps

**Sources compared:** Nest FS v1.0 (Nov 2026) · FS Gap Analysis · Implementation Decisions · `Nest-API.postman_collection.json` (Nest Event API v1, regenerated 21 Dec 2026) · `FRONTEND_INTEGRATION_RESPONSE.md` (backend answers, 21 Dec 2026) · this app (`api-integartion` branch).

**Status after the backend response (21 Dec 2026):** every BE/PM item is answered. ✅ = done in the app, ⏳ = app work still open.

**Legend.** Severity: 🔴 blocks a release flow · 🟠 wrong or partial behaviour · 🟡 cosmetic, or needs clarification. Owner: **BE** = backend/API, **APP** = this app, **PM** = product decision.

---

## 1. How the integration works

| Item | Where |
|---|---|
| HTTP client: envelope parsing, bearer auth, single-flight refresh-token rotation, 426 force-update, timeouts, `Idempotency-Key`, `X-Client-*` and `X-Device-Id` headers | `src/api/client.ts` |
| Token storage and device id | `src/api/session.ts` |
| Typed DTOs for every domain | `src/api/types.ts` |
| One service per Postman folder (~250 endpoints) | `src/api/services/*` |
| DTO → app-model mappers (cents ↔ dollars, the signed-in user's id aliased to `'me'`) | `src/api/mappers.ts` |
| Store hydration, session bootstrap, event unlock tokens | `src/api/sync.ts` |

**Switch.** Set `EXPO_PUBLIC_API_URL` (see `.env.example`). When it is unset, the app runs exactly as before on mock data, so the demo APK and the Maestro suite keep working.

### Screens wired to the real API

| Flow | Endpoints |
|---|---|
| Login → (verify email / phone if still required) → terms gate | `POST /auth/login`, `POST /auth/resend-verification`, `GET /content/terms`, `POST /auth/terms/accept` (retries on `TERMS_VERSION_MISMATCH`), `POST /auth/terms/decline` |
| Register → email OTP → phone OTP → terms gate → interests (each step skipped when its flag is false) | `POST /auth/register` (phone required), `POST /auth/verify-email`, `POST /auth/phone/send-otp` + `verify-otp` (`purpose: link`, Bearer) |
| Forgot password (phone) → OTP → new password | `POST /auth/forgot-password`, `POST /auth/password-reset/verify`, `POST /auth/reset-password` |
| Change password · logout · delete account | `POST /auth/change-password`, `DELETE /users/me/devices/:token` → `POST /auth/logout`, `GET /users/me/deletion` (blockers) → `POST /users/me/deletion { password }` |
| Push device registration (A8) | `POST /users/me/devices` after login / when push is enabled; removed on logout, delete and push-off |
| Onboarding: interests (taxonomy keys), profile, mode switch | `GET /taxonomy/interest`, `PUT /users/me/interests`, `PATCH /users/me`, `PATCH /users/me/mode` |
| Session restore on launch, then hydrate catalog, tickets, orders, my orgs and favorites | `/auth/me`, `/events`, `/organizations`, `/tickets/me`, `/orders/me`, `/organizations/me`, `/users/me/favorites` |
| Event details (full refresh) and password unlock | `GET /events/:id` (+ `X-Event-Access`), `POST /events/:id/unlock` |
| Checkout: server quote, promo code, place order, poll | `POST /orders/quote`, `POST /orders` (idempotent), `GET /orders/:id` |
| RSVP and cancel RSVP | `POST /orders/rsvp`, `POST /orders/:id/cancel` |
| Guest refund request | `POST /orders/:id/refund-request` |
| Organizer: scan ticket | `POST /events/:id/scan` |
| Organizer wallet: balances, payout account (Stripe Express), withdraw eligibility + withdraw, ledger | `GET /organizations/:id/wallet`, `/wallet/transactions`, `/withdrawals`, `POST /withdrawals`, `POST /stripe/onboarding-link` / `dashboard-link`, `GET /stripe/status?refresh=true` |
| Organizer: refund requests list, approve, decline | `GET /organizations/:id/refund-requests`, `POST /host/orders/:id/refund/approve`, `POST /host/orders/:id/refund/decline` |
| Favorite event and follow organization (optimistic, with rollback) | `POST`/`DELETE` `/events/:id/favorite`, `POST`/`DELETE` `/organizations/:id/follow` |

### Services ready but screens still on mock data

These are typed in `src/api/services/*`; each screen needs a call swap like the ones above:

- Event-creation wizard: create, update, publish, ticket types, groups, rules, custom fees, questions, validity, terms, invites.
- Organization create and edit, and verification.
- Team: members and invites.
- Marketing deposits (need the Stripe SDK, see B1).
- Promo codes, tracking links, SMS blasts, boosts.
- Door sales.
- Offline scanning.
- Complimentary tickets.
- Attendees and analytics.
- Social: posts, comments, follows, reports.
- Chat, notifications, reviews, waitlist, discovery and search, media uploads.

---

## 1a. Live deployment findings — `https://nest-event-api.deployment.cc` (checked 2026-12-19, re-checked 2026-12-21)

> **21 Dec:** the deployment still runs the old build — `GET /content/terms` is still `CONTENT_NOT_PUBLISHED` and the seeded logins still fail. The backend changes are not committed/deployed yet; it needs a deploy plus `npm run build && npm run seed`. `GET /taxonomy/interest` already returns the keys the app now sends.

| # | Finding | Impact | Owner |
|---|---|---|---|
| L1 | 🔴 **Database not seeded.** `guest@nest.local` / `host@nest.local` / `Str0ngPassw0rd!` return `INVALID_CREDENTIALS`. `/events`, `/organizations` and `/discovery/*` are all empty. | The app has nothing to show, and nobody can log in, until the seed is run or accounts are registered. | **BE:** run the seed on the deployment. |
| L2 | 🟠 **`GET /organizations` rejects all query params.** `page`, `limit`, `q`, `type` and `category` return `VALIDATION_ERROR "property … should not exist"`, although Postman documents them. | No org search or paging. The app now calls it with no params, and the catalog no longer fails when this call does. | **BE:** whitelist the documented params in the DTO. |
| L3 | 🟠 **`GET /discovery/tonight` rejects `lat`/`lng`.** Postman marks them required. | "Tonight near me" is unusable. | **BE** |
| L4 | 🟡 **`GET /discovery/categories` returns `string[]` keys** (`club_night`, `art_and_culture`…), not `{key,label}`. These keys also differ from `/taxonomy/event_category`. | The app must resolve labels itself. | **BE:** confirm which list is canonical. |
| L5 | 🟠 **Terms not published.** (Backend: fixed in the seed — needs the deploy.) `GET /content/terms` returns `CONTENT_NOT_PUBLISHED`. | The terms screen falls back to bundled text, and the accept gate needs a published version. | **BE/Admin:** publish Terms and Privacy in the CMS. |
| L6 | 🔴 **Payments disabled.** `GET /payments/config` returns `{enabled:false, publishableKey:null}`. | Paid checkout cannot work even after the Stripe SDK is added (B1). | **BE:** set the Stripe keys. |
| L7 | ✅ Contract matches the app: 4-digit user OTP, 60 s cooldown, password 12–128 characters with a symbol. `/health` lives at the server root, not under `/api/v1`. | — | — |

## 2. Blocking gaps 🔴

| # | Gap | Doc says | API / app reality | Action |
|---|---|---|---|---|
| B1 | ⏳ **Card payments cannot complete** (backend ready) | FS checkout: pay by card, Apple Pay or Google Pay | `POST /orders` returns a Stripe `clientSecret`, but `@stripe/stripe-react-native` is not installed. In API mode, a paid order is cancelled with the message "Card payments are not enabled". Free orders and RSVPs work. | **APP:** add `@stripe/stripe-react-native`, rebuild the dev client, present PaymentSheet with `clientSecret` and `publishableKey` (or `GET /payments/config`), then `ordersApi.waitUntilPaid`. |
| B2 | ⏳ **Google and Apple sign-in** — send the iOS/Android/web Google client ids and the Apple bundle id to the backend for `GOOGLE_CLIENT_IDS` / `APPLE_CLIENT_IDS` | AUTH-01 social login | The API needs a native `idToken` or `identityToken`. Neither `@react-native-google-signin` nor `expo-apple-authentication` is installed. In API mode the buttons show "not configured". | **APP:** install both SDKs, configure the OAuth client ids, then call `authApi.socialGoogle` / `socialApple`. |
| B3 | **Organizer flows not on the API yet** | All EVT and MKT modules | Services exist; screens still write to local stores (see the list above). In API mode an organizer can sign in, see their org's events, scan tickets and handle refunds, but cannot create or edit anything. | **APP:** next integration sprint. Start with the event wizard and ticket types, because they unblock everything else. |
| B4 | ✅ **Stripe Express replaces "Add Bank Details"** (PM decision) | FS wallet: bank-account form | No bank-account endpoints. | **Done:** in API mode Settings → "Payout Account" and the wallet card show Connect / Manage payouts (owner only), open the hosted Stripe URL in an auth session, then refresh `/stripe/status?refresh=true`. Locally onboarding returns 503 `PAYMENTS_UNAVAILABLE` (no Stripe keys) — shown as a toast. |
| B5 | ⏳ **Realtime missing** (polling is fine until then, per backend) | Chat, live notifications, live scan counts | The API uses Socket.IO at `/realtime`. `socket.io-client` is not installed. | **APP:** add `socket.io-client` and connect with the access token. Until then, poll `/conversations` and `/notifications/unread-count`. |

## 3. Fees, pricing and money 🟠

| # | Gap | Details | Action |
|---|---|---|---|
| F1 | ✅ **Platform fee** | PM: **5% + $0.20 per paid ticket** + processing 2.9% + $0.30 per order, admin-configurable. | Never hard-coded: the app renders the quote's `feeLines`. |
| F2 | **Local fee math is outdated** | `cart.store.orderTotals` uses a 10% + $1.29 service fee and 1.02% tax. The Decisions doc says no tax, 5% + $0.50 per ticket plus 2.9% + $0.30 per order. | **APP:** used only in mock mode now. Delete it once mock mode is retired, or align it to the Decisions doc. |
| F3 | **Payment-method list** | The app offers PayPal, "Stripe" and Mastercard "Charge %10". The API is card only (Apple Pay and Google Pay go through the card PaymentSheet). | **APP:** remove PayPal and Stripe as separate rows, and the "%10" fee label. |
| F4 | **Delivery Address step** | Checkout still shows "Delivery Address". Tickets are digital (Gap Analysis #13 / EVT-14). | **APP:** remove the step and `/delivery-address`. |
| F5 | ✅ **Percentage custom fee unit** | `fixed` = integer cents; `percentage` = plain percent 0–100, max 2 decimals (not bps); otherwise 400 `INVALID_FEE`. | The form already limits to 2 decimals and ≤ 100; the mapper passes percentages through. |
| F6 | **Ticket price shown** | `TicketTypeDto` has `price` (face value) and `allInPrice` (what the buyer pays). The guest app now shows `allInPrice`. Organizer edit screens need `price`. | **APP:** use a separate organizer mapper when the wizard is wired. |
| F7 | **Boost pricing model** | The app has a free-form budget field. The API sells fixed packages (1/3/7/14 days, `/boosts/packages`), and every boost waits for admin review (ADM-10). | **APP:** replace the budget input with package chips and add a "Pending review" state. |
| F8 | **Door-sale card receipt** | `POST /events/:id/door-sales` with `tender: card` requires `receiptReference`, and `amountCollected` must equal the quote. | **APP:** add a "Terminal receipt #" field to Sell at Door for card sales. |
| F9 | ✅ **Withdrawal rules** | The wallet returns `withdrawal { canWithdraw, maxAmount, minimum, reasons[] }`. | **Done:** Withdraw is dimmed and shows the reason messages when `canWithdraw` is false; the sheet caps at `maxAmount`, enforces `minimum`, and has no bank picker in API mode. |

## 4. Auth and account 🟠

| # | Gap | Details | Action |
|---|---|---|---|
| A1 | ✅ **Password policy** | FS/API: 12–128 characters with upper, lower, digit and symbol. The app checked 8+ characters with no symbol. | ✅ **Fixed:** `isStrongPassword` + `PASSWORD_RULE_MESSAGE` in Register, Set New Password and Change Password. |
| A2 | ✅ **OTP resend cooldown** | API 60 s; app 24 s. | ✅ **Fixed:** 60 s; the server's `cooldownSeconds` is used when returned. |
| A3 | ✅ **Register phone** (PM: required + SMS-verified) | `phone` is required (E.164). Auth responses carry `emailVerificationRequired` / `phoneVerificationRequired`. | **Done:** after the email OTP the OTP screen runs `send-otp`/`verify-otp` with `purpose: link` (with the Bearer token — previously sent without auth by mistake). `PHONE_TAKEN` shows a clear message. "Skip for now" appears only when SMS can't be sent (5xx / `SMS_PROVIDER_UNAVAILABLE` / `PHONE_TAKEN`). `devCode` is toasted in dev builds. |
| A4 | ✅ **Terms at registration** | Gate after OTP (or `acceptedTermsVersion` on register). | **Done:** the gate is a step of the onboarding flow (`nextAuthRoute()` in `src/api/sync.ts`). |
| A5 | ✅ **Forgot password** | Phone or email both work; codes go only to a verified phone. Phones are now verified at sign-up, so phone-only works. | No change needed. Optional "Use email instead" link. |
| A6 | ✅ **Account deletion** | `{ password }` required when the account has one (401 `INVALID_CREDENTIALS`); social-only sends `{}`. | **Done:** blockers are checked with `GET /users/me/deletion` before the password dialog; the dialog skips the password for `hasPassword: false`; push token removed and local tokens cleared after success. |
| A7 | **Token storage** | Tokens are in AsyncStorage. | **APP:** move them to `expo-secure-store` (needs a native rebuild). |
| A8 | ⏳ **Push registration** | Backend FCM is live. | **Done in code** (`src/api/push.ts`): register after login/boot and when push is enabled; `DELETE /users/me/devices/:token` before logout. **Still open:** no `google-services.json` in the repo, and on iOS `getDevicePushTokenAsync` returns an APNs token, not FCM — add Firebase (`@react-native-firebase/messaging` or APNs key uploaded to Firebase + FCM token) in the next native rebuild. |
| A9 | **Avatar** | `PATCH /users/me` rejects `avatar`. Avatars go through `/media/presign` → PUT → `/media/avatar/confirm` (video ≤ 15 s needs a poster). | **APP:** profile setup and edit must call `mediaApi.uploadAvatar` (already written). |

## 5. Events and tickets 🟠

| # | Gap | Details | Action |
|---|---|---|---|
| E1 | ✅ **Org verification** (PM) | Badge only; never blocks publishing or selling. EVT-01 is superseded. | Nothing to block in the app. |
| E2 | ✅ **Event review policy** (PM: default off) | Admin can turn review on. | **Done:** `pending_review` → `inReview: true`; listed with drafts but the organizer event screen shows "In review" instead of Publish. |
| E3 | ✅ **Event password length** | The 12-char FS rule is for **account** passwords; event passwords are **4–64**. The API never returns it. | **Done:** wizard enforces 4–64. Edit = "Set new" only. |
| E4 | ✅ **Visibility enum** | One enum everywhere: `public`, `private`, `invite_only`, `password`. | Mapped `invite` ↔ `invite_only`. |
| E5 | ⏳ **Ticket rule modes** | Only `sells_out` and `cant_buy_until` (+ `unlockAt`). Locked types are still listed as "Locked" — no `hidden_until`. "Sales end" maps to `cant_buy_until`; a type's own window uses `salesStart`/`salesEnd`. | The rule form already offers only these two. Apply the mapping when the wizard is wired (B3). |
| E6 | **Validity units** | App: `durationHours`. API: `durationMinutes`, with types `date_time` / `date_only` / `duration`. | **APP:** convert in the organizer mapper. |
| E7 | ✅ **Guest list object** | Always `{ enabled, capacity, eligibility, contactCapture, marketingConsent }`. Waitlist is separate (`/events/:id/waitlist`). | Typed and mapped. |
| E8 | ✅ **Interests as keys** (breaking) | Stored and returned as keys; labels accepted on input; unknown → 400 `INVALID_INTEREST`. | **Done:** Choose Interests loads `GET /taxonomy/interest`, shows labels, saves keys, converts old label values; custom tags are offline-only. ⏳ Event `category` keys when the wizard is wired. |
| E9 | ⏳ **Ticket type deletion** (confirmed) | EVT-11: deleting a type that was ever issued returns 409 `TICKET_TYPE_IN_USE`. | **APP:** on 409, offer Hide or Disable instead. |
| E10 | ⏳ **Checkout file answers** (flow confirmed) | EVT-05 file questions need `/media/presign (purpose checkout_upload)` → `/media/checkout-uploads/confirm` → `fileKey` in the order. The app stores only a file name and skips file answers in API mode. | **APP:** wire `mediaApi.uploadCheckoutFile` in the Additional Info screen. |
| E11 | ✅ **Cancel RSVP** | `POST /orders/:id/cancel` works on a confirmed RSVP. 409 `RSVP_CANCEL_CLOSED` after start, `TICKET_ALREADY_USED` after check-in. | **Done:** specific messages for both 409s; voided tickets are dropped on refresh; server RSVPs now populate the local RSVP state (Cancel RSVP shows after a fresh login). |
| E12 | ✅ **Order statuses** | All 8. | **Done:** `Order.status` gained `pending` and `cancelled`, plus `statusLabel` ("Awaiting payment", "Expired", "Partially refunded", "Refund declined"…) shown on the organizer orders list. |
| E13 | ⏳ **Offline scanning crypto** (format confirmed: AES key = HKDF-SHA256(deviceKey, salt=eventId, info=`nest-roster-v1`, 32 bytes)) | EVT-09 roster is AES-256-GCM with an HKDF-derived key. There is no crypto library in the app. | **APP:** add `react-native-quick-crypto` (native), then implement roster decrypt + `/scan/sync`. |

## 6. Social, chat and content 🟡

| # | Gap | Details | Action |
|---|---|---|---|
| S1 | ⏳ **Chat attachments** (breaking) | Up to 10 `attachments[]` per message (400 `TOO_MANY_ATTACHMENTS`); `attachment` deprecated. | Types and `messagingApi.send` updated. Chat screens are still on mock data (B3/B5). |
| S2 | ✅ **Chat media presign purpose** | `chat_attachment` → PUT → `POST /media/confirm` → `publicUrl` into `attachments[].url`. | Purpose already in `MediaPurpose`. |
| S3 | ⏳ **Report reasons** (confirmed) | GST-04: "other" needs a comment of ≤100 characters. Reasons come from `/taxonomy/report_reason`. | **APP:** load the reasons from taxonomy. |
| S4 | ⏳ **Reviews eligibility** (confirmed) | GST-01: a review is allowed only after a confirmed check-in and after the event ends. `/events/:id/reviews/me` returns `canReview` and `reason`. | **APP:** gate the "Rate event" button with it. |

## 7. Platform and tooling

| # | Gap | Details | Action |
|---|---|---|---|
| P1 | **Admin panel** | ADM-* endpoints exist in Postman. | Out of scope for the mobile app. |
| P2 | **Maestro suite** | Flows in `.maestro/` assume mock data. | Run them with `EXPO_PUBLIC_API_URL` unset. An API-mode suite needs the seeded users (`guest@`, `host@nest.local`). |
| P3 | **Native rebuild needed** | Stripe, Google and Apple sign-in, secure-store, quick-crypto and push all need a new dev client. On Xcode 26.1.1 this goes through the `patches/` workflow. | Batch these into one rebuild. |
| P4 | **Force update** | The 426 `CLIENT_UPDATE_REQUIRED` alert opens the store. The App Store id is not known yet (`itms-apps://`). | **APP:** set the real store URL before release. |
| P5 | **Contract endpoint** | `GET /meta/contract` exposes the OTP length and password policy. | Optional: read it at boot instead of hard-coding. |

---

## 8. Testing the integration locally

1. Start the backend (seeded) on port 3000.
2. Run `echo "EXPO_PUBLIC_API_URL=http://localhost:3000/api/v1" > .env.local`. For the Android emulator use `http://10.0.2.2:3000/api/v1`.
3. Run `npx expo start -c`.
4. Re-seed after pulling the backend: `npm run build && npm run seed` (publishes test Terms/Privacy/FAQ/Walkthrough).
5. Log in as one of the seeded users with password `Str0ngPassw0rd!`:
   - `guest@nest.local`: browse, RSVP, free tickets, refund request.
   - `host@nest.local`: own events, scan, refund approvals.

> Type-checked and bundles cleanly (`npx tsc`, `expo export --platform ios`, 21 Dec). The authenticated flows have not run end-to-end against a server with the new backend build; the deployment is still on the old build. A new account needs a real E.164 phone that no other account has verified.

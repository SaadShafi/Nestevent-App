# Nest Event: what is still needed from the backend (after Round 3)

**For:** backend team · **App branch:** `api-integartion` · **Updated:** 22 Dec 2026

Round 3 (`FRONTEND_INTEGRATION_RESPONSE.md`, 22 Dec) is fully integrated in the app. All of the previous list (B1–B11, sections 0–12, X1–X21) is either done or decided by PM, **except the server configuration in Part 1**.

Everything in Part 2 was found by running the app's own API layer against a seeded local copy of `main` (`npm run test:api`: 52 tests). Each item includes the request and the response we saw.

---

## Part 1. Live server configuration (still open on `nest-event-api.deployment.cc`)

Checked today with read-only requests.

| # | What | Seen on live today | Needed |
|---|---|---|---|
| B1 | Seed / demo data | `GET /events` → `total: 0`; feed, categories and top organizers are empty | Run the seed; send the demo logins |
| B2 | Stripe | `GET /payments/config` → `enabled: false`, `publishableKey: null` | Test-mode keys + both webhook secrets. Paid checkout, deposits and card boosts then work in the app with no app change, including saved cards (K1) |
| B4 | Google sign-in | `POST /auth/social/google` → 503 `GOOGLE_LOGIN_UNAVAILABLE` | `GOOGLE_CLIENT_IDS=387656118563-lmiijmr32k207jc9810ba7a696hqn9rf.apps.googleusercontent.com,387656118563-6tqute20iutvrvko8ntg1hd52br4d475.apps.googleusercontent.com,387656118563-mo82ql497pc0lpmug98l7nftjqcg6f1q.apps.googleusercontent.com` |
| B5 | Apple sign-in | `POST /auth/social/apple` → 503 `APPLE_LOGIN_UNAVAILABLE` | `APPLE_CLIENT_IDS=com.nestevent.app` |
| B7 | Dev codes | `send-otp` returns a 4-digit `devCode` (non-production mode) | Confirm the mode; production needs Twilio for SMS |
| B8/B9 | Email / uploads | not verifiable without an account action | Confirm SMTP and S3. Without S3, every upload (avatar, post, flyer, chat) returns 503 `STORAGE_UNAVAILABLE` |
| B12 | Content pages (admin panel) | `GET /content/terms`, `/privacy`, `/faq`, `/walkthrough` → 404 `CONTENT_NOT_PUBLISHED` | Publish all four in the admin panel. The app now loads them from the server; until they are published, Terms / Privacy / FAQ show "not available" and the walkthrough uses its bundled slides. Terms must be published for the acceptance gate to have a version. |
| B11 | Apple Pay (optional) | not set | `APPLE_PAY_MERCHANT_ID` if Apple Pay should appear |

Push (B6): the APNs key still has to be uploaded to Firebase project `nest-event-app`. This is the app/Firebase owner's task, not a backend change.

---

## Part 2. Bugs and gaps found while testing Round 3

### High

**G1. Old owner can still see a transferred ticket's new QR (security).**
1. Guest transfers a ticket: `POST /tickets/:id/transfer {email: host}`. The response is correct, and a new code is issued.
2. The guest (old owner) then calls `GET /tickets/:id` and gets `200` with `ownerId` = host and the **new** `qrPayload` (`NEST2|…|NEST-BQDBRETLPT|…`).

The person who gave the ticket away can still screenshot the new QR and get in. Expected: 404 / 403 for anyone who is not the current owner. Order owners could see a redacted ticket without `code` / `qrPayload`.

### Medium

**G2. Revoked sessions keep working until their access token expires.** After `POST /auth/logout-others` (`{ok: true, revoked: 16}`), the other device still gets `200` on `GET /auth/me`. The same applies to `DELETE /auth/sessions/:id`. "Sign out other devices" therefore takes up to 15 minutes. Check the session id (`sid` in the JWT) against revoked sessions in the auth guard.

**G3. Login rate limit is per IP: 10 a minute.** At a venue, many guests share one Wi-Fi IP (NAT), so the 11th login in a minute fails with `RATE_LIMITED`. Key the limit by IP + email, or raise the IP limit and keep a stricter per-account limit.

**G4. `conversionRate` goes above 100.** `GET /events/:id/analytics` returned `summary {views: 1, orders: 12, conversionRate: 1200}`. Door and complimentary orders count as orders but have no page views. Either count only online orders, or cap at 100. The docs say 0–100.

**G5. CSV export disagrees with the JSON analytics.** For the same range, `analytics/export.csv` showed `orders 8, revenue 0.00` while the JSON summary had `orders: 12, revenue: 17500`. The CSV also uses dollars while the JSON uses cents. With no data, the CSV is only a header row with no trailing newline.

**G6. The same organization reports two different verification statuses.** For "Night Bloom", `GET /discovery/search/organizations` returned `verified: true, verificationStatus: "approved"`, while the owner's `GET /organizations/me` returned `verified: true, verificationStatus: "unverified"`.

### Low

| # | Finding |
|---|---|
| G7 | `GET /events/:id/waitlist/me` returns the old entry with `status: "left"` after `DELETE /waitlist`; X17 says `null` when not on the list. The app treats `left` / `expired` / `converted` as not joined. |
| G8 | `POST /events/:id/waitlist {ticketTypeId}` accepts a ticket type that is **not** sold out (`status: waiting`, position 1). Expected 409. |
| G9 | `GET /discovery/search/users` includes the signed-in user, with no `relationship` or `mutualFollowers`. Exclude the caller. |
| G10 | `POST /posts {organizationId, visibility: "followers"}` silently returns `visibility: "public"`. It's fine that organization posts are public, but a 400 would be clearer than ignoring the field. |
| G11 | `TrackingLinkDto.channel` is required in Swagger, but creating without it succeeds and stores `other`. Mark it optional in the docs. |
| G12 | Sessions without a device name return the string `"Unknown device"`; `null` would be better, so the app can show its own label. |
| G14 | `POST /tracking/clicks {eventSlug: "unknown"}` returns `200 {eventId: null, ref: null, attributed: false}`. A 404 `EVENT_NOT_FOUND` would be clearer; the app treats `eventId: null` as "link not available". |
| G13 | `/organizations/:id/sales-summary` has `door {cash, card, total}` but no `door.tickets`; the dashboard needs the door ticket count. |

---

## How to reproduce

The app repo has an API test suite that runs the app's real API layer against any backend:

```bash
# backend (Nest-Event-Backend): npm run build && npm run seed && node dist/main.js   (PORT=3100 in .env)
# app (Nestevent-App):
API_TEST_URL=http://localhost:3100/api/v1 npm run test:api
```

It refuses to run against a non-local server unless `API_TEST_ALLOW_REMOTE=1` is set, because it creates data.

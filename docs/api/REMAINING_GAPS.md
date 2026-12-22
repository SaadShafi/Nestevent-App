# Nest Event — Remaining Gaps (updated 21 Dec 2026)

Backend items (server config, contract and missing endpoints) are all in **`BACKEND_GAPS.md`**. This file tracks the app side only.

**Priority:** 🔴 blocks a release flow · 🟠 wrong or missing behaviour · 🟡 polish.

---

## 1. Done in this round

| Area | What's in place |
|---|---|
| Native packages (one rebuild, builds and runs on the iOS 26.1 simulator) | Stripe PaymentSheet (cards, Apple Pay, Google Pay), Apple sign-in, Google sign-in, Firebase messaging (FCM token on iOS + Android), `expo-secure-store` (tokens in Keychain / Keystore, migrated from AsyncStorage), `socket.io-client`, pure-JS crypto (`@noble`) for offline scanning |
| Payments | Checkout, card boosts and marketing deposits use the PaymentSheet; cancelled or failed payments release the order / boost. Works as soon as the backend sets Stripe keys (B2). |
| Realtime | `src/api/realtime.ts`: connects after sign-in, re-auths on token refresh, pauses in background. Chat, typing, read receipts, presence and notification badges use it, with REST / polling fallback. |
| Push | FCM token registration on sign-in, removal on sign-out, tap routing by `data.type` (`PushRouter` in the root layout). |
| Offline door scanning | Device registration, roster download + AES-256-GCM / HKDF decryption (verified against Node crypto), offline validation, queued admissions, sync and conflict counts on the scanner. |
| Screens on the API | Organizer: event wizard, ticket types / groups / rules / validity, checkout setup, publish / unpublish / cancel / delete, complimentary tickets, My Events, organization + verification, team + invites, promo codes, tracking links, SMS, boosts, deposits, door sales, door manager, dashboard, analytics. Guest: feed, posts, comments, follows, reports, profiles, avatar upload, reviews, chat, notifications, tickets (QR, transfer, refund), waitlist, checkout (server quote, promo, file questions), home discovery, search, settings (notification prefs, sessions, blocked accounts). |
| Cleanup C1–C3 | PayPal / delivery address / local fee math are hidden in API mode (mock mode unchanged for the Maestro suite). |

Every API path is gated by `API_ENABLED`; mock mode behaves as before. `tsc` is clean and the iOS bundle exports.

## 2. App-side items still open

| # | Item | Notes |
|---|---|---|
| R1 | ✅ Saved posts screen | `/profile/saved` (Settings → Saved Posts). |
| R2 | 🟠 Email / phone change in Edit Profile | Needs a code-confirmation step (`/users/me/email` → `/confirm`, `/users/me/phone` → `/confirm`). Other fields save. |
| R3 | ✅ Cover photo picker in Edit Profile | Uploaded on save (purpose `cover`) → PATCH /users/me `cover`. |
| R4 | ✅ Delete comment; report a comment or an event | "…" / long-press on comments; "Report this event" at the bottom of event details. |
| R5 | ✅ Organization reviews screen | `/organization/[id]/reviews`, opened from the rating on the organization page. |
| R6 | ✅ Hidden ticket types with an access code in the Cart | "Have an access code?" in the Cart; code kept for the session and sent on event fetch / quote / order / RSVP. |
| R7 | 🟡 Wizard: edits to a live event | Event fields are now held until "Save changes"; ticket setup (types, groups, rules, fees, questions) still syncs per edit (needs immediate server validation). |
| R8 | ✅ Wizard boost "Schedule" | Date + time picker; validated against the event start. |
| R9 | 🟡 Team invite from a notification | Needs the invite token in the push `data` (backend O4 / C6). |
| R10 | ✅ Wallet "Pending" tab | Lists marketing deposits like Transactions History. |
| R11 | 🟡 Features waiting on backend fields | Post as organization, RSVP spots left, per-ticket waitlist / approval / absorb fees / popular / sold-out flags, anonymous reviews, "Joined events" on profiles, printed door tickets, boost reach stats — see BACKEND_GAPS Part 2. |

## 3. Testing not done yet

| # | Item |
|---|---|
| T1 | 🔴 No end-to-end run against the server: blocked by the seed (B1) and the OTP code mismatch (B3). Nothing above has been exercised against live data yet. |
| T2 | 🟠 Android build with the new native packages has not been run (`npx expo run:android`). |
| T3 | 🟠 Maestro suite (13 flows, mock mode) not run — Maestro CLI isn't installed. |

## 4. Build notes (Xcode 26.1.1)

- Firebase SDK 13 needs Xcode 26.2, so React Native Firebase is pinned to **26.4.2** (Firebase 12.19). Don't upgrade it without updating Xcode.
- iOS uses `useFrameworks: "dynamic"` + `buildReactNativeFromSource: true` (needed by Firebase). The first build takes much longer and needs ~15 GB free disk.
- `patches/expo-modules-core+57.0.18.patch` now also boxes the weak emitter (`WeakEmitterBox`) and marks `SharedObjectRegistry.appContext` `nonisolated(unsafe)`; both are required for Swift 6.2.1.

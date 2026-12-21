# Nest Event: everything still needed from the backend

**For:** backend team · **Server:** `https://nest-event-api.deployment.cc` · **Updated:** 21 Dec 2026

The mobile app is now wired to the API on every screen. Card payments (Stripe PaymentSheet), Apple / Google sign-in, Firebase push, Socket.IO realtime and offline door scanning are all built on the app side. They start working as soon as the matching server configuration below is in place, with no app change.

This file has three parts:

1. **Server configuration and data** (checked live, read-only requests).
2. **API contract and feature gaps**: compared the live OpenAPI (`/api/docs-json`, 272 app operations), the Postman collection and the app's ~116 screens. Postman and the OpenAPI list the same requests (0 path / field differences across 176 request bodies); the gaps are missing response schemas, untyped objects, and screen features with no endpoint.
3. **More gaps found while wiring the screens.**

Spec paths omit `/api/v1`. "Untyped" means the 2xx response has no schema or the field is typed `{}`.

---

# Part 1. Server configuration and data

| # | Item | What the live server returns | What we need |
|---|---|---|---|
| B1 | 🔴 **Seed not run** | `/content/terms`, `/privacy`, `/faq`, `/walkthrough` → 404 `CONTENT_NOT_PUBLISHED`. `/events`, `/discovery/featured`, `/organizations/top` → 0 results. `guest@nest.local` → `INVALID_CREDENTIALS`. | Run `npm run build && npm run seed` on the deployment and confirm the demo logins. |
| B2 | 🔴 **Stripe not configured** | `/payments/config` → `enabled: false`, `publishableKey: null`. | Set `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY` and both webhook secrets (test mode is fine). Checkout, payout onboarding, deposits and card boosts wait on this. |
| B3 | 🔴 **OTP: the server's own dev code fails its validation** | Checked live on 21 Dec with a fresh account: `POST /auth/phone/send-otp {purpose:"link"}` returns `"devCode":"12345"` and `"codeLength":4`; sending that code to `POST /auth/phone/verify-otp` → 400 `VALIDATION_ERROR` "code must be 4 digits". `POST /auth/verify-email` also rejects `12345` the same way, and `1234` → `OTP_INVALID`. So no new account can verify email or phone. | Make the static dev code 4 digits (e.g. `1234`) for both email and phone, or change the validation and `codeLength` / `otpLength` to 5. Return `devCode` from `/auth/register` and `/auth/resend-verification` too, so the email step can be tested. |
| B4 | 🔴 **Google sign-in not configured** | `/auth/social/google` → 503 `GOOGLE_LOGIN_UNAVAILABLE`. | Set `GOOGLE_CLIENT_IDS=387656118563-lmiijmr32k207jc9810ba7a696hqn9rf.apps.googleusercontent.com,387656118563-6tqute20iutvrvko8ntg1hd52br4d475.apps.googleusercontent.com,387656118563-mo82ql497pc0lpmug98l7nftjqcg6f1q.apps.googleusercontent.com` (web, iOS, Android). The app sends the ID token issued for these clients. |
| B5 | 🔴 **Apple sign-in not configured** | `/auth/social/apple` → 503 `APPLE_LOGIN_UNAVAILABLE`. | Set `APPLE_CLIENT_IDS=com.nestevent.app`. |
| B6 | 🟠 **APNs key for iOS push** | The app uses Firebase project `nest-event-app` and sends FCM tokens to `POST /users/me/devices`. | Upload the APNs auth key in Firebase (Project settings → Cloud Messaging), or iOS devices won't receive pushes. |
| B7 | 🟠 **SMS in testing** | `send-otp` works but returns no `devCode`. | Return `devCode` on this deployment, or a static code (see B3), so QA can create accounts. |
| B8 | 🟡 **Email delivery** (unverified) | Needs a real inbox to check. | Confirm outbound email (verification, reset, team invites) is configured. |
| B9 | 🟡 **Media storage** (unverified) | Needs a signed-in account to check. | Confirm S3 is configured, or uploads return 503 `STORAGE_UNAVAILABLE`. |
| B10 | 🟡 **Before release** | `minClientVersions` are `0.0.0`; Terms / Privacy / FAQ are "TEST FIXTURE". | Set real minimum versions and publish the real content. |
| B11 | 🟡 **Apple Pay** | — | Optional: an Apple Pay merchant id (`merchant.com.nestevent.app`) registered with Stripe; the app shows cards and Google Pay without it. |

Working on the live server: health, Socket.IO handshake, all taxonomy lists, boost packages, contract labels, `/organizations?q=`, `/discovery/tonight` with `lat`+`lng`.

---

# Part 2. API contract and feature gaps

## 0. Contract-wide problems (spec ↔ docs)

| # | Gap | Screen / where in app | Endpoint & field | What backend should add/clarify |
|---|---|---|---|---|
| C1 | **26 app endpoints have no response schema** (25 listed here, plus `analytics/export.csv`; the `/e` and `/r` redirects are left out). | Dashboard, analytics, attendees, scan counter, payments config, search, top organizers, unread badges, notification prefs, AI flyer, theme, transfer, Stripe balance/payouts | `GET /organizations/{orgId}/dashboard`, `/organizations/{orgId}/analytics`, `/events/{id}/analytics`, `/events/{id}/attendees`, `/events/{id}/scan/stats`, `/payments/config`, `/discovery/search`, `/discovery/top-organizers`, `/events/categories`, `/conversations/unread-count`, `/notifications/unread-count`, `GET`/`PATCH /notifications/preferences`, `/users/{id}/relationship`, `/organizations/{orgId}/stripe/balance`, `/stripe/payouts`, `POST /stripe/dashboard-link`, `/events/{id}/ai/flyer`, `/ai/content`, `/theme/extract`, `PATCH /theme`, `/tickets/{id}/transfer`, `/posts/{id}/share`, `POST /events/{id}/invites`, `/events/invites/accept/{token}` | Add response DTOs. The app now hard-codes shapes copied from the older `API-MOBILE.md` §8, §14 and §21 (`src/api/ext/organizerBusiness.ts:37` says "the OpenAPI has no schema for them"). |
| C2 | **Many nested objects are typed `{}`, so the app guesses field names.** | `src/api/mappers.ts:183` reads `e.stats.pageViews`, but `API-MOBILE.md` says `stats.views`. `mappers.ts:179` reads `stats.attendeeAvatars`, which no document defines. `api/types.ts:232` reads `viewer.favorite`, but the doc says `viewer.favorited`. | `EventDto.stats/viewer/location/organization/theme`, `OrganizationDto.stats/rating/location/socials`, `PostDto.stats/viewer/music/event`, `OrderDto.buyer/refund/payment/contact/terms/dispute/event`, `TicketDto.event/validity`, `PromoCodeDto.stats`, `ReviewDto.author`, `ConversationDto.participant/lastMessage`, `WaitlistEntryDto.user`, `ScanResultDto.holder`, `MeDto.settings/relationship/deletion`, `RatingSummaryDto.distribution`, `CancellationStatusDto.counts`, `SalesSummaryDto.door` | Give each one a named schema. In particular, settle `EventDto.stats` (views vs pageViews, attendees, attendee avatar sample) and `EventDto.viewer` (favorited, hasTicket, rsvp order id). |
| C3 | **Some schema types are wrong.** | Scan result "holder's other tickets", door-sale receipt, link performance chart, wallet per-event rows | `ScanResultDto.holderTickets: string[]` (the doc says `Ticket[]`), `DoorSaleOrderDto.lines: string[]` and `.customFees: string[]`, `TrackingPerformanceDto.clicksByDay: string[]`, `WalletEventBalanceDto.eventId: {}`, `CursorMeta.nextCursor: {}`, `currentTermsVersion: {}`, `CreateOrderResultDto.clientSecret/publishableKey: {}`, `RatingSummaryDto.avg: {}` | Fix the item types (e.g. `{date, clicks}[]`, `QuoteLineDto[]`, `string \| null`, `number \| null`). |
| C4 | **Duplicate access headers marked required.** Generated clients will force them on every call. | Event details, checkout, RSVP, door roster | `GET /events/{id}`, `POST /orders/quote`, `POST /orders`, `POST /orders/rsvp` declare lower-case `x-event-password`, `x-event-access` and `x-ticket-access-code` as `required: true`, next to optional capitalised copies. `GET /events/{id}/scan/roster` declares `x-device-id` and `X-Device-Id` both as required. | Keep one optional copy of each header (roster: one required `X-Device-Id`). |
| C5 | **Push `data.type` values are not defined.** The guide's example `order_paid` is not in the notification enum (which has `ticket_confirmed`). | `src/api/push.ts`, `notificationTarget()` in `src/api/ext/guest.ts:106` | Postman guide §9 compared with `NotificationDto.type` | Publish the push `data.type` list and say whether it is the same as `NotificationDto.type`. |
| C6 | **Notification `data` keys per type are not defined.** The app guesses `conversationId`, `ticketId`, `orderId`, `userId`, `postId`, `inviteId`/`token` and `organizationId`. | `src/api/ext/guest.ts:106-160` (notification routing) | `NotificationDto.data: {}` ("eventId, orderId, postId, url, ...") | Add a table of type → guaranteed `data` keys. Confirm whether `team_invite` carries the invite token. |
| C7 | **Socket.IO payloads exist only in the older doc.** The Postman guide §10 lists event names only, and there is no schema. | Chat (typing, online, read receipts), unread badges, live door counter (`src/api/realtime.ts`) | `/realtime` namespace: `message:new`, `conversation:updated`, `message:read`, `typing`, `presence:update`, `notification:unread-count`, `scan:update`, plus client acks | Document the payloads and ack shapes in the current docs (`API-MOBILE.md` §22 shape). Confirm that `message:send` takes `attachments[]`; the old doc shows the single `attachment`. |
| C8 | **Pagination extras are promised but not in the schema.** | Notifications badge, mark-all-read | `GET /notifications` → `pagination.unreadCount` (in the summary and the doc) is missing from `CursorMeta`. `POST /notifications/read-all` → `{ok, marked}` is typed as plain `OkDto`. | Add a `NotificationCursorMeta` with `unreadCount`, and `marked`. |
| C9 | **RSVP idempotency flag is missing.** | RSVP button (`EventDetailsScreen.tsx:115`) | Guide §8.5 promises `alreadyRegistered: true`, but `CreateOrderResultDto` has no such field. | Add `alreadyRegistered?: boolean`. |
| C10 | **Status names disagree.** The guide says events go `draft → published → ended`, but the enum has `completed`. The guide says SMS `consentFilter` "was removed", but `SmsBlastDto.consentFilter` is still required (`enum ['consented']`). The guide's ticket windows say `salesStart`/`salesEnd`, but the DTO uses `salesStartAt`/`salesEndAt`. | My Events past tab, SMS audience screen, ticket form | Postman guide §11 and §13 compared with `EventDto.status`, `SmsBlastDto`, `TicketTypeInputDto` | Align the docs with the spec. |
| C11 | **The QR payload format is not specified.** The old doc says `NEST|<ticketId>|<eventId>|<code>`, the new guide says `NEST2|…`, and there is no grammar or signature scheme. | `ScanTicketScreen.tsx` (manual entry placeholder `NEST|tk_h1|…`), offline scanning | `TicketDto.qrPayload`, `ScanDto.code` | Document the `NEST2` format and whether `NEST|` is still accepted. |

## 1. Auth & onboarding

| # | Gap | Screen / where in app | Endpoint & field | What backend should add/clarify |
|---|---|---|---|---|
| A1 | **Contract values are untyped.** | `OtpScreen.tsx:17` (code length is hard-coded, with a comment about a spec mismatch), Register and Set New Password rules | `GET /meta/contract` → `otpLength`, `codePolicy`, `passwordPolicy`, `lockoutPolicy`, `minClientVersions`, `enums` and `labels` are all `{}` | Type `ContractDto`. The app is told to read these values instead of hard-coding them. |
| A2 | **Contacts permission has no server feature.** | `PermissionsScreen.tsx:41` requests Contacts | — (no "find friends from contacts" endpoint) | Either add a hashed contact-match endpoint, or confirm the permission should be dropped. **PM** decision. |

## 2. Home, discovery & search

| # | Gap | Screen / where in app | Endpoint & field | What backend should add/clarify |
|---|---|---|---|---|
| H1 | **Search results are untyped.** | `SearchScreen.tsx` (Events / Organizations / Users tabs) | `GET /discovery/search?type=` has no schema (the old doc says the item type depends on `type`) | Type it, either as three endpoints or as a `oneOf` on `type`. |
| H2 | **"N mutual friends" has no field.** | `SearchScreen.tsx:49` (`meta: ${u.mutualFriends} Mutual Friends`) | `PublicUserDto` has no `mutualFriends` / `mutualFollowers` | Add a count, or a sample of mutual follows, to user search results. |
| H3 | **Distance range filter is only partly supported.** | `FilterScreen.tsx` (Distance min–max slider, `EventFilters.distanceMin/Max`) | `GET /events` has only `radiusKm` (a maximum) | Add `radiusMinKm`, or confirm min-distance is dropped. |
| H4 | **Category counts are untyped.** | Home / Search category chips | `GET /events/categories` has no schema ("categories with counts") | Type it as `{key, label, count}[]`. |
| H5 | **Top organizers duplicate is untyped.** | Home "Top Organizer" strip | `GET /discovery/top-organizers` has no schema, while `GET /organizations/top` is typed | Deprecate one of them, or type both. |

## 3. Events (guest view)

| # | Gap | Screen / where in app | Endpoint & field | What backend should add/clarify |
|---|---|---|---|---|
| E1 | **RSVP "spots left" cannot be computed.** | `EventDetailsScreen.tsx:132-133, 338` (`{spotsLeft}/{capacity} Spots left`, "Full") | `GuestListViewDto` has only `enabled` and `capacity`. There is no registered or remaining count, and `EventItem.rsvpCount` has no source. | Add `guestList.registered` / `guestList.remaining`, or a guest-list ticket type with `available`. |
| E2 | **Attendee strip and sheet are untyped.** | `EventDetailsScreen.tsx:225-227` (avatar stack, "N + Guests"), `components/AttendeesSheet.tsx` | `GET /events/{id}/attendees` has no schema. `EventDto.stats` has no attendee avatars. | Type the response as `{count, visible}` or `{id, name, avatar, tickets, checkedIn}[]`, and add an avatar sample (e.g. `stats.attendeeAvatars[3]`) to `EventDto` so cards don't need a second call. |
| E3 | **The viewer's own order and RSVP are not on the event.** | `EventDetailsScreen.tsx:310-347` (Request Refund / Ticket Order / Cancel RSVP need `myOrderId`) | `EventDto.viewer: {}` | Type `viewer {favorited, hasTicket, invited, rsvpOrderId?, orderIds?, waitlist?}`. |
| E4 | **Organization past events: guest access is unclear.** | `OrganizationScreen.tsx:35-37, 143` (Upcoming / Past Events) | `GET /organizations/{orgId}/events?tab=past` is described as "members see drafts/past with tabs". `GET /events?organizationId=` has no past option. | Allow `tab=past` for the public (published events only), or add `GET /events?organizationId=&scope=past`. |
| E5 | **No public share / deep-link URLs.** The app hard-codes `https://nest.app/e/{id}`, `/o/{id}`, `/u/{id}`, `/p/{id}`, `/t/{id}` and `/promo/{code}`. | `features/events/utils.ts:7`, `OrganizerEventScreen.tsx:64`, `OrganizationScreen.tsx:58`, `FeedItem.tsx:94`, `UserDetailsScreen.tsx:192`, `TicketScreen.tsx:112`, `PromoCodeDetailScreen.tsx:73` | Only tracking links return a `url`. `EventDto` has a `slug` but no origin. | Add `shareUrl` to Event, Organization, User and Post DTOs (or `publicOrigin` plus route patterns in `/meta/contract`), and the universal-link / app-link files on the web origin. |
| E6 | **Invite response body is undocumented.** | Invite-only events (`events.ts:87` sends `{accept}`) | `POST /events/{id}/invites/respond` has no requestBody schema. `POST /events/invites/accept/{token}` has no response. | Document `{accept: boolean}` (or the real field) and the response. |

## 4. Checkout

| # | Gap | Screen / where in app | Endpoint & field | What backend should add/clarify |
|---|---|---|---|---|
| K1 | **Saved cards are not possible.** | `CheckoutScreen.tsx` ("Select Card"), `wallet/screens/SelectCardScreen.tsx` (deposits) | `CreateOrderResultDto` / `CreateDepositResultDto` return only `clientSecret` + `publishableKey`. There is no Stripe `customerId` / `ephemeralKey`. | Return `customer` + `ephemeralKey` (PaymentSheet "saved cards"), or confirm no saved cards. |
| K2 | **"Requires approval" ticket types have no backend.** | `CartScreen.tsx:194` (note "Requires approval"), `TicketTypeFormScreen.tsx:99` (toggle), `Order.needsApproval` | `TicketTypeInputDto` / `TicketTypeDto` have no `requiresApproval`, and there is no host approve/deny-order flow | Add the field plus a pending-approval order state and host endpoints, or have PM drop the toggle. |
| K3 | **Waitlist is per ticket type in the UI but has no enable switch.** | `CartScreen.tsx:165-170` ("Join waitlist" shown when the type has `waitlist`), `TicketTypeFormScreen.tsx:89` (Waitlist toggle), `GuestListSetupScreen.tsx:62` ("Configure waitlist", "coming soon") | `POST /events/{id}/waitlist` accepts `ticketTypeId`, but nothing on Event or TicketType says the waitlist is open. Offer hours are an admin setting only. | Add `waitlistEnabled` (event and/or type) to the DTOs and say when join is allowed. Optionally allow a host-level offer window. |
| K4 | **`termsVersion` vs event terms.** The quote returns `termsVersion`; `EventDto.terms` has `version`. | `EventTermsScreen.tsx` | Fine as is. Confirm that `acceptedTermsVersion` on `POST /orders/rsvp` is required when the event has terms (not stated). | Clarify. |

## 5. Tickets, refunds & reviews (guest)

| # | Gap | Screen / where in app | Endpoint & field | What backend should add/clarify |
|---|---|---|---|---|
| T1 | **Ticket "Valid From / Valid Until" is untyped.** | `TicketScreen.tsx` (labels "Valid From", "Valid Until", "No expiry", "Expired") | `TicketDto.validity: {}` | Type it as `{type, validFrom, validUntil, state}`. |
| T2 | **Transfer response is untyped.** | Ticket transfer (`orders.ts:37` expects `TicketDto`; the old doc says `{ok, recipient}`) | `POST /tickets/{id}/transfer` | Add a response DTO. |
| T3 | **Refund reasons don't match Figma.** The app offers "Event date or time changed", "Event was cancelled" and "Purchased by mistake". | `features/tickets/refund.ts:5-11`, `RefundScreens.tsx:151` | `RefundRequestDto.reason` enum = `cannot_attend`, `scheduling_conflict`, `found_better_option`, `personal_emergency`, `other`; the free-text field is `note` | Agree one list (or serve it from `/taxonomy/refund_reason`). Note: `ordersApi.requestRefund` (`orders.ts:30`) sends the label plus `details`, which today fails validation. A newer `REFUND_REASON_CODES` in `ext/guest.ts:173` may already fix this. |
| T4 | **Refund request detail is untyped.** | `RefundScreens.tsx` (Reason / Status / Amount / Details), organizer `RefundRequestsScreen.tsx` ("No reason provided") | `OrderDto.refund: {}`; the app reads `reason`, `details` and `requestedAt` (`mappers.ts:218-220`) | Type `refund {reason, note, requestedAt, decidedAt, decision, escalated, amount}`. |
| T5 | **Anonymous reviews have no backend.** | `WriteReviewScreen.tsx` ("Post anonymously"), `RatingReviewsScreen.tsx` ("Anonymous User"), `Review.anonymous` | `UpsertReviewDto {rating, text}` has no `anonymous`. `ReviewDto.author: {}`. | Add `anonymous: boolean` and type `author` (null when anonymous). |

## 6. Social (posts, profile)

| # | Gap | Screen / where in app | Endpoint & field | What backend should add/clarify |
|---|---|---|---|---|
| S1 | **Posting as an organization is not supported.** The app sends `organizationId`, which `forbidNonWhitelisted` will reject with 400. | `CreatePostSheetScreen.tsx` ("Select Organization"), `social.store.ts:172`, `OrganizationDetailsScreen.tsx` ("Create Post") | `CreatePostDto` has no `organizationId`, and `PostDto.author` is always a user | Add `organizationId` (Owner / Event Manager) and an author `kind: user \| organization`. |
| S2 | **No organization posts feed.** | `OrganizationScreen.tsx:40, 133-137` ("Posts" grid) | No `GET /organizations/{id}/posts` | Add it, together with S1. |
| S3 | **Editing post media is not supported.** | `PostDetailsScreen.tsx` ("Photo removed" / "Video removed" in edit mode), `social.store.ts:50` patches `media` / `eventId` | `UpdatePostDto` = `caption`, `location`, `visibility`, `hashtags` only | Allow `media` (and `eventId`), or confirm captions-only editing so the app hides media editing. |
| S4 | **No "edited" marker.** | `Post.editedAt` (`types.ts:319`) | `PostDto` has no `editedAt` / `updatedAt` | Add `editedAt`. |
| S5 | **Another user's "Joined Events" tab has no endpoint.** | `UserDetailsScreen.tsx:27, 105-113` (reads a local `USER_ATTENDING` map) | No `GET /users/{id}/events` (attending, privacy-aware via `attendeeVisibility`) | Add it, respecting `settings.attendeeVisibility`. |
| S6 | **Relationship is untyped.** | Follow / Requested / Message buttons on `UserDetailsScreen` | `GET /users/{id}/relationship` has no schema. `PublicUserDto.relationship: {}`. | Type it as `{following, followedBy, requested, blocked, blockedBy}`. |

## 7. Chat & notifications

| # | Gap | Screen / where in app | Endpoint & field | What backend should add/clarify |
|---|---|---|---|---|
| M1 | **Messaging an organization is unclear.** The app opens a direct chat with `org.ownerId`. | `OrganizationScreen.tsx:51-53, 117` ("Message") | `POST /conversations {participantId}` is user-to-user only | Confirm that "Message" on an organization should open a DM with the owner (it exposes the owner, and team members never see it), or add organization inboxes. |
| M2 | **Conversation participant and online state are untyped.** | `MessagesScreen.tsx`, `ChatScreen.tsx` ("Online") | `ConversationDto.participant: {}` and `lastMessage: {}` (the app reads `participant.online`, `ext/guest.ts:67`) | Type `participant {id, name, avatar, verified, online, lastSeenAt}` and `lastMessage: MessageDto`. |
| M3 | **Unread counts are untyped.** | Tab badges | `GET /conversations/unread-count`, `GET /notifications/unread-count` (the old doc says `{unread}`) | Add schemas. |
| M4 | **Notification types used in the mock data have no enum value.** | `data/mock.ts:707-708` ("Price Drop", "New Event Added" from a followed organization) | `NotificationDto.type` has neither, and has no host "new order / ticket sold", `withdrawal_failed` or `deposit_refunded` | Confirm the final list; add `followed_org_new_event` and host sale alerts if they are in scope. |
| M5 | **Notification preferences are untyped.** | Settings → Push Notifications (`users.ts:12`, `social.ts:62`) | `GET`/`PATCH /notifications/preferences` have no schema. `PATCH` reuses `UpdateSettingsDto` (privacy fields too). | Type `{pushEnabled, notificationPrefs, types[]}` and limit the `PATCH` body to these fields. |

## 8. Organizer: dashboard, analytics, organization, team

| # | Gap | Screen / where in app | Endpoint & field | What backend should add/clarify |
|---|---|---|---|---|
| O1 | **Dashboard and analytics are untyped** (the biggest typed-contract hole). | `OrganizerHomeScreen.tsx`, `EventAnalyticsScreen.tsx` (Total Page Visits, Revenue, Tickets, conversion, "Sales Performance" series, "Top Ticket Types"); today it shows hard-coded numbers (`:51`, `SALES_SHAPE`) | `GET /organizations/{orgId}/dashboard`, `/analytics`, `/events/{id}/analytics` | Publish DTOs (`API-MOBILE.md` §21 has the shapes). State the money units (cents) and conversion units (% vs 0–1). |
| O2 | **Organization stats are untyped.** | `OrganizationDetailsScreen.tsx` (Earnings / Events / Tickets Sold), `mapOrganization` (followers, `rating.avg` / `count`) | `OrganizationDto.stats: {}`, `rating: {}` | Type `stats {followers, events, ticketsSold, revenue (members only), attendees}` and `rating {avg, count} \| null`. |
| O3 | **Custom organization types are rejected.** | `CreateOrganizationScreen.tsx:264-265` ("Add custom type", "e.g. Rooftop Bar") | `type` / `categories` must be `org_type` / `org_category` taxonomy keys (`INVALID_CATEGORY`) | Allow an "other" key plus free text (e.g. `typeOther`), or PM removes custom types. |
| O4 | **Team invitations have no in-app list and no decline.** | `TeamInvitationScreen.tsx:151-172` (Decline / Not now), `TeamInvite.status 'declined'`, notification routing passes `inviteId` (`ext/guest.ts:135`) | Only `POST /team-invites/preview` and `/accept` with an emailed `token`. There is no `GET /team-invites/mine`, no decline, and no accept-by-id for a signed-in user with a matching verified email. | Add `GET /users/me/team-invites`, `POST /team-invites/{id}/accept` and `/decline` (or put the token in the `team_invite` push `data`). |
| O5 | **Door Manager scope for the signed-in user is missing.** | `DoorManagerEventScreen.tsx:18` (checks allowed event ids locally), Door Manager mode in Settings | `GET /organizations/me` returns `myRole` only, not my `eventIds` or `canSellAtDoor` | Add `myMembership {role, eventIds, canSellAtDoor}` to `/organizations/me`, or a `GET /users/me/door-events` endpoint. |

## 9. Organizer: event wizard, tickets, rules, groups, validity, checkout setup

| # | Gap | Screen / where in app | Endpoint & field | What backend should add/clarify |
|---|---|---|---|---|
| W1 | **`cant_buy_until` semantics are contradictory.** The guide says it "unlocks at `unlockAt`", but `TicketRuleInputDto` has no `unlockAt` and requires `dependsOnTicketTypeId`. | `TicketRuleFormScreen.tsx` ("Can't Buy Until" + "Dependency On") | `POST`/`PATCH /events/{id}/ticket-rules` | Say what unlocks a `cant_buy_until` rule (the dependency's sales end, or a time). If a time, add `unlockAt` and make `dependsOnTicketTypeId` optional. |
| W2 | **Fee payer is per event, but the form has "Absorb fees" per ticket type.** | `TicketTypeFormScreen.tsx:77, 114-115, 260` (Display price / You earn per ticket) | `feePayer` is only on Event (`CreateEventDto.feePayer`) | Support a per-type `feePayer`, or PM moves the toggle to event level (then `GET /events/{id}/fee-preview` drives "You earn"). |
| W3 | **Ticket-type flags with no field:** "Mark as sold out", manual "Popular" badge, "Available online" = off (door-only type). | `TicketTypeFormScreen.tsx:73, 88, 96, 295-296` | `TicketTypeInputDto` has no `markedSoldOut`, `popular` or `availableOnline`. `TicketTypeDto.status` 'popular' and 'sold_out' are computed by the server. | Add `soldOutOverride`, `popularBadge` and `onlineSales: boolean` (or say `enabled: false` + `doorSales.ticketTypeIds` is the door-only recipe and the badge is automatic). |
| W4 | **Custom fee per order vs per ticket.** Figma and the app charge a fixed fee once per order. | `CustomFeeFormScreen.tsx` ("Fixed Amount"), `CustomFee.perTicket` comment in `types.ts:145` | `CustomFeeInputDto.amount`: "fixed: cents **per eligible paid ticket**". There is no per-order option. | Add `per: 'ticket' \| 'order'`, or confirm per-ticket only. |
| W5 | **Validity duration base is unclear.** | `ValidityRuleScreen.tsx` ("Valid for (hours after purchase)") | `TicketValidityRuleInputDto.durationMinutes`: "minutes after purchase". How it applies to complimentary, door and transferred tickets is undefined. | Clarify the base for transferred and complimentary tickets (issue time vs order time). |
| W6 | **AI flyer and theme responses are untyped.** | `AiFlyerScreen.tsx` (Flyer / Poster / Story sizes, Use Generated), `FlyerChoiceScreen.tsx` | `POST /events/{id}/ai/flyer`, `/ai/content`, `/theme/extract`, `PATCH /theme` have no schemas. `EventDto.theme: {}`. | Type them (`{url, key, size, applied}`, `{caption, tagline, hashtags[]}`, `{primary, secondary, accent, onPrimary, source}`). |
| W7 | **Hidden ticket groups: how do guests reach them?** | `TicketGroupFormScreen.tsx` (Visible / Hidden) | `TicketGroupDto.visibility` ('hidden') | Clarify: does a hidden group show with `X-Ticket-Access-Code`, a direct link, or never? |

## 10. Organizer: event ops, scanning (incl. offline), door sales

| # | Gap | Screen / where in app | Endpoint & field | What backend should add/clarify |
|---|---|---|---|---|
| D1 | **Offline roster plaintext is undocumented.** The app accepts `{tickets}`, `{entries}` or a bare array. | `src/api/offlineScan.ts:105-108` | `GET /events/{id}/scan/roster` → `EncryptedRosterDto` (only the envelope is typed). The summary mentions a "per-event QR verification key" with no format. | Publish the decrypted JSON schema: tickets (id, code, status, type, holder, validity window) and the QR verification key plus algorithm, so `not_yet_valid` / `expired` and signature checks work offline. |
| D2 | **Live check-in counter is untyped.** | `ScanTicketScreen.tsx`, `door:join` ack | `GET /events/{id}/scan/stats` has no schema (the old doc says `{total, scanned, remaining}`) | Add a DTO, and the same shape for the `scan:update` socket event. |
| D3 | **Scan result holder is untyped.** | `ScanTicketScreen.tsx` (holder name / avatar, other tickets) | `ScanResultDto.holder: {}`, `holderTickets: string[]` (see C3) | Type `holder {id, name, avatar}` and `holderTickets: TicketDto[]`. |
| D4 | **"Printed ticket" issuance is not supported.** | `DoorSalesScreen.tsx` (Ticket Issuance: QR / "Printed ticket"), `DoorSalesSettings.issuance` | `DoorSalesConfigDto {enabled, ticketTypeIds, tender}`. There is no issuance option and no printable payload. | Add `issuance: 'qr' \| 'printed'` (and a printable format), or PM drops the option. |
| D5 | **Door sales "online vs door" split is partly untyped.** | `DoorSalesDashboardScreen.tsx` (Door Sales / Online Sold / Total Sold) | `SalesSummaryDto.door: {}` ("split by tender") | Type `door {cash: SalesBucketDto, card: SalesBucketDto, total}`. |
| D6 | **Order buyer is untyped.** | `OrdersScreen.tsx`, `RefundRequestsScreen.tsx` (buyer name / avatar) | `OrderDto.buyer: {}` (the app reads `buyer.name` / `avatar`) | Type `buyer {id, name, email, avatar}`. |

## 11. Organizer: marketing (promo, tracking, SMS, boosts)

| # | Gap | Screen / where in app | Endpoint & field | What backend should add/clarify |
|---|---|---|---|---|
| P1 | **Promo stats are untyped.** | `PromoCodeDetailScreen.tsx` (Uses / Revenue / Discounts / Conversion) | `PromoCodeDto.stats: {}` | Type `{uses, orders, revenue, discounts, conversion}`. |
| P2 | **A promo's event cannot be changed.** | `PromoCodeDetailScreen.tsx` ("Select event", toast "Promo assigned to event") | `UpdatePromoCodeDto` has no `eventId` | Allow `eventId` while `uses = 0`, or PM removes reassignment. |
| P3 | **Tracking links cannot be renamed.** | `organizer.store.ts:109` `updateTrackingLink(name, source)` | There is no `PATCH /tracking-links/{id}` | Add `PATCH` (`label`, `campaign`). |
| P4 | **Tracking link channel is not stored.** The app has a `source` enum (instagram, tiktok, snapchat, facebook, x, youtube, email, sms, website, influencer, qr, other). | `CreateTrackingLinkScreen.tsx`, `TrackingLink.source` (`types.ts:429-441`) | `CreateTrackingLinkDto {eventId, campaign, label, destination, ref}` has no channel field | Add `channel` (enum or taxonomy), or confirm the app should store it in `campaign`. |
| P5 | **Missing tracking list fields:** "Last Activity" and sort "Most sales". | `LinkPerformanceScreen.tsx` ("Last Activity"), `TrackingLinksScreen.tsx` (sort Most clicks / revenue / sales, date range) | `TrackingLinkDto` has no `lastActivityAt`. `GET /organizations/{orgId}/tracking-links?sort=` has only `recent`, `clicks` and `revenue`, and no `from` / `to`. | Add `lastClickAt` / `lastOrderAt`, `sort=sales` (or `tickets`), and an optional date range. |
| P6 | **Boost reach metrics are missing.** | `BoostEventsScreen.tsx:36-54` ("reach stats": numbers are fabricated from the budget) | `BoostDto` has only money and schedule, with no impressions, clicks or orders | Add `performance {impressions, clicks, orders, revenue}` per boost (or an org summary), or PM removes the stats row. |
| P7 | **SMS campaign has no title.** | `SmsBlastScreen.tsx:32, 66` (search and sheet heading use `title`), `SmsBlast.title` | `CreateSmsBlastDto` / `SmsBlastDto` have no `title` / `name` | Add an optional `name`. |

## 12. Organizer: wallet

| # | Gap | Screen / where in app | Endpoint & field | What backend should add/clarify |
|---|---|---|---|---|
| L1 | **Ledger rows have no display data.** The app shows the raw type, no avatar, and marks everything "completed". | `TransactionsScreen.tsx`, `WalletScreen.tsx`, `useRemoteWallet.ts:37` | `WalletTransactionDto {type, amount, lines, eventId, orderId, refType, refId}` has no counterparty (buyer name / avatar), event title or status | Add `description`, `counterparty {name, avatar}`, `eventTitle` and `status` (pending / settled). |
| L2 | **Stripe balance and payouts are untyped.** | Transactions / payout history | `GET /organizations/{orgId}/stripe/balance`, `/stripe/payouts`, `POST /stripe/dashboard-link` | Add DTOs (or deprecate them if the wallet ledger replaces them). |
| L3 | **Payments config is untyped.** | Checkout / deposit Stripe init (`organizerBusiness.ts:697`, `lib/payments.ts`) | `GET /payments/config` has no schema (the app reads `enabled`, `publishableKey`) | Add `{enabled, publishableKey, currency, methods[], merchantCountry, applePayMerchantId?}`. |

---

# Part 3. More gaps found while wiring the screens

| # | Gap | Where in app | Endpoint & field | What backend should add/clarify |
|---|---|---|---|---|
| X1 | Card boosts return `clientSecret` but no `publishableKey`. | Create boost, wizard boost step | `POST /organizations/{orgId}/boosts` → `BoostDto` | Return `publishableKey` like orders do (the app falls back to `/payments/config`). Also say whether tax is added on top of the package price. |
| X2 | Promo code length differs. | Create promo code | `CreatePromoCodeDto.code`: 4–20 in the OpenAPI, 3–20 in the guide | Pick one. |
| X3 | Adding a team member returns an invite, not a member; no upload purpose for a member photo. | Add team member | `POST /organizations/{orgId}/members` | Document the invite response; add a `team_photo` purpose or drop the photo. |
| X4 | SMS preview `topUpHint` isn't in the OpenAPI; "all contacts" (non-consented) is not supported. | SMS message / audience | `POST /organizations/{orgId}/sms-blasts/preview` | Add `topUpHint` to the schema; confirm the app should hide "All contacts". |
| X5 | No list of past door sales. | Door sales dashboard | — | Add `GET /events/{id}/door-sales` (paged). |
| X6 | Analytics has no previous-period comparison. | Org / event analytics ("vs last period") | `GET /organizations/{orgId}/analytics`, `/events/{id}/analytics` | Add `previous` totals, or PM drops the comparison. |
| X7 | Verification documents: unclear upload flow. | Organization verification | `POST /media/presign {purpose:'verification_document'}` | Confirm the purpose is accepted and whether `/media/confirm` is needed for private files. |
| X8 | Organizers can't see a ticket type's access code. | Edit ticket type | `GET /events/{id}` returns `requiresAccessCode` only | Return `accessCode` to organization members. |
| X9 | Ticket group rule is unclear. | Ticket groups | `POST /events/{id}/ticket-groups`: summary says 2+ types, schema allows 1 | Say which is enforced. |
| X10 | Clearing a ticket sales window. | Ticket type form | `salesStartAt` / `salesEndAt` typed as string only | Accept `null` to clear (document it). |
| X11 | Organizer view of an event: which sub-resources are embedded. | Wizard edit / event ops | `GET /events/{id}` for members | Confirm it includes hidden ticket types, custom fees, questions, rules and validity, or the app must call each list endpoint. |
| X12 | Invites list has no name or avatar. | Invite guests | `GET /events/{id}/invites` → `EventInviteDto` | Add the invited user's `name` and `avatar` when they have an account. |
| X13 | Event `version` isn't returned after sub-resource writes. | Wizard (ticket types, fees, questions…) | Writes under `/events/{id}/…` | Return the new event `version` (or don't bump it for sub-resources) so the next `PATCH /events/{id}` doesn't hit `VERSION_CONFLICT`. |
| X14 | Socket `conversation:updated` has no unread count. | Chat inbox badges | `/realtime` | Include `unread` for the receiving user. |
| X15 | Browse mode can't show For You. | Home (signed out) | `GET /discovery/feed`, `/discovery/following` require a token | Allow `/discovery/feed` anonymously (popularity / location only), or confirm. |
| X16 | Sessions: `logout-all` also ends the current session; no device name. | Settings → Devices & Sessions | `POST /auth/logout-all`, `SessionDto` | Add "all other sessions" and a `deviceName`. |
| X17 | `GET /events/{id}/waitlist/me` when not on the list. | Event details waitlist | — | Document whether it returns `null` or 404. |
| X18 | Review "can't review" `reason` values aren't listed. | Write review gate | `GET /events/{id}/reviews/me` → `reason` | List the codes. |
| X19 | Private account posts: error code undocumented. | Other user's profile | `GET /users/{id}/posts` | Document the 403 code. |
| X20 | Verified event post media. | Verified event post | `POST /posts` with `eventId` | Confirm the server accepts an event cover URL that wasn't uploaded through presign. |
| X21 | Refund reasons in Figma have no code. | Request refund | `RefundRequestDto.reason` enum | Add codes for "event changed", "event cancelled", "purchased by mistake", or confirm the app maps them to `other` + note. |

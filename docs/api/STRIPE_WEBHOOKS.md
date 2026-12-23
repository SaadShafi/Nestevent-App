# Stripe webhooks: setup and verification

Stripe webhooks are what turn a payment into a paid order, a refund into "refunded", a deposit into "pending review", and so on. Until both endpoints below are set up on the live server, card checkout charges the buyer but the order stays `pending` and no tickets are issued.

**Live status (checked 2026-12-23):** `GET /payments/config` returns `enabled: true` (test keys). Both webhook routes answer `503 WEBHOOK_NOT_CONFIGURED`, so the secrets are missing.

## 1. Create the two endpoints in Stripe Dashboard

Go to Developers → Webhooks → Add endpoint. Use the **same mode (Test or Live)** as `STRIPE_SECRET_KEY`.

| # | URL | "Listen to" | Events | Secret goes in |
|---|-----|-------------|--------|----------------|
| 1 | `https://nest-event-api.deployment.cc/api/v1/payments/webhooks/stripe` | Events on **your account** | `payment_intent.succeeded`, `payment_intent.payment_failed`, `payment_intent.canceled`, `charge.succeeded`, `charge.refunded`, `charge.refund.updated`, `refund.updated`, `refund.failed`, `charge.dispute.created`, `charge.dispute.updated`, `charge.dispute.funds_withdrawn`, `charge.dispute.closed`, `payout.paid` | `STRIPE_WEBHOOK_SECRET` |
| 2 | `https://nest-event-api.deployment.cc/api/v1/payments/webhooks/stripe-connect` | Events on **Connected accounts** | `account.updated`, `account.application.deauthorized`, `capability.updated`, `payout.paid`, `payout.failed` | `STRIPE_CONNECT_WEBHOOK_SECRET` |

Each endpoint has its own signing secret (`whsec_…`). Don't swap them: each route verifies with its own secret only.

## 2. Server environment

```
STRIPE_SECRET_KEY=sk_test_… / sk_live_…
STRIPE_PUBLISHABLE_KEY=pk_test_… / pk_live_…
STRIPE_WEBHOOK_SECRET=whsec_…            # endpoint 1
STRIPE_CONNECT_WEBHOOK_SECRET=whsec_…    # endpoint 2
STRIPE_CONNECT_REFRESH_URL=https://<web-app>/organizer/wallet?stripe=refresh
STRIPE_CONNECT_RETURN_URL=https://<web-app>/organizer/wallet?stripe=return
STRIPE_MERCHANT_COUNTRY=US
STRIPE_MERCHANT_DISPLAY_NAME=Nest
# STRIPE_API_BASE must NOT be set in production (local stripe-mock / tests only)
```

Restart the API after changing them. A proxy in front of the API must pass the request body through unchanged, because the signature is computed over the raw bytes.

## 3. Check it works

1. Run `curl -X POST <api>/payments/webhooks/stripe -H 'stripe-signature: t=1,v1=0' -d '{}'`. It should now return **400 INVALID_SIGNATURE** instead of 503 WEBHOOK_NOT_CONFIGURED. Do the same for `/stripe-connect`.
2. In Dashboard → the endpoint → **Send test webhook** with `payment_intent.succeeded`. It should return 200 `{"received":true}`.
3. Buy a ticket with the test card `4242 4242 4242 4242`. The order should become `paid` within a few seconds and the ticket should appear in My Tickets (app and web).

## What each event does

| Event | Effect | Seen in |
|-------|--------|---------|
| `payment_intent.succeeded` | order paid + tickets issued; deposit → pending review; card boost → pending review | App/Web checkout success, My Tickets, wallet |
| `payment_intent.payment_failed` | the order or deposit stays payable; the decline reason is recorded | Checkout error |
| `payment_intent.canceled` | the order is cancelled and its tickets released; deposit → payment_failed; boost cancelled | App/Web checkout shows the failure |
| `charge.succeeded` | charge id and analytics | — |
| `charge.refunded`, `charge.refund.updated`, `refund.updated` | refund → succeeded; order → refunded or partially refunded; deposit refunds | Order details, organizer refunds |
| `refund.failed` | refund → failed; Finance is alerted | Admin refunds queue |
| `charge.dispute.*` | dispute record opened and the event's earnings put on hold; won releases the hold, lost recovers the money | Admin disputes, wallet holds |
| `payout.paid` (Connect) | `transferred` withdrawals → `paid` | Wallet, push "Withdrawal paid" |
| `payout.failed` (Connect) | the withdrawal keeps the bank failure reason; the organizer is told to fix their bank details in Stripe | Wallet (app card warning, web Pending row), push |
| `account.updated` / `capability.updated` (Connect) | the org's charges, payouts and details flags are synced | Wallet payout account |
| `account.application.deauthorized` (Connect) | the org is disconnected and must connect payouts again | Wallet shows "Connect payouts" |

Every delivery is recorded in `webhook_events`. Duplicates are acknowledged without running again. A handler error returns 500, so Stripe retries the delivery.

## Tests

- Backend unit tests: `npm test` (50 suites, 320 tests). Webhook specs: `payments/webhook.service.spec.ts`, `organizations/stripe-connect.webhooks.spec.ts`, `wallet/withdrawals.payout-webhooks.spec.ts`.
- Backend end-to-end against a fake Stripe API with locally signed events (20 cases): `test/stripe/stripe-webhooks.e2e.mjs`. How to run it is in the file header.
- App: `tests/api/stripe-webhooks.test.ts` (4 cases). It runs only when `STRIPE_WEBHOOK_TEST_SECRET` and `STRIPE_CONNECT_WEBHOOK_TEST_SECRET` are set, against a local backend.
- Web: `lib/stripe-webhook-states.test.ts` (vitest, 7 cases).

# Nest Event

Event discovery, ticketing and social app built with Expo SDK 57 + expo-router. Two roles ship in one binary:

- **Guest** — browse/search events, buy tickets (cart → checkout → QR ticket), social feed, messages, profile.
- **Organizer** — organizations & team, multi-step Create Event wizard (flyer/AI flyer, visibility, ticket types, guest list, boost, review), My Events, orders, refunds, QR ticket scanning, complimentary tickets, analytics (charts), Marketing Hub (promo codes, tracking links, SMS blasts, boosts), wallet.

See [ARCHITECTURE.md](./ARCHITECTURE.md) for folder conventions, the UI kit and the stores.

## Run

```bash
npm install
npx expo start          # Expo Go or a dev client
npm run ios             # iOS simulator
npm run android         # Android emulator
```

Maps: iOS uses Apple Maps out of the box. Android needs a Google Maps key — replace `YOUR_ANDROID_GOOGLE_MAPS_API_KEY` in `app.json` (both `android.config.googleMaps.apiKey` and the `react-native-maps` plugin) before building a dev client / release.

Native modules used (all Expo-managed): camera (QR scan, capture), image picker, location, calendar, contacts, notifications, media library, sharing, haptics, blur, clipboard, maps, SVG (charts + QR codes).

## Payments (Stripe)

Card payments use the Stripe PaymentSheet (cards, Apple Pay, Google Pay). Nothing Stripe-related is hard-coded: the
publishable key comes from the backend with each order (backend `STRIPE_PUBLISHABLE_KEY`, or `GET /payments/config`).
To go live, set the live keys on the backend (`STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET`,
`STRIPE_CONNECT_WEBHOOK_SECRET`). Optional app env (see `.env.example`):

- `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` — fallback publishable key, used only when the server sends none; must be from the same Stripe account as the backend secret key.
- `EXPO_PUBLIC_APPLE_MERCHANT_ID` — Apple Pay merchant id (Apple Pay is hidden without it).

3-D Secure / bank authentication returns to `nesteventapp://stripe-redirect`; `src/app/+native-intent.tsx` hands that URL to the Stripe SDK and keeps the app on the checkout screen. Bank transfer is shown as "Coming soon" until the planned third-party bank-transfer service is integrated on the backend.

## Type-check

```bash
npx tsc --noEmit
```

## Demo data

All data is local mock state persisted with AsyncStorage (zustand). Promo codes `NEST10` and `EARLY25` work at checkout. Sign in with any email/password.

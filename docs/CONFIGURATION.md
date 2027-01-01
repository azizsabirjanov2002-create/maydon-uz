# Settings

All settings are environment variables of the API. With Docker they go into `.env` next to `compose.yaml`, without Docker into `api/.env`. The web app asks the API for what it needs, so nothing is set twice.

The API checks every setting when it starts and lists all mistakes at once.

## Your place

| Setting | | |
| --- | --- | --- |
| `TIMEZONE` | required | Zone of the venues, like `Europe/Berlin`. Opening hours and bookings are times in it |
| `CURRENCY` | required | Three-letter code, like `EUR` |
| `MAP_CENTER` | required | `latitude,longitude`. The map opens here |
| `CURRENCY_DECIMALS` | from the currency | `0` if nobody uses the small coins, as with Uzbek sums. Decide before the first price is saved: prices are stored in the smallest unit |
| `COUNTRY` | none | Two letters, like `DE`. Lets people type phone numbers without the country code |
| `LANGUAGES` | `en` | In order of preference, like `uz,ru,en`. The first one is used when the browser asks for another |
| `SITE_NAME` | `Maydon` | Shown in the header |

The list of cities in the search is made from the approved venues.

Two examples:

```
# Samarkand, Uzbekistan
TIMEZONE=Asia/Tashkent
CURRENCY=UZS
CURRENCY_DECIMALS=0
COUNTRY=UZ
LANGUAGES=uz,ru,en
MAP_CENTER=39.6547,66.9758
```

```
# Berlin, Germany
TIMEZONE=Europe/Berlin
CURRENCY=EUR
COUNTRY=DE
LANGUAGES=en
MAP_CENTER=52.52,13.405
```

One installation serves one time zone and one currency.

## Bookings

| Setting | Default | |
| --- | --- | --- |
| `MIN_LEAD_MINUTES` | `30` | How soon before the start a player may still book |
| `MAX_ACTIVE_BOOKINGS_PER_USER` | `3` | Upcoming bookings one player may have |
| `REMINDER_HOURS` | `0`, off | Send players an SMS this many hours before the game. Each one costs you a message. Guests that an owner wrote in get none |

## SMS and payment

| Setting | Default | |
| --- | --- | --- |
| `SMS_PROVIDER` | `console` | `webhook` sends for real, see [SMS.md](SMS.md) |
| `PAYMENTS` | `off` | `test`, `payme`, `click`, `uzum`, or the path of your provider, see [PAYMENTS.md](PAYMENTS.md). With `owners` several, separated by commas |
| `PAYMENT_ACCOUNTS` | `shared` | `owners`: every owner is paid on an account of their own |
| `ENCRYPTION_KEY` | required with `owners` | 32 characters or more. Locks the keys of the owners. Keep a copy of it |
| `UZUM_API_URL` | required with `uzum` | Address of the Checkout API, from Uzum Bank |
| `PAYME_CHECKOUT_URL`, `CLICK_API_URL` | the real ones | Only for tests |
| `PAYMENT_REQUIRED` | `false` | `true` takes away the choice to pay at the venue, where the venue can be paid online |
| `DEPOSIT_PERCENT` | `100` | How much of the price is paid online |
| `PAYMENT_HOLD_MINUTES` | `15` | How long an unpaid booking keeps its time |
| `SERVICE_FEE_MONTHLY` | `0`, off | What an owner pays you each month for a venue, see [Service fee](PAYMENTS.md#service-fee) |
| `SERVICE_FEE_PERCENT` | `0`, off | The same as a share of the games booked online |
| `SERVICE_FEE_DETAILS` | required with a fee | How to pay you, shown to the owners |

## Server

| Setting | Default | |
| --- | --- | --- |
| `DATABASE_URL` | required | PostgreSQL 13 or newer. Docker sets it for you |
| `JWT_SECRET` | required | 32 characters or more. Changing it signs everybody out |
| `PUBLIC_URL` | `http://localhost:3001` | Address of the web app, as people type it |
| `API_URL` | `PUBLIC_URL` with `/api/v1` | Address of the API, if payment services reach it elsewhere |
| `CORS_ORIGINS` | `PUBLIC_URL` | More addresses that may call the API, separated by commas |
| `TRUST_PROXY` | `false` | `true` only behind a proxy you control. Docker sets it for you |
| `AUTH_RATE_LIMIT_PER_MINUTE` | `10` | Sign-ins and code requests per IP address |
| `ADMIN_PHONE`, `ADMIN_PASSWORD` | none | The first moderator, created by `npm run db:seed` |
| `SEED_DEMO`, `DEMO_CITY` | `false` | Demo venues around `MAP_CENTER`, never in production |

Only for Docker: `POSTGRES_PASSWORD`, `SITE_ADDRESS`, `HTTP_PORT`, `HTTPS_PORT`, `TILE_URL`.

## Going live with Docker

1. Point your domain to the server.
2. In `.env`, set `SITE_ADDRESS=book.example.com`, `PUBLIC_URL=https://book.example.com`, `HTTP_PORT=80` and `HTTPS_PORT=443`. Caddy gets the certificate by itself.
3. Connect your SMS gateway, and set `PAYMENTS` to `off` or to your provider.
4. Set `SEED_DEMO=false` and `NODE_ENV=production`. The API now refuses to start with pretended SMS or payments.
5. Start with a fresh database, so no demo venues stay behind: `docker compose down --volumes` deletes the old one.
6. Run `docker compose up -d --build`, and back up the database regularly.

The map uses the free tiles of OpenStreetMap, whose [policy](https://operations.osmfoundation.org/policies/tiles/) is meant for light use. Set `TILE_URL` to another provider if you expect real traffic.

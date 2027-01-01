# API

Everything lives under `/api/v1` and speaks JSON. `GET /health` answers `{"status":"ok"}` when the database is reachable.

Send the access token as `Authorization: Bearer <token>`. When it expires, trade the refresh token for a new pair at `/auth/refresh`.

Dates (`2026-06-18`) and times (`18:30`) are the venue's wall clock, in the zone set by `TIMEZONE`. Prices are in the smallest unit of the currency, see `currencyDecimals` in `/config`: `1250` is 12.50 euros.

An error has a stable code to act on, and a message for developers:

```json
{ "error": "SLOT_TAKEN", "message": "..." }
```

## Open to everyone

| | |
| --- | --- |
| `GET /config` | Currency, time zone, languages and other settings of this installation |
| `GET /places` | Cities that have venues |
| `GET /sports` | Sports with names by language |
| `GET /search` | Venues with free times. Needs `sportId`, `lat`, `lng`, `date`. Takes `durationMinutes` and `sort` (`distance`, `price`, `earliest`) |
| `GET /venues/:id` | A venue and its fields |
| `GET /fields/:id/slots` | Free times of a field. Needs `date`, takes `durationMinutes` |

## Accounts

| | |
| --- | --- |
| `POST /auth/register`, `/auth/login` | Player: `phone`, `password`, and `fullName` to register |
| `POST /auth/owner/register`, `/auth/owner/login` | Venue owner |
| `POST /auth/admin/login` | Moderator |
| `POST /auth/refresh` | New pair of tokens for a `refreshToken` |
| `GET`, `PATCH /auth/me` | Who is signed in. A player can change the `language` of the messages |
| `POST /auth/phone/send-code`, `/auth/phone/verify` | Confirm a player's phone |

## Players

| | |
| --- | --- |
| `POST /bookings` | `fieldId`, `date`, `startTime`, `durationMinutes`, `notes`, `payOnline`. The server counts the price. When there is something to pay, the answer has `payment.url` |
| `POST /bookings/:id/pay` | The payment page again, while the booking waits |
| `GET /bookings/my` | Own bookings |
| `GET /bookings/:id` | One booking, for its player, the venue's owner or a moderator |
| `POST /bookings/:id/cancel` | Cancel before the start. `following: true` also cancels the later weeks of a series |

## Owners

| | |
| --- | --- |
| `GET`, `POST /owner/venues`, `GET`, `PATCH /owner/venues/:id` | Venues. Editing an approved one sends it back for review |
| `POST /owner/venues/:id/submit` | Send for review |
| `POST /owner/venues/:id/fields`, `PATCH /owner/fields/:id` | Fields |
| `PUT /owner/fields/:id/schedule` | Opening hours for the week |
| `PUT /owner/fields/:id/prices` | Other prices for some hours: `rules` with `days`, `from`, `to`, `pricePerHour` |
| `GET`, `POST /owner/fields/:id/blackouts`, `DELETE /owner/blackouts/:id` | Close a field for a while |
| `GET /owner/bookings` | Bookings, by `date` |
| `GET`, `PUT /owner/payment-account` | The owner's account for online payments, with `PAYMENT_ACCOUNTS=owners`: `service` where there are several, its `values`, and the owner's `password`. Secret values are never returned |
| `POST /owner/payment-account/disconnect` | Back to paying at the venue: `password` |
| `GET /owner/refunds`, `POST /owner/refunds/:id/done` | Money the owner has to give back by hand |
| `GET /owner/service-fee` | What the owner pays for the service, and the bills |
| `POST /owner/bookings` | Write in a guest: `guestName`, `guestPhone`. `weeks` repeats it weekly. If some weeks are taken, the answer is `SERIES_CONFLICT` with the `dates`, and `skipTaken: true` books the others |
| `POST /owner/bookings/:id/no-show` | The guest did not come |
| `GET /owner/dashboard` | Totals |

## Moderators

| | |
| --- | --- |
| `GET /admin/moderation`, `POST /admin/moderation/:id/decision` | Review queue: `APPROVED`, `NEEDS_REVISION` or `REJECTED`, with a `note` |
| `GET /admin/venues`, `POST /admin/venues/:id/visibility` | Hide or show a venue |
| `GET /admin/bookings`, `GET /admin/stats` | Overview |
| `GET /admin/service-fee` | The fee, who pays it, and the open bills |
| `PUT /admin/owners/:id/service-fee` | The first month an owner pays for: `from` as `YYYY-MM`, or `null` for free |
| `POST /admin/bills/:id/paid`, `/admin/bills/:id/cancel` | The money has come, or the bill is written off |
| `POST /admin/sports`, `PATCH /admin/sports/:id` | Sports, with `names` like `{"en": "Padel"}` |

## Payment services

| | |
| --- | --- |
| `POST /payments/webhook` | Notifications for the one shared account, see [PAYMENTS.md](PAYMENTS.md) |
| `POST /payments/webhook/:token` | Notifications for the account of one owner |

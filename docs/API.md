# API

Everything lives under `/api/v1` and speaks JSON. `GET /health` answers `{"status":"ok"}` when the database is reachable.

Send the access token as `Authorization: Bearer <token>`. When it expires, trade the refresh token for a new pair at `/auth/refresh`.

Dates (`2026-06-18`) and times (`18:30`) are the venue's wall clock, in the zone set by `TIMEZONE`. Prices are whole units of the currency.

An error has a stable code to act on, and a message for developers:

```json
{ "error": "SLOT_TAKEN", "message": "..." }
```

## Open to everyone

| | |
| --- | --- |
| `GET /sports` | Sports with names in three languages |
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
| `GET /auth/me` | Who is signed in |
| `POST /auth/phone/send-code`, `/auth/phone/verify` | Confirm a player's phone |

## Players

| | |
| --- | --- |
| `POST /bookings` | `fieldId`, `date`, `startTime`, `durationMinutes`, `notes`. The server counts the price |
| `GET /bookings/my` | Own bookings |
| `GET /bookings/:id` | One booking, for its player, the venue's owner or a moderator |
| `POST /bookings/:id/cancel` | Cancel before the start |

## Owners

| | |
| --- | --- |
| `GET`, `POST /owner/venues`, `GET`, `PATCH /owner/venues/:id` | Venues. Editing an approved one sends it back for review |
| `POST /owner/venues/:id/submit` | Send for review |
| `POST /owner/venues/:id/fields`, `PATCH /owner/fields/:id` | Fields |
| `PUT /owner/fields/:id/schedule` | Opening hours for the week |
| `GET`, `POST /owner/fields/:id/blackouts`, `DELETE /owner/blackouts/:id` | Close a field for a while |
| `GET /owner/bookings` | Bookings, by `date` |
| `POST /owner/bookings` | Write in a guest: `guestName`, `guestPhone` |
| `POST /owner/bookings/:id/no-show` | The guest did not come |
| `GET /owner/dashboard` | Totals |

## Moderators

| | |
| --- | --- |
| `GET /admin/moderation`, `POST /admin/moderation/:id/decision` | Review queue: `APPROVED`, `NEEDS_REVISION` or `REJECTED`, with a `note` |
| `GET /admin/venues`, `POST /admin/venues/:id/visibility` | Hide or show a venue |
| `GET /admin/bookings`, `GET /admin/stats` | Overview |
| `POST /admin/sports`, `PATCH /admin/sports/:id` | Sports |

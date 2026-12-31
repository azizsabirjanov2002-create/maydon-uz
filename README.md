# Maydon

[![CI](https://github.com/azizsabirjanov2002-create/maydon-uz/actions/workflows/ci.yml/badge.svg)](https://github.com/azizsabirjanov2002-create/maydon-uz/actions/workflows/ci.yml)

Self-hosted booking for sports venues: football pitches, tennis courts, halls.
Players find a free time nearby and book it, owners run their day in one calendar, and two people can never get the same hour.

[Русская версия](README.ru.md)

![Search results on a desktop screen](docs/screenshots/search-desktop.png)

| Pick a time | Confirm | The owner’s day |
| --- | --- | --- |
| ![Free times of a pitch on a phone](docs/screenshots/venue-phone.png) | ![Booking confirmation on a phone](docs/screenshots/confirm-phone.png) | ![Bookings of two pitches in one calendar on a phone](docs/screenshots/owner-day-phone.png) |

The screenshots come from the browser tests and show demo data.

## Why it exists

A venue that takes bookings by phone and keeps them in a notebook can give one hour to two teams, and players have to call around to find a free one. Booking services solve this for the venues they sign up. Maydon is code that a venue, a city league or a developer can run and change themselves.

## What it does

**Players**
- Search by sport, day, length of the game and distance, in a list or on a map
- Book in a few taps after confirming a phone number by SMS code
- Add a booking to their calendar, or cancel it

**Venue owners**
- See all fields side by side for the day
- Write in phone and walk-in guests. They share one calendar with online bookings
- Set opening hours, prices, breaks between games and cancellation notice, or close a field for a few hours

**Moderators**
- Check new and edited venues before players see them

The web app speaks Uzbek, Russian and English.

## No double bookings

Checking for a free slot and then saving the booking leaves a gap in which a second booking can slip through. Maydon closes it in PostgreSQL with an [exclusion constraint](https://www.postgresql.org/docs/current/rangetypes.html#RANGETYPES-CONSTRAINT): the database refuses two active bookings that overlap on one field, including the break between games. A test sends 50 bookings for the same hour at once and expects exactly one to succeed.

## Run it

You need Node.js 22 and PostgreSQL 13 or newer. With Docker, `docker compose up -d` starts PostgreSQL for you.

**1. API**

```bash
cd api
npm ci
cp .env.example .env
```

In `.env`, set:

- `DATABASE_URL`: `postgresql://maydon:maydon@localhost:5432/maydon` for the Docker database
- `JWT_SECRET`: the output of `openssl rand -hex 32`
- `ADMIN_PHONE` and `ADMIN_PASSWORD` (12 characters or more): your moderator account. There is no default one
- `SEED_DEMO=true` if you want two demo venues

```bash
npx prisma generate
npm run db:migrate
npm run db:seed
npm run dev
```

**2. Web app**, in a second terminal

```bash
cd web
npm ci
cp .env.example .env.local
npm run dev
```

Open http://localhost:3001. In development, the SMS code appears in the API's terminal. Moderators sign in at `/login?role=ADMIN`.

## Before you go live

- **SMS:** connect a gateway, see [docs/SMS.md](docs/SMS.md). The API refuses to start in production without one.
- **Map:** the tiles come from OpenStreetMap, whose [policy](https://operations.osmfoundation.org/policies/tiles/) is meant for light use. Set `NEXT_PUBLIC_TILE_URL` to another provider if you expect real traffic.
- **Photos:** owners paste links to pictures. There is no upload yet.
- **Payment:** players pay at the venue. There is no online payment yet.

## How it is built

| Folder | What is inside |
| --- | --- |
| [`api/`](api) | Fastify 5, Prisma, PostgreSQL. Endpoints are listed in [docs/API.md](docs/API.md) |
| [`web/`](web) | Next.js 16, React 19, Tailwind CSS 4 |
| [`e2e/`](e2e) | Playwright tests that walk through the app on a phone and a desktop screen, with accessibility checks |

The API works on its own, so you can put your own site, Telegram bot or mobile app in front of it.

Run the tests:

```bash
cd api
npm run test:unit
TEST_DATABASE_URL=postgresql://maydon:maydon@localhost:5432/maydon npm run test:api
```

The API tests create a database of their own and drop it afterwards.

## Status

Version 0.1, new and not yet used by a real venue. Planned next:

- reminders before the game
- repeating bookings for teams that play every week
- online payment through a pluggable provider
- a check of the Uzbek texts by a native speaker

Ideas, bug reports and translations are welcome, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

[MIT](LICENSE). Use it, change it and build on it, also commercially, as long as you keep the copyright notice. The libraries listed below keep their own licences.

## Credits

Built on [Fastify](https://fastify.dev), [Prisma](https://www.prisma.io), [Next.js](https://nextjs.org), [SWR](https://swr.vercel.app), [Tailwind CSS](https://tailwindcss.com), [Leaflet](https://leafletjs.com) (BSD 2-Clause), [Lucide](https://lucide.dev) icons (ISC) and the [Onest](https://github.com/googlefonts/onest) typeface (SIL OFL 1.1). Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL.

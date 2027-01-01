# Maydon

[![CI](https://github.com/azizsabirjanov2002-create/maydon-uz/actions/workflows/ci.yml/badge.svg)](https://github.com/azizsabirjanov2002-create/maydon-uz/actions/workflows/ci.yml)

Self-hosted booking for sports venues: football pitches, tennis courts, halls.
Players find a free time nearby and book it, owners run their day in one calendar, and two people can never get the same hour.

[Русская версия](README.ru.md)

![Search results on a desktop screen](docs/screenshots/search-desktop.png)

| Pick a time | Pay online or at the venue | The owner’s day |
| --- | --- | --- |
| ![Free times of a pitch on a phone](docs/screenshots/venue-phone.png) | ![Booking confirmation with a choice of payment on a phone](docs/screenshots/pay-phone.png) | ![Bookings of two pitches in one calendar on a phone](docs/screenshots/owner-day-phone.png) |

The screenshots come from the browser tests and show demo data.

## Why it exists

A venue that takes bookings by phone and keeps them in a notebook can give one hour to two teams, and players have to call around to find a free one. Booking services solve this for the venues they sign up. Maydon is code that a venue, a city league or a developer can run and change themselves, in any country.

## What it does

**Players**
- Search by sport, day, length of the game and distance, in a list or on a map
- Book in a few taps after confirming a phone number by SMS code
- Pay at the venue, or a deposit or the whole price online
- Get a reminder before the game, add it to their calendar, or cancel it

**Venue owners**
- See all fields side by side for the day
- Write in phone and walk-in guests, once or every week for a whole season. They share one calendar with online bookings
- Are paid online straight to an account of their own
- Set opening hours, evening and weekend prices, breaks between games and cancellation notice, or close a field for a few hours

**Moderators**
- Check new and edited venues before players see them
- Can charge owners for the service by the month or by a share of the games. Off by default

## Fits your place

Currency, time zone, phone code, languages and map centre are [settings](docs/CONFIGURATION.md), not code. The list of cities comes from the venues themselves. The app speaks English, Russian and Uzbek, and a new language is one file. The browser tests run the same code as a site in Samarkand and as a site in Berlin.

## No double bookings

Checking for a free slot and then saving the booking leaves a gap in which a second booking can slip through. Maydon closes it in PostgreSQL with an [exclusion constraint](https://www.postgresql.org/docs/current/rangetypes.html#RANGETYPES-CONSTRAINT): the database refuses two active bookings that overlap on one field, including the break between games. A test sends 50 bookings for the same hour at once and expects exactly one to succeed.

## Run it

You need [Docker](https://docs.docker.com/get-docker/).

```bash
git clone https://github.com/azizsabirjanov2002-create/maydon-uz.git maydon
cd maydon
cp .env.example .env
```

Open `.env` and fill in the four empty lines at the top. Then:

```bash
docker compose up --build
```

Open http://localhost:8080. You get two demo venues. The SMS code appears in the terminal, and payments are pretended. Moderators sign in at `/login?role=ADMIN`.

[Settings and going live](docs/CONFIGURATION.md) covers your currency, your domain with HTTPS, a real SMS gateway and [online payment](docs/PAYMENTS.md).

<details>
<summary>Without Docker, for development</summary>

You need Node.js 22 and PostgreSQL 13 or newer.

```bash
cd api
npm ci
cp .env.example .env
```

In `.env`, fill in `DATABASE_URL`, `JWT_SECRET`, `ADMIN_PHONE` and `ADMIN_PASSWORD`. Then:

```bash
npx prisma generate
npm run db:migrate
npm run db:seed
npm run dev
```

In a second terminal:

```bash
cd web
npm ci
cp .env.example .env.local
npm run dev
```

Open http://localhost:3001.

Run the tests:

```bash
cd api
npm run test:unit
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/postgres npm run test:api
```

The API tests create a database of their own and drop it afterwards.

</details>

## How it is built

| Folder | What is inside |
| --- | --- |
| [`api/`](api) | Fastify 5, Prisma, PostgreSQL. Endpoints are listed in [docs/API.md](docs/API.md) |
| [`web/`](web) | Next.js 16, React 19, Tailwind CSS 4 |
| [`e2e/`](e2e) | Playwright tests that walk through the app on a phone and a desktop screen, with accessibility checks |

The API works on its own, so you can put your own site, chat bot or mobile app in front of it.

## Status

Version 0.4, new and not yet used by a real venue. What is missing today:

- **Payment services:** there are modules for Payme, Click and Uzum (Uzbekistan), written from their documentation and not yet tried with a real contract. Others need a [small module](docs/PAYMENTS.md)
- **SMS:** passing messages to a gateway is tested with a stand-in, not with a real company
- **Real phones:** every screen is checked in a browser at four phone sizes, not on devices
- **Photos:** owners paste links to pictures, there is no upload
- **Uzbek texts:** a native speaker has not checked them

Planned next: a waiting list for busy hours, photo upload, more languages. Ideas, bug reports and translations are welcome, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Who maintains it

[Aziz Sabirjanov](https://github.com/azizsabirjanov2002-create) started Maydon and maintains it. Report a problem or suggest an idea in the [issues](https://github.com/azizsabirjanov2002-create/maydon-uz/issues).

## Licence

[MIT](LICENSE). Use it, change it and build on it, also commercially, as long as you keep the copyright notice. The libraries listed below keep their own licences.

## Credits

Built on [Fastify](https://fastify.dev), [Prisma](https://www.prisma.io), [Next.js](https://nextjs.org), [SWR](https://swr.vercel.app), [Tailwind CSS](https://tailwindcss.com), [Leaflet](https://leafletjs.com) (BSD 2-Clause), [libphonenumber-js](https://gitlab.com/catamphetamine/libphonenumber-js) (MIT), [Lucide](https://lucide.dev) icons (ISC) and the [Onest](https://github.com/googlefonts/onest) typeface (SIL OFL 1.1). Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL.

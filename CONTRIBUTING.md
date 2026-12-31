# Contributing

Bug reports, ideas and translations are as welcome as code. Write in English, Russian or Uzbek.

- **Bug:** open an issue with what you did, what you expected and what happened.
- **Text or translation:** all of it is in [`web/src/lib/i18n.tsx`](web/src/lib/i18n.tsx).
- **City:** add its centre to [`web/src/lib/places.ts`](web/src/lib/places.ts).
- **Code:** for anything bigger than a fix, open an issue first so we agree on the direction.

Before a pull request, run `npm run typecheck` in the folder you changed, and `npm test` in `api/`. Add a test when you change a booking rule. CI also walks through the app in a browser and keeps the screenshots with the run.

By contributing you agree that your work is published under the [MIT licence](LICENSE).

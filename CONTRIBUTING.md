# Contributing

Bug reports, ideas and translations are as welcome as code. Write in English, Russian or Uzbek.

- **Bug:** open an issue with what you did, what you expected and what happened.
- **Language:** copy [`web/src/locales/en.ts`](web/src/locales/en.ts), translate it and list it in `index.ts` next to it. The SMS texts are in [`api/src/shared/messages.ts`](api/src/shared/messages.ts).
- **Code:** for anything bigger than a fix, open an issue first so we agree on the direction.

Before a pull request, run `npm run typecheck` in the folder you changed, and `npm test` in `api/`. Add a test when you change a booking rule. CI also walks through the app in a browser and keeps the screenshots with the run.

By contributing you agree that your work is published under the [MIT licence](LICENSE).

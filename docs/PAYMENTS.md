# Online payment

Players can pay the whole price or a deposit online. This is what happens:

1. The booking holds its time and waits, 15 minutes by default.
2. The player pays on the page of the payment service.
3. The service notifies the API, and the booking is confirmed.
4. Without a payment the time is free again. Money that comes too late goes back.
5. When a player cancels in time, or the venue cancels, the payment is returned. After a late cancellation the venue keeps it. The player is told so before paying.

## Who gets the money

Choose one with `PAYMENT_ACCOUNTS`:

| | |
| --- | --- |
| `shared` | One account takes everything. For a venue or a league that runs Maydon for itself. This is the default |
| `owners` | Every owner connects an account of their own, and the money goes straight there. For a service with many venues: you never hold other people's money |

With `owners`:

- An owner connects the account on the page **Payments**, with their password. Until then, players pay at that venue in person, also where `PAYMENT_REQUIRED=true`.
- An account belongs to the owner and covers all their venues.
- Each account has an address of its own for notifications. Only the key of that account can confirm its payments.
- Keys are encrypted in the database with `ENCRYPTION_KEY` and never shown again, neither to the owner nor to moderators. Keep a copy of `ENCRYPTION_KEY` in a safe place: without it, owners have to enter their keys again.
- After an owner changes or disconnects an account, the old key is kept until the games already paid are over, in case money has to go back. Then it is erased.
- Maydon does not charge the owners. What they pay you for the service is between you and them.

Finish open refunds before you switch between the two.

## Try it

`PAYMENTS=test` shows a page with the buttons "pay" and "decline". No money moves, and the API refuses this setting in production.

## Payme (Uzbekistan)

```
PAYMENTS=payme
PAYMENT_ACCOUNTS=owners
ENCRYPTION_KEY=   # openssl rand -hex 32
CURRENCY=UZS
```

Each owner needs a cashbox in Payme Business. On the page **Payments** they enter its ID and key, then put the address shown there into the cashbox as the endpoint and add an account field named `payment`.

What to know:

- It follows the [documentation of the Merchant API](https://developer.help.paycom.uz) and passes our copy of both scenarios of its sandbox. **It has not been tried with a real cashbox yet.** Go through the sandbox of Payme first. `PAYME_CHECKOUT_URL` changes the address of the payment page for that.
- Payme lets only the seller give money back, in the Payme cabinet. Maydon lists what is due on the page **Payments** until it is returned.
- Data for fiscal receipts (the `detail` object with IKPU codes) is not sent. Ask Payme whether your owners need it.

## Connect another service

Write a module and set `PAYMENTS` to its path, for example `PAYMENTS=./providers/mypay.mjs`. With Docker, put it into `api/providers/` before you build.

```js
// api/providers/mypay.mjs

// Only for PAYMENT_ACCOUNTS=owners: what an owner types in. Secret fields are encrypted.
export const accountFields = [
  { name: 'shop', label: { en: 'Shop number' }, secret: false },
  { name: 'key', label: { en: 'Secret key' }, secret: true },
];

// `account` has these fields. With one shared account it is undefined: use env.MYPAY_KEY and the like.
export default function create(config, env, account) {
  return {
    name: 'mypay',

    // Opens a payment. `amount` is in the smallest unit you use.
    async createCheckout({ paymentId, amount, currency, currencyDecimals, description, returnUrl, notifyUrl, expiresAt }) {
      return { reference: 'their number of the payment', url: 'https://page-where-the-player-pays' };
    },

    // A notification sent to notifyUrl
    async readWebhook({ headers, rawBody }) {
      // 1. Check the signature and throw if it is wrong. Without this anyone can confirm a booking.
      // 2. Return null for news that does not matter.
      return { reference: 'their number of the payment', status: 'PAID' }; // or 'FAILED', 'REFUNDED'
    },

    // Gives the whole amount back. May be called again after an error,
    // so pass paymentId as the idempotency key.
    async refund({ paymentId, reference, amount }) {},

    // Optional: throw when the service does not accept this account
    async check() {},
  };
}
```

If only the seller can give money back, leave out `refund` and add `export const manualRefunds = true`.

Some services ask questions before they take the money. For them `readWebhook` gets a second argument that finds payments and remembers data, and may return a `reply`. [`payme.ts`](../api/src/providers/payme.ts) is an example, and the exact types are in [`payments.ts`](../api/src/shared/payments.ts).

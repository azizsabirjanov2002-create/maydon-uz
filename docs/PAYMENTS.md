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
- Maydon never touches this money. If owners should pay you for the service, see [Service fee](#service-fee).

Finish open refunds before you switch between the two.

## Try it

`PAYMENTS=test` shows a page with the buttons "pay" and "decline". No money moves, and the API refuses this setting in production.

## Uzbekistan: Payme, Click and Uzum

```
PAYMENTS=payme,click,uzum
PAYMENT_ACCOUNTS=owners
ENCRYPTION_KEY=   # openssl rand -hex 32
CURRENCY=UZS
UZUM_API_URL=     # only with uzum
```

Name the services you want, in the order you want. Each owner picks the one they have a contract with. These modules work only with `owners`.

| | Payme | Click | Uzum |
| --- | --- | --- | --- |
| An owner enters | Cashbox ID and key | Service ID, merchant ID, merchant user ID, secret key | Terminal ID and API key |
| How a payment is confirmed | Payme asks first, then tells, with the key | Click asks first, then tells, with a signature | Uzum tells without a signature, so Maydon asks Uzum itself |
| Money back | Only the owner, in the cabinet of Payme | By itself within the reporting month of Click, otherwise the owner | By itself. The owner, where Uzum refuses |

**None of them has been tried with a real contract yet.** The modules are written from the official documentation, and the tests play the other side. Before you go live, pay and return a small sum with each service.

What only the owner can return is listed on their page **Payments** until it is done. Data for fiscal receipts (IKPU codes) is not sent to any of them. Ask the service whether your owners need it.

### Payme

Each owner needs a cashbox in Payme Business. On the page **Payments** they enter its ID and key, then put the address shown there into the cashbox as the endpoint and add an account field named `payment`.

What to know:

It follows the [documentation of the Merchant API](https://developer.help.paycom.uz) and passes our copy of both scenarios of its sandbox. Go through the sandbox of Payme first. `PAYME_CHECKOUT_URL` changes the address of the payment page for that.

### Click

Each owner needs a service at Click. On the page **Payments** they enter its four values, then put the address shown there into both fields of the service in the cabinet of Click, **Prepare URL** and **Complete URL**.

- It follows the documentation of the [SHOP API and the Merchant API](https://docs.click.uz/en/). Click runs a test program of its own before it switches a service on.
- Click returns money on request only within its reporting month, and the bank of the card may refuse. Then the owner has to do it.

### Uzum

Each owner needs a terminal at Uzum Checkout. On the page **Payments** they enter its ID and key, then send the address shown there to their manager at Uzum Bank.

- It follows the documentation of [Uzum Checkout](https://developer.uzumbank.uz/en/checkout/), which does not name the address of its API. Uzum Bank gives it to you. Put it into `UZUM_API_URL`, without `/api/v1`.
- When a notification gets lost, Maydon asks Uzum after five minutes how the payment ended.
- Automatic fiscalization on the terminal must be off, because it needs a cart with IKPU codes.

## Service fee

What owners pay you for the service. It is **off** until you set a price, and even then every owner is free until a moderator says otherwise.

```
SERVICE_FEE_MONTHLY=200000   # for each venue, in the smallest unit you use
SERVICE_FEE_PERCENT=2.5      # of the games that players booked online and played
SERVICE_FEE_DETAILS=Account 1234, Maydon Service
```

Use one of the two, or both. Then:

1. A moderator opens the page **Bills** and starts the fee for an owner from the next month. Nobody can be charged for a month that has ended.
2. After each month Maydon writes one bill for each of these owners. They see it on their page **Bills**, with your `SERVICE_FEE_DETAILS`.
3. The owner pays you directly. When the money has come, a moderator marks the bill as paid, or writes it off.

Maydon takes no money and blocks nobody who has not paid. Guests that an owner wrote in do not count, nor do cancelled games and no-shows. A venue starts to count in the first month that it was there from the beginning. Later changes of the price do not change old bills.

## Connect another service

Write a module and set `PAYMENTS` to its path, for example `PAYMENTS=./providers/mypay.mjs`. It can stand beside others: `PAYMENTS=payme,./providers/mypay.mjs`. With Docker, put it into `api/providers/` before you build.

```js
// api/providers/mypay.mjs

// The same as `name` below, and what people read
export const name = 'mypay';
export const title = 'MyPay';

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
    // so pass paymentId as the idempotency key. When the service refuses for good, throw an error
    // with byHand = true, and the owner is asked to do it.
    async refund({ paymentId, reference, amount }) {},

    // Optional: throw when the service does not accept this account
    async check() {},

    // Optional: how did an open payment end? 'PAID', 'FAILED' or null. Asked when no notification came
    async ask({ paymentId, reference, amount }) {
      return null;
    },
  };
}
```

If only the seller can give money back, always or sometimes, add `export const manualRefunds = true`. Where it is always so, leave out `refund`.

Some services ask questions before they take the money. For them `readWebhook` gets a second argument that finds payments and remembers data, and may return a `reply`. [`payme.ts`](../api/src/providers/payme.ts) is an example, and the exact types are in [`payments.ts`](../api/src/shared/payments.ts).

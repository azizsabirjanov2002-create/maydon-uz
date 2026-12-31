# Online payment

Players can pay the whole price or a deposit online. Maydon comes without a real payment service, because each country has its own and the contract is yours. It has everything around it:

1. The booking holds its time and waits, 15 minutes by default.
2. The player pays on the page of the payment service.
3. The service notifies the API, and the booking is confirmed.
4. Without a payment the time is free again. Money that comes too late goes back by itself.
5. When a player cancels in time, or the venue cancels, the payment is returned. After a late cancellation the venue keeps it. The player is told so before paying.

## Try it

`PAYMENTS=test` shows a page with the buttons "pay" and "decline". No money moves, and the API refuses this setting in production.

## Connect your service

Write a module with one function and set `PAYMENTS` to its path, for example `PAYMENTS=./providers/mypay.mjs`. With Docker, put it into `api/providers/` before you build.

```js
// api/providers/mypay.mjs
export default function create(config, env) {
  return {
    name: 'mypay',

    // Opens a payment. `amount` is in the smallest unit you use.
    async createCheckout({ paymentId, amount, currency, currencyDecimals, description, returnUrl, expiresAt }) {
      // Call your service here, with env.MYPAY_KEY
      return { reference: 'their number of the payment', url: 'https://page-where-the-player-pays' };
    },

    // A notification sent to https://your-site/api/v1/payments/webhook
    async readWebhook({ headers, rawBody }) {
      // 1. Check the signature and throw if it is wrong. Without this anyone can confirm a booking.
      // 2. Return null for news that does not matter.
      return { reference: 'their number of the payment', status: 'PAID' }; // or 'FAILED'
    },

    // Gives the whole amount back. May be called again after an error,
    // so pass paymentId as the idempotency key.
    async refund({ paymentId, reference, amount }) {},
  };
}
```

The exact types are in [`api/src/shared/payments.ts`](../api/src/shared/payments.ts), together with the test provider as an example.

## Who gets the money

All payments go to the one account behind your provider. This fits a venue or a league that runs Maydon for itself. If you take payments for several owners, passing on their share is up to you: Maydon does not split payments, and in many countries this needs a licence.

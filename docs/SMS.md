# Sending SMS codes

Maydon does not depend on one gateway. It hands every message to an HTTP address of yours, and a small function there calls whichever gateway you use.

Set:

```
SMS_PROVIDER=webhook
SMS_WEBHOOK_URL=https://example.com/send-sms
SMS_WEBHOOK_TOKEN=a-long-random-string
```

Maydon then sends:

```
POST https://example.com/send-sms
Authorization: Bearer a-long-random-string
Content-Type: application/json

{"to": "+998901234567", "text": "..."}
```

Answer with any 2xx status once the gateway has accepted the message. Any other status, or no answer within 10 seconds, tells the player that the SMS was not sent, and they can try again.

Your function should check the token and refuse requests without it, or strangers could send SMS at your expense.

The texts are in [`api/src/shared/messages.ts`](../api/src/shared/messages.ts), by language.

To skip the extra function, write a class with a `send({ to, text })` method and pass it to `buildApp(config, { sms })`, see [`api/src/shared/sms.ts`](../api/src/shared/sms.ts).

## Limits

- A code has 6 digits, is stored as a hash, lives 5 minutes and allows 5 attempts.
- A new code can be requested once a minute, and 5 times a day.
- `AUTH_RATE_LIMIT_PER_MINUTE` caps sign-in and code requests per IP address. Behind a proxy, set `TRUST_PROXY=true`, or everyone shares the proxy's address.

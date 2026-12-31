import type { Config } from '../config.js';

/** Implement this to deliver confirmation codes through your SMS gateway. */
export interface SmsProvider {
  /** Must reject when the message was not accepted for delivery. */
  send(message: { to: string; text: string }): Promise<void>;
}

/** Development only: loadConfig() refuses it in production. */
export class ConsoleSmsProvider implements SmsProvider {
  async send(message: { to: string; text: string }): Promise<void> {
    console.log(`[sms:console] to ${message.to}: ${message.text}`);
  }
}

/** Hands the message to an HTTP endpoint of yours, which calls the gateway. */
export class WebhookSmsProvider implements SmsProvider {
  constructor(
    private readonly url: string,
    private readonly token: string,
  ) {}

  async send(message: { to: string; text: string }): Promise<void> {
    const res = await fetch(this.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
      },
      body: JSON.stringify(message),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`SMS webhook answered ${res.status}`);
  }
}

export function createSmsProvider(config: Config): SmsProvider {
  return config.SMS_PROVIDER === 'webhook'
    ? new WebhookSmsProvider(config.SMS_WEBHOOK_URL, config.SMS_WEBHOOK_TOKEN)
    : new ConsoleSmsProvider();
}

import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Config } from '../config.js';

export interface Checkout {
  /** Our number of the payment. Send it as the idempotency key if the provider takes one. */
  paymentId: number;
  /** In the smallest unit you use, see CURRENCY_DECIMALS */
  amount: number;
  currency: string;
  currencyDecimals: number;
  description: string;
  /** Where the provider sends the player afterwards. It proves nothing: only a notification does. */
  returnUrl: string;
  expiresAt: Date;
}

/** Implement this to take real money, see docs/PAYMENTS.md */
export interface PaymentProvider {
  /** Short and stable: it is stored with every payment. */
  readonly name: string;
  /** Opens a payment. `url` is the page where the player pays. */
  createCheckout(checkout: Checkout): Promise<{ reference: string; url: string }>;
  /**
   * Reads a notification sent to /api/v1/payments/webhook. Must throw when the
   * signature is wrong, and return null for news that does not matter.
   */
  readWebhook(request: {
    headers: Record<string, string | string[] | undefined>;
    rawBody: string;
  }): Promise<{ reference: string; status: 'PAID' | 'FAILED' } | null>;
  /** Gives the whole amount back. May be called again for the same payment after an error. */
  refund(payment: { paymentId: number; reference: string; amount: number }): Promise<void>;
}

/**
 * Moves no money: the web app shows a page with "pay" and "decline" buttons.
 * loadConfig() refuses it in production.
 */
export class TestPaymentProvider implements PaymentProvider {
  readonly name = 'test';
  /** What was given back, for the tests to look at. */
  readonly refunded: string[] = [];

  constructor(
    private readonly publicUrl: string,
    private readonly secret: string,
  ) {}

  private sign(body: string) {
    return createHmac('sha256', this.secret).update(`test-payment:${body}`).digest('hex');
  }

  async createCheckout(c: Checkout) {
    const reference = randomUUID();
    const page = new URL(`${this.publicUrl}/pay/test`);
    page.search = new URLSearchParams({
      amount: String(c.amount),
      about: c.description,
      back: c.returnUrl,
      // The two notifications this page may send, signed like a real provider would
      ...Object.fromEntries(
        (['PAID', 'FAILED'] as const).map((status) => {
          const body = JSON.stringify({ reference, status });
          return [status.toLowerCase(), `${this.sign(body)}.${body}`];
        }),
      ),
    }).toString();
    return { reference, url: page.toString() };
  }

  async readWebhook({ rawBody }: { rawBody: string }) {
    const { message } = JSON.parse(rawBody) as { message: string };
    const dot = message.indexOf('.');
    const signature = Buffer.from(message.slice(0, dot));
    const body = message.slice(dot + 1);
    const expected = Buffer.from(this.sign(body));
    if (signature.length !== expected.length || !timingSafeEqual(signature, expected)) throw new Error('bad signature');
    return JSON.parse(body) as { reference: string; status: 'PAID' | 'FAILED' };
  }

  async refund({ reference }: { reference: string }) {
    this.refunded.push(reference);
  }
}

/** PAYMENTS may name a module whose default export is `(config, env) => PaymentProvider`. */
export async function loadPaymentProvider(config: Config): Promise<PaymentProvider | null> {
  if (config.PAYMENTS === 'off') return null;
  if (config.PAYMENTS === 'test') return new TestPaymentProvider(config.PUBLIC_URL, config.JWT_SECRET);
  const module = (await import(pathToFileURL(resolve(config.PAYMENTS)).href)) as {
    default?: (config: Config, env: NodeJS.ProcessEnv) => PaymentProvider | Promise<PaymentProvider>;
  };
  if (typeof module.default !== 'function') {
    throw new Error(`Invalid configuration:\n  PAYMENTS: ${config.PAYMENTS} has no default export that creates a provider`);
  }
  return module.default(config, process.env);
}

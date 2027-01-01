import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Config } from '../config.js';
import type { AccountField, AccountValues, Checkout, PaymentProvider } from '../shared/payments.js';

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
      notify: c.notifyUrl.slice(c.notifyUrl.indexOf('/payments/webhook')),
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

export const title = 'Test';

export const accountFields: AccountField[] = [
  { name: 'shop', label: { en: 'Shop number', ru: 'Номер магазина', uz: 'Doʻkon raqami' }, secret: false },
  { name: 'key', label: { en: 'Secret key', ru: 'Секретный ключ', uz: 'Maxfiy kalit' }, secret: true },
];

export const guide = {
  en: 'This is a trial: type in anything. A real service would ask you for the address below.',
  ru: 'Это пробный режим: введите что угодно. Настоящий сервис попросил бы у вас адрес ниже.',
  uz: 'Bu sinov rejimi: istalgan narsani kiriting. Haqiqiy xizmat sizdan quyidagi manzilni soʻraydi.',
};

export default (config: Config, _env: NodeJS.ProcessEnv, account?: AccountValues) =>
  new TestPaymentProvider(config.PUBLIC_URL, `${config.JWT_SECRET}:${account?.key ?? ''}`);

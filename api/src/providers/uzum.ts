import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Config } from '../config.js';
import {
  type AccountField,
  type AccountValues,
  type Checkout,
  type Ledger,
  type News,
  type PaymentProvider,
  RefundByHand,
} from '../shared/payments.js';
import { askService, needsSums, tiyinIn } from '../shared/uzs.js';

/**
 * Uzum Checkout (Uzbekistan): https://developer.uzumbank.uz/en/checkout/
 * Every terminal has its own ID, key and address for notifications, so owners connect theirs.
 * Notifications carry no signature, so they are only a reason to ask Uzum how the payment stands.
 * Written from the documentation. Not tried with a real terminal yet.
 */
export const title = 'Uzum Bank';
export const manualRefunds = true;

/** The documentation does not say where the API lives: Uzum tells it to its partners. */
export function validate(config: Config, env: NodeJS.ProcessEnv) {
  needsSums(config);
  if (!URL.canParse(env.UZUM_API_URL ?? '')) throw new Error('needs UZUM_API_URL, the address of the Checkout API that Uzum Bank gives you');
}

export const accountFields: AccountField[] = [
  { name: 'terminalId', label: { en: 'Terminal ID', ru: 'ID терминала', uz: 'Terminal ID raqami' }, secret: false },
  { name: 'apiKey', label: { en: 'API key', ru: 'Ключ API', uz: 'API kaliti' }, secret: true },
];

export const guide = {
  en: 'Send the address below to your manager at Uzum Bank as the callback address of your terminal, and ask to leave automatic fiscalization off.',
  ru: 'Передайте адрес ниже своему менеджеру в Uzum Bank как адрес для уведомлений вашего терминала и попросите не включать автоматическую фискализацию.',
  uz: 'Quyidagi manzilni Uzum Bankdagi menejeringizga terminalingizning xabarnomalar manzili sifatida yuboring va avtomatik fiskalizatsiyani yoqmaslikni soʻrang.',
};

const UZS = 860;
/** The page of Uzum stays open at least and at most this long. */
const SESSION_SECONDS = [600, 1800] as const;

const Answer = z.object({ errorCode: z.number(), message: z.string().nullish(), result: z.unknown().optional() });
const Registered = z.object({ orderId: z.string().min(1).max(200), paymentRedirectUrl: z.url({ protocol: /^https$/ }) });
const Order = z.object({
  orderId: z.string(),
  status: z.string(),
  merchantOrderId: z.string(),
  amount: z.number(),
  refundedAmount: z.number().nullish(),
});
const Callback = z.object({ orderId: z.string().min(1).max(200) });

/** The codes that are about the account, not about one payment */
const NOT_MY_ACCOUNT = [1001, 1006, 3001, 3023, 3048, 3056, 3060];
/** Too late, not in this state, or Uzum wants the receipt first */
const ONLY_BY_HAND = [3000, 3021, 3022, 3045, 3046];
const ALREADY_ASKED = 3028;

class UzumError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(`Uzum says ${code}: ${message}`);
  }
}

export class UzumProvider implements PaymentProvider {
  readonly name = 'uzum';
  private readonly tiyin: number;

  constructor(
    private readonly terminalId: string,
    private readonly apiKey: string,
    currencyDecimals: number,
    private readonly apiUrl: string,
  ) {
    this.tiyin = tiyinIn(currencyDecimals);
  }

  async createCheckout(c: Checkout) {
    const secondsLeft = Math.floor((c.expiresAt.getTime() - Date.now()) / 1000);
    const [least, most] = SESSION_SECONDS;
    const order = Registered.parse(
      await this.call('payment/register', {
        amount: c.amount * this.tiyin,
        currency: UZS,
        orderNumber: String(c.paymentId),
        // Uzum keeps cards by this number. It is a new one each time, so nobody is offered the card of another
        clientId: `payment-${c.paymentId}`,
        paymentDetails: c.description.slice(0, 1024),
        successUrl: c.returnUrl,
        failureUrl: c.returnUrl,
        viewType: 'REDIRECT',
        paymentParams: { operationType: 'PAYMENT', payType: 'ONE_STEP' },
        sessionTimeoutSecs: Math.min(most, Math.max(least, secondsLeft)),
      }),
    );
    return { reference: order.orderId, url: order.paymentRedirectUrl };
  }

  async readWebhook(request: { rawBody: string }, ledger: Ledger): Promise<News> {
    const reply = { type: 'application/json', body: '{}' };
    const { orderId: reference } = Callback.parse(JSON.parse(request.rawBody));
    const order = await this.order(reference);
    const payment = await ledger.find({ reference });
    // Not ours, or already known: Uzum repeats itself until it hears that we got it
    if (!payment) return { reply };
    const status = this.stateOf(order, payment);
    return status ? { reference, status, reply } : { reply };
  }

  async ask(payment: { paymentId: number; reference: string; amount: number }) {
    const status = this.stateOf(await this.order(payment.reference), payment);
    return status === 'PAID' || status === 'FAILED' ? status : null;
  }

  async refund(payment: { paymentId: number; reference: string; amount: number }) {
    const before = await this.order(payment.reference);
    if (this.stateOf(before, payment) === 'REFUNDED') return;
    try {
      await this.call(
        'acquiring/refund',
        { orderId: payment.reference, amount: payment.amount * this.tiyin },
        // The same number for every try, so that Uzum gives the money back once
        { 'x-operation-id': uuidOf(`refund:${this.terminalId}:${payment.reference}`) },
      );
    } catch (err) {
      if (!(err instanceof UzumError)) throw err;
      if (err.code === ALREADY_ASKED) return;
      if (ONLY_BY_HAND.includes(err.code)) throw new RefundByHand(err.message);
      throw err;
    }
  }

  /** Asks about a payment that cannot exist: the answer shows whether Uzum knows the terminal and the key. */
  async check() {
    try {
      await this.order(uuidOf('no such payment'));
    } catch (err) {
      if (!(err instanceof UzumError) || NOT_MY_ACCOUNT.includes(err.code)) throw err;
    }
  }

  private stateOf(order: z.infer<typeof Order>, payment: { paymentId: number; amount: number }): News['status'] {
    if (order.merchantOrderId !== String(payment.paymentId) || order.amount !== payment.amount * this.tiyin) {
      throw new Error('Uzum knows this payment with another number or amount');
    }
    if (order.status === 'COMPLETED') return 'PAID';
    if (order.status === 'DECLINED') return 'FAILED';
    if (order.status === 'REFUNDED' && (order.refundedAmount ?? 0) >= order.amount) return 'REFUNDED';
    return undefined;
  }

  private async order(orderId: string) {
    const order = Order.parse(await this.call('payment/getOrderStatus', { orderId }));
    if (order.orderId !== orderId) throw new Error('Uzum answered about another payment');
    return order;
  }

  private async call(path: string, body: object, headers: Record<string, string> = {}): Promise<unknown> {
    const answer = Answer.parse(
      await askService(`${this.apiUrl}/api/v1/${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'content-language': 'ru-RU',
          'x-terminal-id': this.terminalId,
          'x-api-key': this.apiKey,
          ...headers,
        },
        body: JSON.stringify(body),
      }),
    );
    if (answer.errorCode !== 0) throw new UzumError(answer.errorCode, answer.message ?? '');
    return answer.result;
  }
}

/** The same text always gives the same UUID. */
function uuidOf(from: string) {
  const h = createHash('sha256').update(from).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export default (config: Config, env: NodeJS.ProcessEnv, account?: AccountValues): PaymentProvider =>
  new UzumProvider(account!.terminalId!, account!.apiKey!, config.CURRENCY_DECIMALS, env.UZUM_API_URL!.replace(/\/+$/, ''));

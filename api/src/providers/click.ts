import { createHash, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { Config } from '../config.js';
import {
  type AccountField,
  type AccountValues,
  type Checkout,
  type Ledger,
  type News,
  type PaymentProvider,
  type PaymentRecord,
  RefundByHand,
} from '../shared/payments.js';
import { askService, needsSums } from '../shared/uzs.js';

/**
 * Click (Uzbekistan), through its SHOP API and Merchant API: https://docs.click.uz/en/
 * Click asks with Prepare, takes the money and tells with Complete.
 * It gives money back on request, but only within its reporting month.
 * Written from the documentation. Not tried with a real service yet.
 */
export const title = 'Click';
export const manualRefunds = true;
export const validate = needsSums;

export const accountFields: AccountField[] = [
  { name: 'serviceId', label: { en: 'Service ID', ru: 'ID сервиса (service_id)', uz: 'Xizmat ID raqami (service_id)' }, secret: false },
  { name: 'merchantId', label: { en: 'Merchant ID', ru: 'ID продавца (merchant_id)', uz: 'Sotuvchi ID raqami (merchant_id)' }, secret: false },
  { name: 'merchantUserId', label: { en: 'Merchant user ID', ru: 'ID пользователя (merchant_user_id)', uz: 'Foydalanuvchi ID raqami (merchant_user_id)' }, secret: false },
  { name: 'secretKey', label: { en: 'Secret key', ru: 'Секретный ключ (secret_key)', uz: 'Maxfiy kalit (secret_key)' }, secret: true },
];

export const guide = {
  en: 'In the merchant cabinet of Click, put the address below into both fields, Prepare URL and Complete URL.',
  ru: 'В кабинете продавца Click укажите адрес ниже в обоих полях: Prepare URL и Complete URL.',
  uz: 'Click sotuvchi kabinetida quyidagi manzilni ikkala maydonga kiriting: Prepare URL va Complete URL.',
};

/** https://docs.click.uz/en/?p=9 */
const ANSWERS = {
  ok: [0, 'Success'],
  badSign: [-1, 'SIGN CHECK FAILED'],
  wrongAmount: [-2, 'Incorrect amount'],
  noAction: [-3, 'Action not found'],
  paid: [-4, 'Already paid'],
  noOrder: [-5, 'Order does not exist'],
  noTransaction: [-6, 'Transaction does not exist'],
  badRequest: [-8, 'Error in the request'],
  cancelled: [-9, 'Transaction cancelled'],
} as const;
type Answer = keyof typeof ANSWERS;

/** Numbers may come as text, and the signature covers them exactly as they were written. */
const text = z.union([z.string(), z.number()]).transform(String).pipe(z.string().min(1).max(200));
const Request = z.object({
  click_trans_id: text,
  service_id: text,
  click_paydoc_id: text,
  merchant_trans_id: text,
  merchant_prepare_id: text.optional(),
  amount: text,
  action: text,
  error: z.coerce.number().int(),
  sign_time: text,
  sign_string: text,
});
type Request = z.infer<typeof Request>;

interface Transaction {
  id: string;
  /** The number that Click calls the payment by, also when money goes back */
  paydoc: string;
  state: 'PREPARED' | 'PAID' | 'CANCELLED';
}
const transactionOf = (data: unknown) => (data as { click?: Transaction } | null)?.click;

const Status = z.object({ error_code: z.number(), error_note: z.string().nullish(), payment_status: z.number().nullish() });
const PAID_AT_CLICK = 2;

export class ClickProvider implements PaymentProvider {
  readonly name = 'click';

  constructor(
    private readonly account: { serviceId: string; merchantId: string; merchantUserId: string; secretKey: string },
    private readonly currencyDecimals: number,
    private readonly apiUrl = 'https://api.click.uz/v2/merchant',
  ) {}

  async createCheckout(c: Checkout) {
    const reference = String(c.paymentId);
    const page = new URL('https://my.click.uz/services/pay');
    page.search = new URLSearchParams({
      service_id: this.account.serviceId,
      merchant_id: this.account.merchantId,
      amount: (c.amount / 10 ** this.currencyDecimals).toFixed(2),
      transaction_param: reference,
      return_url: c.returnUrl,
    }).toString();
    return { reference, url: page.toString() };
  }

  /** Every answer is HTTP 200, refusals included: Click reads the body. */
  async readWebhook(request: { headers: unknown; rawBody: string }, ledger: Ledger): Promise<News> {
    const parsed = Request.safeParse(this.parse(request.rawBody));
    if (!parsed.success) return this.reply('badRequest');
    const r = parsed.data;
    if (!this.isGenuine(r)) return this.reply('badSign', r);
    if (r.service_id !== this.account.serviceId) return this.reply('badRequest', r);
    if (r.action === '0') return this.prepare(r, ledger);
    if (r.action === '1') return this.complete(r, ledger);
    return this.reply('noAction', r);
  }

  /** The documentation shows the fields, not their wrapping, so both usual ones are read. */
  private parse(rawBody: string): unknown {
    if (!rawBody.trimStart().startsWith('{')) return Object.fromEntries(new URLSearchParams(rawBody));
    try {
      return JSON.parse(rawBody);
    } catch {
      return null;
    }
  }

  private isGenuine(r: Request) {
    const prepared = r.action === '1' ? (r.merchant_prepare_id ?? '') : '';
    const line = [r.click_trans_id, r.service_id, this.account.secretKey, r.merchant_trans_id, prepared, r.amount, r.action, r.sign_time];
    const expected = Buffer.from(createHash('md5').update(line.join('')).digest('hex'));
    const given = Buffer.from(r.sign_string.toLowerCase());
    return given.length === expected.length && timingSafeEqual(given, expected);
  }

  private async prepare(r: Request, ledger: Ledger): Promise<News> {
    const payment = await ledger.find({ reference: r.merchant_trans_id });
    if (!payment) return this.reply('noOrder', r);
    if (!this.isRightAmount(r, payment)) return this.reply('wrongAmount', r);
    const known = transactionOf(payment.data);
    if (known?.state === 'PAID') return this.reply('paid', r);
    // One payment, one transaction at a time. The player gets a fresh payment for another try.
    const busy = known?.state === 'PREPARED' && known.id !== r.click_trans_id;
    if (r.error < 0 || busy || !payment.payable) return this.reply('cancelled', r);
    await this.save(ledger, payment, { id: r.click_trans_id, paydoc: r.click_paydoc_id, state: 'PREPARED' });
    return this.reply('ok', r, { merchant_prepare_id: payment.paymentId });
  }

  private async complete(r: Request, ledger: Ledger): Promise<News> {
    const payment = await ledger.find({ reference: r.merchant_trans_id });
    if (!payment) return this.reply('noOrder', r);
    const tx = transactionOf(payment.data);
    if (!tx || tx.id !== r.click_trans_id || r.merchant_prepare_id !== String(payment.paymentId)) return this.reply('noTransaction', r);

    if (r.error < 0) {
      if (tx.state === 'CANCELLED') return this.reply('cancelled', r);
      await this.save(ledger, payment, { ...tx, state: 'CANCELLED' });
      return { reference: r.merchant_trans_id, status: tx.state === 'PAID' ? 'REFUNDED' : 'FAILED', ...this.reply('cancelled', r) };
    }
    if (r.error > 0) return this.reply('badRequest', r);
    if (tx.state === 'CANCELLED') return this.reply('cancelled', r);
    if (tx.state === 'PAID') return this.reply('paid', r);
    if (!this.isRightAmount(r, payment)) return this.reply('wrongAmount', r);
    // The money is taken already. If the time was given away meanwhile, it goes back later
    await this.save(ledger, payment, { id: tx.id, paydoc: r.click_paydoc_id, state: 'PAID' });
    return { reference: r.merchant_trans_id, status: 'PAID', ...this.reply('ok', r, { merchant_confirm_id: payment.paymentId }) };
  }

  async refund({ paymentId, data }: { paymentId: number; data: unknown }) {
    const tx = transactionOf(data);
    if (tx?.state !== 'PAID') throw new RefundByHand(`payment ${paymentId} has no number at Click`);
    const which = `${encodeURIComponent(this.account.serviceId)}/${encodeURIComponent(tx.paydoc)}`;
    // Somebody may have done it in the cabinet, or the answer to our last try got lost
    const status = await this.callClick('GET', `payment/status/${which}`);
    if (status.error_code !== 0 || status.payment_status !== PAID_AT_CLICK) {
      throw new RefundByHand(`Click says ${status.error_code}, status ${status.payment_status}: ${status.error_note}`);
    }
    const done = await this.callClick('DELETE', `payment/reversal/${which}`);
    // Another reporting month, or the bank of the card refuses
    if (done.error_code !== 0) throw new RefundByHand(`Click refused: ${done.error_code} ${done.error_note}`);
  }

  private async callClick(method: string, path: string) {
    const time = Math.floor(Date.now() / 1000);
    const digest = createHash('sha1').update(`${time}${this.account.secretKey}`).digest('hex');
    return Status.parse(
      await askService(`${this.apiUrl}/${path}`, {
        method,
        headers: { accept: 'application/json', 'content-type': 'application/json', auth: `${this.account.merchantUserId}:${digest}:${time}` },
      }),
    );
  }

  private isRightAmount = (r: Request, payment: PaymentRecord) =>
    Math.round(Number(r.amount) * 100) === Math.round((payment.amount * 100) / 10 ** this.currencyDecimals);

  private save = (ledger: Ledger, payment: PaymentRecord, click: Transaction) => ledger.save(payment.paymentId, { click });

  private reply(answer: Answer, r?: Request, more: object = {}): News {
    const [error, error_note] = ANSWERS[answer];
    const id = Number(r?.click_trans_id);
    const body = { click_trans_id: Number.isSafeInteger(id) ? id : r?.click_trans_id, merchant_trans_id: r?.merchant_trans_id, ...more, error, error_note };
    return { reply: { type: 'application/json; charset=UTF-8', body: JSON.stringify(body) } };
  }
}

export default function create(config: Config, env: NodeJS.ProcessEnv, account?: AccountValues): PaymentProvider {
  const { serviceId, merchantId, merchantUserId, secretKey } = account!;
  return new ClickProvider(
    { serviceId: serviceId!, merchantId: merchantId!, merchantUserId: merchantUserId!, secretKey: secretKey! },
    config.CURRENCY_DECIMALS,
    env.CLICK_API_URL?.replace(/\/+$/, '') || undefined,
  );
}

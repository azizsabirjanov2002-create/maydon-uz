import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { Config } from '../config.js';
import type {
  AccountField,
  AccountValues,
  Checkout,
  Ledger,
  News,
  PaymentProvider,
  PaymentRecord,
} from '../shared/payments.js';

/**
 * Payme (Uzbekistan), through its Merchant API: https://developer.help.paycom.uz
 * Every cashbox has its own ID, key and address for requests, so owners connect theirs.
 * Payme asks before it takes money, and only the seller can give it back, in the Payme cabinet.
 * Written from the documentation. Not tried with a real cashbox yet.
 */
export const manualRefunds = true;

export const accountFields: AccountField[] = [
  { name: 'merchantId', label: { en: 'Cashbox ID', ru: 'ID кассы', uz: 'Kassa ID raqami' }, secret: false },
  { name: 'key', label: { en: 'Cashbox key', ru: 'Ключ кассы', uz: 'Kassa kaliti' }, secret: true },
];

export const guide = {
  en: 'In the Payme Business cabinet, open your cashbox, put the address below into the endpoint and add an account field named "payment".',
  ru: 'В кабинете Payme Business откройте свою кассу, укажите адрес ниже как endpoint и добавьте реквизит с названием «payment».',
  uz: 'Payme Business kabinetida kassangizni oching, quyidagi manzilni endpoint sifatida kiriting va «payment» nomli rekvizit qoʻshing.',
};

/** Payme drops a transaction that was not finished in this time. */
const LIFETIME_MS = 43_200_000;
const TIMED_OUT = 4;

const WAITING = 1;
const DONE = 2;

interface Transaction {
  id: string;
  /** When Payme created it */
  time: number;
  created: number;
  performed: number;
  cancelled: number;
  state: number;
  reason: number | null;
}

const transactionsOf = (p: PaymentRecord) => (p.data as { transactions?: Transaction[] } | null)?.transactions ?? [];

class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
    /** The name of the account field that was wrong */
    readonly data?: string,
  ) {
    super(message);
  }
}
const TEXTS: Record<number, { ru: string; uz: string }> = {
  [-31001]: { ru: 'Неверная сумма', uz: 'Summa notoʻgʻri' },
  [-31003]: { ru: 'Транзакция не найдена', uz: 'Tranzaksiya topilmadi' },
  [-31008]: { ru: 'Невозможно выполнить операцию', uz: 'Amalni bajarib boʻlmaydi' },
  [-31050]: { ru: 'Платёж не найден', uz: 'Toʻlov topilmadi' },
  [-31051]: { ru: 'Эта бронь больше не ждёт оплаты', uz: 'Bu bron endi toʻlov kutmayapti' },
  [-32504]: { ru: 'Недостаточно привилегий', uz: 'Huquqlar yetarli emas' },
};
const wrongAmount = () => new RpcError(-31001, 'Wrong amount');
const noTransaction = () => new RpcError(-31003, 'Transaction not found');
const impossible = () => new RpcError(-31008, 'Cannot do this now');

const Request = z.object({ id: z.unknown(), method: z.string(), params: z.record(z.string(), z.unknown()).default({}) });
const Target = z.object({ amount: z.number(), account: z.object({ payment: z.coerce.string() }) });
const Id = z.object({ id: z.string().min(1).max(100) });
const Create = Target.extend({ id: Id.shape.id, time: z.number() });
const Cancel = Id.extend({ reason: z.number().nullish() });
const Period = z.object({ from: z.number(), to: z.number() });

export class PaymeProvider implements PaymentProvider {
  readonly name = 'payme';
  private readonly login: Buffer;
  /** Payme counts in tiyin, 100 to a sum */
  private readonly tiyin: number;

  constructor(
    private readonly merchantId: string,
    key: string,
    currencyDecimals: number,
    private readonly checkoutUrl = 'https://checkout.paycom.uz',
  ) {
    this.login = Buffer.from(`Basic ${Buffer.from(`Paycom:${key}`).toString('base64')}`);
    this.tiyin = 10 ** (2 - currencyDecimals);
  }

  async createCheckout(c: Checkout) {
    const reference = String(c.paymentId);
    const params = [`m=${this.merchantId}`, `ac.payment=${reference}`, `a=${c.amount * this.tiyin}`, `c=${c.returnUrl}`];
    return { reference, url: `${this.checkoutUrl}/${Buffer.from(params.join(';')).toString('base64')}` };
  }

  /** Every answer is HTTP 200, mistakes included: Payme reads the body. */
  async readWebhook(
    request: { headers: Record<string, string | string[] | undefined>; rawBody: string },
    ledger: Ledger,
  ): Promise<News> {
    let id: unknown = null;
    let news: News = {};
    let body: object;
    try {
      const given = Buffer.from(String(request.headers.authorization ?? ''));
      if (given.length !== this.login.length || !timingSafeEqual(given, this.login)) {
        throw new RpcError(-32504, 'Not allowed');
      }
      const { method, params, ...rest } = this.parse(request.rawBody);
      id = rest.id ?? null;
      const { result, ...happened } = await this.answer(method, params, ledger);
      news = happened;
      body = { result };
    } catch (err) {
      const e = err instanceof z.ZodError ? new RpcError(-32600, 'Wrong request') : err;
      if (!(e instanceof RpcError)) throw e;
      body = { error: { code: e.code, message: { en: e.message, ...TEXTS[e.code] }, data: e.data } };
    }
    return { ...news, reply: { type: 'text/json; charset=UTF-8', body: JSON.stringify({ ...body, id }) } };
  }

  private parse(rawBody: string) {
    let json: unknown;
    try {
      json = JSON.parse(rawBody);
    } catch {
      throw new RpcError(-32700, 'Not JSON');
    }
    return Request.parse(json);
  }

  private async answer(method: string, params: unknown, ledger: Ledger): Promise<News & { result: object }> {
    switch (method) {
      case 'CheckPerformTransaction':
        await this.payable(Target.parse(params), ledger);
        return { result: { allow: true } };

      case 'CreateTransaction': {
        const wanted = Create.parse(params);
        const known = await this.find(wanted.id, ledger);
        if (known) {
          if (known.tx.state !== WAITING) throw impossible();
          if (this.isStale(known.tx)) return this.expire(known, ledger);
          return { result: this.created(known.payment, known.tx) };
        }
        const payment = await this.payable(wanted, ledger);
        const others = transactionsOf(payment);
        // One payment, one transaction at a time
        if (others.some((t) => t.state === WAITING && !this.isStale(t)) || this.isStale(wanted)) throw impossible();
        const tx: Transaction = {
          id: wanted.id, time: wanted.time, created: Date.now(), performed: 0, cancelled: 0, state: WAITING, reason: null,
        };
        await ledger.save(payment.paymentId, { transactions: [...others, tx] });
        return { result: this.created(payment, tx) };
      }

      case 'PerformTransaction': {
        const found = await this.find(Id.parse(params).id, ledger);
        if (!found) throw noTransaction();
        const { payment, tx } = found;
        let status: News['status'];
        if (tx.state === WAITING) {
          if (this.isStale(tx)) return this.expire(found, ledger);
          // The time was given away in the meantime. Refused, so no money is taken.
          if (!payment.payable) throw impossible();
          Object.assign(tx, { state: DONE, performed: Date.now() });
          await ledger.save(payment.paymentId, { transactions: transactionsOf(payment) });
          status = 'PAID';
        } else if (tx.state !== DONE) {
          throw impossible();
        }
        return {
          ...this.news(payment, status),
          result: { transaction: String(payment.paymentId), perform_time: tx.performed, state: tx.state },
        };
      }

      case 'CancelTransaction': {
        const { id, reason } = Cancel.parse(params);
        const found = await this.find(id, ledger);
        if (!found) throw noTransaction();
        const { payment, tx } = found;
        let status: News['status'];
        if (tx.state > 0) {
          status = tx.state === DONE ? 'REFUNDED' : 'FAILED';
          Object.assign(tx, { state: -tx.state, cancelled: Date.now(), reason: reason ?? null });
          await ledger.save(payment.paymentId, { transactions: transactionsOf(payment) });
        }
        return {
          ...this.news(payment, status),
          result: { transaction: String(payment.paymentId), cancel_time: tx.cancelled, state: tx.state },
        };
      }

      case 'CheckTransaction': {
        const found = await this.find(Id.parse(params).id, ledger);
        if (!found) throw noTransaction();
        return { result: this.describe(found.payment, found.tx) };
      }

      case 'GetStatement': {
        const { from, to } = Period.parse(params);
        // A transaction begins a little after its payment, never days later
        const payments = await ledger.list(new Date(from - 86_400_000), new Date(to + 60_000));
        return {
          result: {
            transactions: payments
              .flatMap((p) => transactionsOf(p).map((tx) => ({ p, tx })))
              .filter(({ tx }) => tx.time >= from && tx.time <= to)
              .sort((a, b) => a.tx.time - b.tx.time)
              .map(({ p, tx }) => ({
                id: tx.id,
                time: tx.time,
                amount: p.amount * this.tiyin,
                account: { payment: String(p.paymentId) },
                ...this.describe(p, tx),
              })),
          },
        };
      }

      default:
        throw new RpcError(-32601, 'Unknown method', method.slice(0, 100));
    }
  }

  private news = (payment: PaymentRecord, status: News['status']): News =>
    status ? { reference: String(payment.paymentId), status } : {};

  private isStale = (tx: { time: number }) => Date.now() - tx.time > LIFETIME_MS;

  /** Closes a transaction that Payme has given up. The answer is a refusal, and the closing is kept. */
  private async expire({ payment, tx }: { payment: PaymentRecord; tx: Transaction }, ledger: Ledger): Promise<never> {
    Object.assign(tx, { state: -WAITING, cancelled: Date.now(), reason: TIMED_OUT });
    await ledger.save(payment.paymentId, { transactions: transactionsOf(payment) });
    throw impossible();
  }

  private async payable({ amount, account }: z.infer<typeof Target>, ledger: Ledger) {
    const payment = await ledger.find({ reference: account.payment });
    if (!payment) throw new RpcError(-31050, 'No such payment', 'payment');
    if (amount !== payment.amount * this.tiyin) throw wrongAmount();
    if (!payment.payable) throw new RpcError(-31051, 'This booking does not wait for a payment', 'payment');
    return payment;
  }

  private async find(id: string, ledger: Ledger) {
    const payment = await ledger.find({ data: { transactions: [{ id }] } });
    const tx = payment && transactionsOf(payment).find((t) => t.id === id);
    return tx ? { payment, tx } : null;
  }

  private created = (p: PaymentRecord, tx: Transaction) => ({
    create_time: tx.created, transaction: String(p.paymentId), state: tx.state,
  });

  private describe = (p: PaymentRecord, tx: Transaction) => ({
    create_time: tx.created,
    perform_time: tx.performed,
    cancel_time: tx.cancelled,
    transaction: String(p.paymentId),
    state: tx.state,
    reason: tx.reason,
  });
}

export default function create(config: Config, env: NodeJS.ProcessEnv, account?: AccountValues): PaymentProvider {
  if (config.CURRENCY !== 'UZS' || config.CURRENCY_DECIMALS > 2) throw new Error('Payme takes Uzbek sums: set CURRENCY=UZS');
  // PAYME_CHECKOUT_URL is for the sandbox of Payme
  return new PaymeProvider(account!.merchantId!, account!.key!, config.CURRENCY_DECIMALS, env.PAYME_CHECKOUT_URL || undefined);
}

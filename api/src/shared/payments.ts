import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Config } from '../config.js';
import * as payme from '../providers/payme.js';
import * as test from '../providers/test.js';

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
  /** Where notifications about this payment must go */
  notifyUrl: string;
  expiresAt: Date;
}

/** A payment as a provider sees it. Always one of the account that the notification came for. */
export interface PaymentRecord {
  paymentId: number;
  reference: string | null;
  amount: number;
  status: 'PENDING' | 'PAID' | 'FAILED' | 'REFUND_PENDING' | 'REFUNDED';
  /** The booking still waits for this money */
  payable: boolean;
  /** What the provider saved with the payment */
  data: unknown;
}

/** For services that ask questions before they take the money. Most providers do not need it. */
export interface Ledger {
  /** By reference, or by a part of the saved data. Locks the payment until the answer is sent. */
  find(by: { reference: string } | { data: object }): Promise<PaymentRecord | null>;
  /** Payments with saved data, made in this period */
  list(from: Date, to: Date): Promise<PaymentRecord[]>;
  save(paymentId: number, data: object): Promise<void>;
}

export interface News {
  /** What happened to which payment. Leave both out when nothing did. */
  reference?: string;
  status?: 'PAID' | 'FAILED' | 'REFUNDED';
  /** The answer, where the service expects more than "received" */
  reply?: { type: string; body: string };
}

/** Implement this to take real money, see docs/PAYMENTS.md */
export interface PaymentProvider {
  /** Short and stable: it is stored with every payment. */
  readonly name: string;
  /** Opens a payment. `url` is the page where the player pays. */
  createCheckout(checkout: Checkout): Promise<{ reference: string; url: string }>;
  /** Reads a notification. Must throw when it is not genuine, and return null for news that does not matter. */
  readWebhook(
    request: { headers: Record<string, string | string[] | undefined>; rawBody: string },
    ledger: Ledger,
  ): Promise<News | null>;
  /**
   * Gives the whole amount back. May be called again for the same payment after an error.
   * Left out where only the seller can do it: export `manualRefunds = true` then.
   */
  refund?(payment: { paymentId: number; reference: string; amount: number }): Promise<void>;
  /** Called when an owner connects an account. Throws when the service does not accept it. */
  check?(): Promise<void>;
}

type ByLanguage = Record<string, string>;

/** One thing an owner types in to connect an account. Secret ones are never shown again. */
export interface AccountField {
  name: string;
  label: ByLanguage;
  secret: boolean;
}

/** What an owner typed in, by field name */
export type AccountValues = Record<string, string>;

export interface PaymentModule {
  /** `account` is there when every owner has an account of their own. */
  default: (config: Config, env: NodeJS.ProcessEnv, account?: AccountValues) => PaymentProvider | Promise<PaymentProvider>;
  /** Needed for PAYMENT_ACCOUNTS=owners */
  accountFields?: AccountField[];
  /** What the owner has to do at the service, next to the address for notifications */
  guide?: ByLanguage;
  manualRefunds?: boolean;
}

/** How this installation takes money online. */
export interface PaymentService {
  /** Every owner is paid on an account of their own. Otherwise one account takes everything. */
  perOwner: boolean;
  manualRefunds: boolean;
  accountFields: AccountField[];
  guide: ByLanguage | null;
  open(account?: AccountValues): Promise<PaymentProvider>;
}

const BUILT_IN: Record<string, PaymentModule> = { test, payme };

export function paymentService(config: Config, module: PaymentModule, env: NodeJS.ProcessEnv = process.env): PaymentService {
  const perOwner = config.PAYMENT_ACCOUNTS === 'owners';
  const fail = (why: string) => new Error(`Invalid configuration:\n  PAYMENTS: ${config.PAYMENTS} ${why}`);
  if (typeof module.default !== 'function') throw fail('has no default export that creates a provider');
  if (perOwner && !module.accountFields?.length) throw fail('has no accountFields, so owners cannot connect their accounts');
  if (!perOwner && module.manualRefunds) {
    throw fail('cannot give money back by itself, so it needs PAYMENT_ACCOUNTS=owners');
  }
  return {
    perOwner,
    manualRefunds: module.manualRefunds ?? false,
    accountFields: module.accountFields ?? [],
    guide: module.guide ?? null,
    open: async (account) => module.default(config, env, account),
  };
}

/** PAYMENTS is off, the name of a built-in provider, or the path of a module. */
export async function loadPayments(config: Config): Promise<PaymentService | null> {
  if (config.PAYMENTS === 'off') return null;
  const module =
    BUILT_IN[config.PAYMENTS] ?? ((await import(pathToFileURL(resolve(config.PAYMENTS)).href)) as PaymentModule);
  return paymentService(config, module);
}

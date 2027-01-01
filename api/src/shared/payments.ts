import { basename, extname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Config } from '../config.js';
import * as click from '../providers/click.js';
import * as payme from '../providers/payme.js';
import * as test from '../providers/test.js';
import * as uzum from '../providers/uzum.js';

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

/** Thrown by refund() when the service will not do it, so the seller has to give the money back. */
export class RefundByHand extends Error {
  /** What is looked at, so a module of your own can throw any error that has it */
  readonly byHand = true;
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
   * Left out where only the seller can do it, and throws RefundByHand where it turns out so.
   * Export `manualRefunds = true` in both cases.
   */
  refund?(payment: { paymentId: number; reference: string; amount: number; data: unknown }): Promise<void>;
  /**
   * Asks how a payment ended, in case a notification got lost. Left out where the service
   * repeats its notifications until they arrive.
   */
  ask?(payment: { paymentId: number; reference: string; amount: number }): Promise<'PAID' | 'FAILED' | null>;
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
  /** What the provider calls itself. Needed when it differs from the name of the file. */
  name?: string;
  /** What people call the service */
  title?: string;
  /** Throws when the settings of this installation do not suit the service */
  validate?: (config: Config, env: NodeJS.ProcessEnv) => void;
  /** Needed for PAYMENT_ACCOUNTS=owners */
  accountFields?: AccountField[];
  /** What the owner has to do at the service, next to the address for notifications */
  guide?: ByLanguage;
  /** Some refunds, or all of them, have to be made by the seller */
  manualRefunds?: boolean;
}

/** One service that players can pay through */
export interface PaymentKind {
  name: string;
  title: string;
  accountFields: AccountField[];
  guide: ByLanguage | null;
  open(account?: AccountValues): Promise<PaymentProvider>;
}

/** How this installation takes money online. */
export interface PaymentService {
  /** Every owner is paid on an account of their own. Otherwise one account takes everything. */
  perOwner: boolean;
  /** The services an owner can choose from. Just one where a single account takes everything. */
  kinds: PaymentKind[];
}

const BUILT_IN: Record<string, PaymentModule> = { test, payme, click, uzum };

/** `modules` by the name that the setting PAYMENTS has for them */
export function paymentService(
  config: Config,
  modules: Record<string, PaymentModule>,
  env: NodeJS.ProcessEnv = process.env,
): PaymentService {
  const perOwner = config.PAYMENT_ACCOUNTS === 'owners';
  const invalid = (why: string) => new Error(`Invalid configuration:\n  PAYMENTS: ${why}`);
  const entries = Object.entries(modules);
  if (!perOwner && entries.length > 1) throw invalid('takes one service, or several with PAYMENT_ACCOUNTS=owners');

  const kinds = entries.map(([key, module]): PaymentKind => {
    const fail = (why: string) => invalid(`${key} ${why}`);
    if (typeof module.default !== 'function') throw fail('has no default export that creates a provider');
    if (perOwner && !module.accountFields?.length) throw fail('has no accountFields, so owners cannot connect their accounts');
    if (!perOwner && module.manualRefunds) {
      throw fail('cannot always give money back by itself, so it needs PAYMENT_ACCOUNTS=owners');
    }
    try {
      module.validate?.(config, env);
    } catch (err) {
      throw fail((err as Error).message);
    }
    const name = module.name ?? basename(key, extname(key));
    return {
      name,
      title: module.title ?? name,
      accountFields: module.accountFields ?? [],
      guide: module.guide ?? null,
      async open(account) {
        const provider = await module.default(config, env, account);
        // Accounts are found again by this name
        if (perOwner && provider.name !== name) throw fail(`calls itself ${provider.name}: add export const name = '${provider.name}'`);
        return provider;
      },
    };
  });
  if (new Set(kinds.map((k) => k.name)).size < kinds.length) throw invalid('names the same service twice');
  return { perOwner, kinds };
}

/** PAYMENTS is off, or names built-in providers and paths of modules. */
export async function loadPayments(config: Config): Promise<PaymentService | null> {
  if (config.PAYMENTS.length === 0) return null;
  const modules: Record<string, PaymentModule> = {};
  for (const key of config.PAYMENTS) {
    modules[key] = BUILT_IN[key] ?? ((await import(pathToFileURL(resolve(key)).href)) as PaymentModule);
  }
  return paymentService(config, modules);
}

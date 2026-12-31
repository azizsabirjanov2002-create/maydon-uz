import { en, type Texts } from './en';
import { ru } from './ru';
import { uz } from './uz';

export interface Locale {
  /** Shown in the language menu */
  label: string;
  /** What Intl uses for numbers and dates */
  intl: string;
  /** Where people write another name than the symbol Intl knows */
  currencyNames?: Record<string, string>;
  /** Only for languages whose dates browsers do not know */
  date?: (at: Date, options: Intl.DateTimeFormatOptions) => string;
  text: Texts;
}

/** To add a language, copy en.ts, translate it and list it here. */
export const LOCALES: Record<string, Locale> = { en, ru, uz };

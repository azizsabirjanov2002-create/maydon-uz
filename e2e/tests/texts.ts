import { en } from '../../web/src/locales/en.ts';
import { ru } from '../../web/src/locales/ru.ts';
import { uz } from '../../web/src/locales/uz.ts';

/** The texts of the web app, so a changed word does not break a test. */
export const textsOf = (lang: 'en' | 'ru' | 'uz') => ({ en, ru, uz })[lang].text;

/**
 * Texts the API sends by SMS. Add a language by adding an entry: a missing one
 * falls back to English. Keep them short, long ones cost two messages.
 */
interface Messages {
  code: (code: string) => string;
  reminder: (b: { venue: string; field: string; time: string; today: boolean }) => string;
}

const MESSAGES: Record<string, Messages> = {
  en: {
    code: (code) => `${code} is your confirmation code. Do not share it.`,
    reminder: (b) => `Your game is ${b.today ? 'today' : 'tomorrow'} at ${b.time}: ${b.venue}, ${b.field}.`,
  },
  ru: {
    code: (code) => `${code}: ваш код подтверждения. Никому его не сообщайте.`,
    reminder: (b) => `Ваша игра ${b.today ? 'сегодня' : 'завтра'} в ${b.time}: ${b.venue}, ${b.field}.`,
  },
  uz: {
    code: (code) => `${code}: tasdiqlash kodingiz. Uni hech kimga aytmang.`,
    reminder: (b) => `Oʻyiningiz ${b.today ? 'bugun' : 'ertaga'} soat ${b.time} da: ${b.venue}, ${b.field}.`,
  },
};

export const messagesIn = (language: string | null | undefined): Messages => MESSAGES[language ?? ''] ?? MESSAGES.en!;

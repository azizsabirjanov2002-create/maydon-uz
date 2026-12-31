import { parsePhoneNumberFromString } from 'libphonenumber-js';

/** "+998901234567" reads easier as "+998 90 123 45 67", each country in its own way. */
export const showPhone = (phone: string) => parsePhoneNumberFromString(phone)?.formatInternational() ?? phone;

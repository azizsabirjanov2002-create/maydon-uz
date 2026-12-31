/** "+998901234567" reads easier as "+998 90 123 45 67". Other countries stay as they are. */
export const showPhone = (phone: string) => phone.replace(/^\+998(\d\d)(\d{3})(\d\d)(\d\d)$/, '+998 $1 $2 $3 $4');

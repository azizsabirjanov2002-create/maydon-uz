export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    /** Anything the caller needs to act on it */
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const Errors = {
  notFound: (what: string) => new AppError(404, 'NOT_FOUND', `${what} not found`),
  conflict: (message: string) => new AppError(409, 'CONFLICT', message),
  forbidden: (message = 'Access denied') => new AppError(403, 'FORBIDDEN', message),
  unauthorized: (message = 'Authentication required') => new AppError(401, 'UNAUTHORIZED', message),
  badRequest: (message: string) => new AppError(400, 'BAD_REQUEST', message),

  phoneNotVerified: () => new AppError(403, 'PHONE_NOT_VERIFIED', 'Confirm your phone number before booking'),
  codeInvalid: () => new AppError(400, 'CODE_INVALID', 'The code is wrong or has expired'),
  codeCooldown: () => new AppError(429, 'CODE_COOLDOWN', 'Wait a minute before asking for another code'),
  codeLimit: () => new AppError(429, 'CODE_LIMIT', 'Too many codes requested today'),
  smsFailed: () => new AppError(502, 'SMS_FAILED', 'The code could not be sent, try again later'),

  slotTaken: () => new AppError(409, 'SLOT_TAKEN', 'This time is already booked'),
  outsideSchedule: () => new AppError(422, 'SLOT_OUTSIDE_SCHEDULE', 'The field is closed at this time'),
  blackout: () => new AppError(422, 'SLOT_BLACKOUT', 'The field is unavailable at this time'),
  tooSoon: (minutes: number) =>
    new AppError(422, 'BOOKING_TOO_SOON', `Bookings must start at least ${minutes} minutes from now`),
  tooFar: (days: number) =>
    new AppError(422, 'BOOKING_TOO_FAR', `This field can be booked up to ${days} days ahead`),
  tooLong: (hours: number) =>
    new AppError(422, 'BOOKING_TOO_LONG', `This field can be booked for up to ${hours} hours`),
  bookingLimit: (max: number) =>
    new AppError(409, 'BOOKING_LIMIT', `You can have up to ${max} active bookings`),
  paymentUnavailable: () => new AppError(502, 'PAYMENT_UNAVAILABLE', 'The payment could not be opened, try again later'),
  accountRefused: () =>
    new AppError(422, 'PAYMENT_ACCOUNT_REFUSED', 'The payment service does not accept this account, check what you typed'),
  passwordWrong: () => new AppError(403, 'PASSWORD_WRONG', 'The password is wrong'),
  seriesConflict: (dates: string[]) =>
    new AppError(409, 'SERIES_CONFLICT', 'Some of these days are not free', { dates }),
  cancelNotAllowed: () =>
    new AppError(409, 'CANCEL_NOT_ALLOWED', 'Only an upcoming confirmed booking can be cancelled'),
};

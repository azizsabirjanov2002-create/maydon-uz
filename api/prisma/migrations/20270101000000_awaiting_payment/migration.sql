-- On its own, because PostgreSQL does not let one transaction add an enum value and use it.
ALTER TYPE "BookingStatus" ADD VALUE 'AWAITING_PAYMENT' BEFORE 'CONFIRMED';

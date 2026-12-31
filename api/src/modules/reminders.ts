import type { FastifyBaseLogger } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import type { Config } from '../config.js';
import { messagesIn } from '../shared/messages.js';
import type { SmsProvider } from '../shared/sms.js';
import { addDays, formatDate, formatTime, minutesUntil, toDbDate, toLocal } from '../shared/time.js';

/** Reminds players of games that start within REMINDER_HOURS. Safe to run on several servers at once. */
export async function sendReminders(
  prisma: PrismaClient,
  config: Config,
  sms: SmsProvider,
  log: FastifyBaseLogger,
): Promise<number> {
  if (config.REMINDER_HOURS === 0) return 0;
  const ahead = config.REMINDER_HOURS * 60;
  const now = toLocal(new Date(), config.TIMEZONE);
  const rows = await prisma.booking.findMany({
    where: {
      status: 'CONFIRMED',
      reminderSentAt: null,
      userId: { not: null },
      date: { gte: toDbDate(now.date), lte: toDbDate(addDays(now.date, Math.ceil(config.REMINDER_HOURS / 24))) },
    },
    include: { user: true, field: { include: { venue: true } } },
  });
  let sent = 0;
  for (const b of rows) {
    const start = { date: formatDate(b.date), minutes: b.startMinute };
    const lead = minutesUntil(now, start);
    if (lead <= 0 || lead > ahead) continue;
    // Whoever booked at the last moment remembers it.
    if (minutesUntil(toLocal(b.createdAt, config.TIMEZONE), start) <= ahead) continue;

    // Claimed before sending, so two servers never both send.
    const claim = { id: b.id, reminderSentAt: null, status: 'CONFIRMED' as const };
    const claimed = await prisma.booking.updateMany({ where: claim, data: { reminderSentAt: new Date() } });
    if (claimed.count === 0) continue;
    try {
      await sms.send({
        to: b.user!.phone,
        text: messagesIn(b.user!.language ?? config.LANGUAGES[0]).reminder({
          venue: b.field.venue.name,
          field: b.field.name,
          time: formatTime(b.startMinute),
          today: start.date === now.date,
        }),
      });
      sent++;
    } catch (err) {
      log.error({ err, bookingId: b.id }, 'reminder was not sent, will try again');
      await prisma.booking.update({ where: { id: b.id }, data: { reminderSentAt: null } });
    }
  }
  return sent;
}

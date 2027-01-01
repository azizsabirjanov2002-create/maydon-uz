import 'dotenv/config';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { forgetKeys } from './modules/accounts.js';
import { completePastBookings } from './modules/bookings.js';
import { writeBills } from './modules/fees.js';
import { askAboutPayments, releaseUnpaid, sendRefunds } from './modules/payments.js';
import { sendReminders } from './modules/reminders.js';

const SWEEP_EVERY_MS = 60_000;

async function main() {
  const config = loadConfig();
  const app = await buildApp(config);

  const { payments, sms } = app.context;
  const chores: Record<string, () => Promise<number>> = {
    'lost payment news found': () => askAboutPayments(app.prisma, config, payments, app.log),
    'unpaid bookings released': () => releaseUnpaid(app.prisma),
    'refunds made': () => sendRefunds(app.prisma, config, payments, app.log),
    'old payment keys erased': () => forgetKeys(app.prisma),
    'past bookings completed': () => completePastBookings(app.prisma, config.TIMEZONE),
    'bills written': () => writeBills(app.prisma, config),
    'reminders sent': () => sendReminders(app.prisma, config, sms, app.log),
  };
  let busy = false;
  const sweep = async () => {
    if (busy) return; // a slow gateway must not pile up runs
    busy = true;
    for (const [what, chore] of Object.entries(chores)) {
      try {
        const count = await chore();
        if (count > 0) app.log.info({ count }, what);
      } catch (err) {
        app.log.error({ err }, `not done: ${what}`);
      }
    }
    busy = false;
  };
  const timer = setInterval(sweep, SWEEP_EVERY_MS);
  void sweep();

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      clearInterval(timer);
      void app.close().then(() => process.exit(0));
    });
  }
  await app.listen({ host: config.HOST, port: config.PORT });
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

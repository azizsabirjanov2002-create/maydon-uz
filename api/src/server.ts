import 'dotenv/config';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { completePastBookings } from './modules/bookings.js';

const SWEEP_EVERY_MS = 5 * 60_000;

async function main() {
  const config = loadConfig();
  const app = await buildApp(config);

  const sweep = async () => {
    try {
      const count = await completePastBookings(app.prisma, config.TIMEZONE);
      if (count > 0) app.log.info({ count }, 'past bookings completed');
    } catch (err) {
      app.log.error({ err }, 'could not complete past bookings');
    }
  };
  const timer = setInterval(sweep, SWEEP_EVERY_MS);
  await sweep();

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

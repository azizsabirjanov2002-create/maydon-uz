import { randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import 'dotenv/config';
import { getCountryCallingCode } from 'libphonenumber-js';
import { loadConfig } from '../src/config.js';
import { seal } from '../src/modules/accounts.js';
import { Password, phone as phoneIn } from '../src/shared/validation.js';

const config = loadConfig();
const prisma = new PrismaClient();

const SPORTS: Record<string, Record<string, string>> = {
  football: { en: 'Football', ru: 'Футбол', uz: 'Futbol' },
  basketball: { en: 'Basketball', ru: 'Баскетбол', uz: 'Basketbol' },
  volleyball: { en: 'Volleyball', ru: 'Волейбол', uz: 'Voleybol' },
  tennis: { en: 'Tennis', ru: 'Теннис', uz: 'Tennis' },
  padel: { en: 'Padel', ru: 'Падел', uz: 'Padel' },
  badminton: { en: 'Badminton', ru: 'Бадминтон', uz: 'Badminton' },
  'table-tennis': { en: 'Table tennis', ru: 'Настольный теннис', uz: 'Stol tennisi' },
};

async function seedAdmin() {
  const { ADMIN_PHONE, ADMIN_PASSWORD } = process.env;
  if (!ADMIN_PHONE || !ADMIN_PASSWORD) {
    console.log('Admin: skipped. Set ADMIN_PHONE and ADMIN_PASSWORD to create one.');
    return;
  }
  const phone = phoneIn(config.COUNTRY).parse(ADMIN_PHONE);
  const password = Password.min(12).parse(ADMIN_PASSWORD);
  if (await prisma.admin.findUnique({ where: { phone } })) {
    console.log('Admin: already exists, left as is.');
    return;
  }
  await prisma.admin.create({ data: { phone, passwordHash: await bcrypt.hash(password, 12) } });
  console.log(`Admin: created ${phone}`);
}

async function seedDemo() {
  const DEMO_CITY = process.env.DEMO_CITY || 'Demo City';
  if (process.env.SEED_DEMO !== 'true') return;
  if (config.NODE_ENV === 'production') throw new Error('SEED_DEMO is not allowed in production');
  const phone = `+${config.COUNTRY ? getCountryCallingCode(config.COUNTRY) : '1'}900000001`;
  if (await prisma.owner.findUnique({ where: { phone } })) {
    console.log('Demo: already exists, left as is.');
    return;
  }
  const password = randomBytes(9).toString('base64url');
  const sport = async (slug: string) => (await prisma.sportCategory.findUniqueOrThrow({ where: { slug } })).id;
  // A believable price in any currency: 20 "units" an hour, a unit being what a coffee costs or so
  const unit = { UZS: 10_000, KZT: 600, RUB: 150, KGS: 120, JPY: 200, INR: 80, UAH: 60, TRY: 50 }[config.CURRENCY] ?? 2;
  const price = (units: number) => Math.round(units * unit * 10 ** config.CURRENCY_DECIMALS);
  const { lat, lng } = config.MAP_CENTER;
  const week = (openMinute: number, closeMinute: number) => ({
    create: Array.from({ length: 7 }, (_, dayOfWeek) => ({ dayOfWeek, openMinute, closeMinute })),
  });
  const owner = await prisma.owner.create({
    data: {
      fullName: 'Demo Owner',
      phone,
      passwordHash: await bcrypt.hash(password, 12),
      venues: {
        create: [
          {
            name: 'Central Arena',
            description: 'Two artificial pitches and a hall. Demo data, not a real venue.',
            address: 'Demo street 1',
            city: DEMO_CITY,
            lat,
            lng,
            status: 'APPROVED',
            isActive: true,
            fields: {
              create: [
                { name: 'Pitch 1', pricePerHour: price(20), coverageType: 'ARTIFICIAL', hasLighting: true, hasShower: true, hasParking: true, sportCategoryId: await sport('football'), schedules: week(480, 1380), priceRules: [{ days: [0, 1, 2, 3, 4, 5, 6], from: 1080, to: 1380, pricePerHour: price(25) }] },
                { name: 'Pitch 2', pricePerHour: price(16), coverageType: 'ARTIFICIAL', hasLighting: true, hasParking: true, sportCategoryId: await sport('football'), schedules: week(480, 1380) },
                { name: 'Hall', pricePerHour: price(15), coverageType: 'PARQUET', hasLighting: true, hasLockerRoom: true, hasShower: true, sportCategoryId: await sport('basketball'), schedules: week(540, 1320) },
              ],
            },
          },
          {
            name: 'Park Courts',
            description: 'Open-air courts near the park. Demo data, not a real venue.',
            address: 'Demo street 24',
            city: DEMO_CITY,
            lat: lat + 0.0155,
            lng: lng + 0.0145,
            status: 'APPROVED',
            isActive: true,
            fields: {
              create: [
                { name: 'Court A', pricePerHour: price(12), coverageType: 'CONCRETE', hasLighting: true, sportCategoryId: await sport('tennis'), schedules: week(420, 1260) },
                { name: 'Mini pitch', pricePerHour: price(11), coverageType: 'GRASS', sportCategoryId: await sport('football'), schedules: week(480, 1260) },
                { name: 'Beach court', pricePerHour: price(9), coverageType: 'SAND', sportCategoryId: await sport('volleyball'), schedules: week(480, 1260) },
              ],
            },
          },
        ],
      },
    },
  });
  if (config.PAYMENTS.includes('test') && config.PAYMENT_ACCOUNTS === 'owners') {
    const row = { ownerId: owner.id, token: randomBytes(24).toString('hex') };
    await prisma.paymentAccount.create({
      data: { ...row, provider: 'test', details: { shop: 'demo' }, sealed: seal(config, row, { key: 'demo' }) },
    });
  }
  console.log(`Demo: owner ${phone}, password ${password} (shown once)`);
}

async function main() {
  for (const [i, [slug, names]] of Object.entries(SPORTS).entries()) {
    await prisma.sportCategory.upsert({ where: { slug }, create: { slug, names, sortOrder: i }, update: {} });
  }
  console.log(`Sports: ${Object.keys(SPORTS).length} ready`);
  await seedAdmin();
  await seedDemo();
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

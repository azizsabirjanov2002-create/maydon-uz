import type { Locale } from './index';

const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
const DAYS = ['yakshanba', 'dushanba', 'seshanba', 'chorshanba', 'payshanba', 'juma', 'shanba'];
const SHORT_DAYS = ['ya', 'du', 'se', 'cho', 'pa', 'ju', 'sha'];

export const uz: Locale = {
  label: 'Oʻz',
  // Uzbek writes numbers the way Russian does
  intl: 'ru-RU',
  currencyNames: { UZS: 'soʻm' },
  // Browsers often lack Uzbek dates: Chrome shows "M12 31"
  date: (at, { weekday, day, year }) => {
    const month = MONTHS[at.getUTCMonth()]!;
    if (!day) return year ? `${at.getUTCFullYear()}-yil ${month}` : month;
    const text = `${year ? `${at.getUTCFullYear()}-yil ` : ''}${at.getUTCDate()}-${month}`;
    if (!weekday) return text;
    return `${(weekday === 'short' ? SHORT_DAYS : DAYS)[at.getUTCDay()]}, ${text}`;
  },
  text: {
    find: 'Maydon topish', myBookings: 'Bronlarim', signIn: 'Kirish', signOut: 'Chiqish',
    ownerDay: 'Jadval', ownerVenues: 'Maydonlar', moderation: 'Moderatsiya',
    where: 'Qayerda', nearMe: 'Yonimda', geoDenied: 'Brauzer joylashuvga ruxsat bermadi. Shaharni tanlang.',
    sport: 'Sport', when: 'Qachon', duration: 'Qancha oʻynaymiz', today: 'Bugun',
    hour1: '1 soat', hour15: '1,5 soat', hour2: '2 soat', hour3: '3 soat',
    sortBy: 'Tartib', sortDistance: 'Yaqinroq', sortPrice: 'Arzonroq', sortEarliest: 'Ertaroq',
    list: 'Roʻyxat', map: 'Xarita', found: 'Boʻsh', nothingTitle: 'Bu vaqtga boʻsh maydon yoʻq',
    nothingText: 'Boshqa kun, qisqaroq vaqt yoki boshqa shaharni tanlab koʻring.', nextDay: 'Keyingi kunni koʻrish',
    perHour: 'soatiga', km: 'km', more: 'yana',
    back: 'Orqaga', fields: 'Maydon va kortlar', freeTime: 'Boʻsh vaqt', morning: 'Ertalab', afternoon: 'Kunduzi', evening: 'Kechqurun',
    noSlots: 'Bu kunga boʻsh vaqt yoʻq.', closedDay: 'Bu kuni maydon yopiq.',
    pickTime: 'Vaqtni tanlang', book: 'Band qilish', booking: 'Band qilinmoqda…', payOnSite: 'Toʻlov joyida',
    cancelRule: 'Bekor qilsangiz, {n} soat oldin ayting.', signInToBook: 'Kirish va band qilish',
    confirmTitle: 'Bronni tekshiring', confirmButton: 'Tasdiqlash', bookedTitle: 'Band qilindi', bookedText: 'Maydonda shu bronni koʻrsating.',
    addToCalendar: 'Taqvimga', showAll: 'Barcha bronlarim', notes: 'Maydon uchun izoh', optional: 'ixtiyoriy',
    light: 'Yoritish', locker: 'Kiyinish xonasi', shower: 'Dush', parking: 'Avtoturargoh',
    GRASS: 'Oʻt', ARTIFICIAL: 'Sunʼiy oʻt', PARQUET: 'Parket', CONCRETE: 'Qattiq qoplama', SAND: 'Qum', OTHER: 'Boshqa',
    signInTitle: 'Kirish', registerTitle: 'Roʻyxatdan oʻtish', iPlay: 'Men oʻynayman', iOwn: 'Maydonim bor', admin: 'Moderator',
    phone: 'Telefon', phoneHint: 'Davlat kodini ham yozing', phoneHintLocal: '{code} bilan yoki usiz', password: 'Parol', passwordHint: 'Kamida 8 belgi', name: 'Ism va familiya',
    register: 'Akkaunt ochish', noAccount: 'Akkaunt yoʻqmi?', haveAccount: 'Akkaunt bormi?',
    verifyTitle: 'Telefonni tasdiqlang', verifyText: '{phone} raqamiga 6 xonali kod yubordik.', code: 'SMS kod', confirm: 'Tasdiqlash',
    resend: 'Qayta yuborish', resendIn: '{n} soniyadan keyin', sendCode: 'Kod yuborish',
    upcoming: 'Kelgusi', past: 'Oʻtgan', noBookings: 'Hali bron yoʻq', noBookingsText: 'Maydon toping va vaqtni tanlang.',
    cancelBooking: 'Bronni bekor qilish', cancelQuestion: 'Bron bekor qilinsinmi?', keep: 'Qoldirish',
    lateCancel: 'Oʻyingacha {n} soatdan kam qoldi. Maydon oldinroq aytishni soʻragan.',
    CONFIRMED: 'Tasdiqlangan', CANCELLED: 'Bekor qilingan', COMPLETED: 'Oʻtdi', NO_SHOW: 'Kelmadi',
    todayIncome: 'Kunlik summa', bookings: 'Bronlar', free: 'boʻsh', byPhone: 'Telefon orqali', online: 'Onlayn',
    newBooking: 'Yangi bron', closeTime: 'Vaqtni yopish', guestName: 'Mehmon ismi', guestPhone: 'Mehmon telefoni', reason: 'Sabab', start: 'Boshlanishi', save: 'Saqlash', saved: 'Saqlandi',
    noShow: 'Kelmadi', reopen: 'Vaqtni ochish', closed: 'Yopiq', call: 'Qoʻngʻiroq', close: 'Yopish', dayOff: 'Dam olish',
    tapFree: 'Mehmonni yozish yoki vaqtni yopish uchun boʻsh vaqtni bosing.',
    addVenue: 'Maydon qoʻshish', noVenues: 'Birinchi maydonni qoʻshing', noVenuesText: 'Uni tasvirlang, maydonlar va ish vaqtini qoʻshing, soʻng tekshiruvga yuboring.',
    venueInfo: 'Maydon haqida', venueName: 'Nomi', about: 'Tavsif', address: 'Manzil', city: 'Shahar', location: 'Xaritadagi nuqta', locationHint: 'Xaritani bosing yoki belgini suring.',
    photos: 'Rasmlar', photosHint: 'Har qatorda bitta havola', create: 'Yaratish', editWarning: 'Oʻzgartirsangiz, maydon tekshiruvga ketadi va vaqtincha qidiruvda koʻrinmaydi.',
    addField: 'Maydon qoʻshish', fieldName: 'Maydon nomi', price: 'Soatlik narx', buffer: 'Oʻyinlar orasidagi tanaffus, daq', maxHours: 'Koʻpi bilan, soat', horizon: 'Oldindan bron, kun', surface: 'Qoplama', policy: 'Eʼtirozsiz bekor qilish',
    SOFT: '1 soat oldin', STANDARD: '3 soat oldin', STRICT: '24 soat oldin', hours: 'Ish vaqti', copyToAll: 'Hamma kun dushanbadek', visible: 'Bron qabul qiladi', noHours: 'Ish vaqti kiritilmagan',
    submit: 'Tekshiruvga yuborish', submitHint: 'Ish vaqti bor kamida bitta maydon kerak.', submitted: 'Maydon tekshiruvda. Moderator tasdiqlagach, qidiruvda paydo boʻladi.',
    DRAFT: 'Qoralama', SUBMITTED: 'Tekshiruvda', UNDER_REVIEW: 'Tekshiruvda', APPROVED: 'Qidiruvda', REJECTED: 'Rad etilgan', NEEDS_REVISION: 'Tuzatish kerak', hidden: 'Moderator yashirgan', moderatorNote: 'Moderator izohi',
    queueEmpty: 'Barcha maydonlar tekshirilgan', approve: 'Tasdiqlash', reject: 'Rad etish', askChanges: 'Tuzatish soʻrash', noteForOwner: 'Egasi uchun izoh',
    players: 'Oʻyinchilar', owners: 'Egalar', venuesLive: 'Qidiruvdagi maydonlar', bookingsToday: 'Bugungi bronlar',
    payAtVenue: 'Joyida toʻlash', payment: 'Toʻlov', payOnline: 'Onlayn toʻlash', payFull: 'Hozir {sum}', payDeposit: 'Hozir {sum}, qolgani joyida',
    holdNote: 'Toʻlaguningizcha vaqtni {n} daqiqa ushlab turamiz.', noRefund: 'Keyinroq bekor qilsangiz, onlayn toʻlov qaytarilmaydi.', noRefundNow: 'Onlayn toʻlov qaytarilmaydi.', toPayment: 'Toʻlovga oʻtish', payNow: '{sum} toʻlash',
    AWAITING_PAYMENT: 'Toʻlov kutilmoqda', paid: '{sum} toʻlangan', refunded: '{sum} qaytarildi', checkingPayment: 'Toʻlov xizmati tasdigʻini kutyapmiz. Odatda bir necha soniya ketadi.',
    testPayTitle: 'Sinov toʻlovi', testPayText: 'Bu sahifa haqiqiy toʻlov xizmati oʻrnida turibdi. Pul yechilmaydi.', testDecline: 'Rad etish', declined: 'Toʻlov oʻtmadi. Vaqt hali sizda, qayta urinib koʻring.',
    fromPrice: '{sum} dan', mapCenter: 'Xarita markazi', every: 'Takrorlash', once: 'Bir marta', weeklyUntil: 'Har hafta, {date} gacha', weekly: 'Har hafta', takenDays: 'Band kunlar: {dates}.', bookOthers: 'Qolgan kunlarni yozish',
    cancelFollowing: 'Shu va keyingi hammasini bekor qilish', prices: 'Vaqtga qarab narx', pricesHint: 'Masalan, kechqurun va dam olish kunlari. Qolgan vaqt odatdagi narxda.', addPrice: 'Narx qoʻshish', remove: 'Olib tashlash', fromTime: 'Dan', toTime: 'Gacha', daysLabel: 'Kunlar',
    payments: 'Toʻlov', payAccount: 'Sizning kassangiz', payConnect: 'Ulash', payConnected: 'Kassa ulangan',
    payConnectText: 'Toʻlov xizmatidagi oʻz kassangizni ulang, shunda oʻyinchilar sizga onlayn toʻlay oladi. Pul toʻgʻridan-toʻgʻri sizga tushadi. Ungacha ular joyida toʻlaydi.', payConnectedText: 'Oʻyinchilar sizga onlayn toʻlay oladi. Pul toʻgʻridan-toʻgʻri kassangizga tushadi.', payConnectedOn: 'Ulangan sana', payReplace: 'Kassani almashtirish',
    payReplaceText: 'Yangi bronlar yangi kassaga toʻlanadi. Toʻlab boʻlingan oʻyinlar uchun pul eski kassadan qaytariladi.', payDisconnect: 'Uzish', payDisconnectText: 'Yangi bronlar joyida toʻlanadi. Pul qaytarish kerak boʻlib qolsa, deb kalitni toʻlangan oʻyinlar tugaguncha saqlaymiz, keyin oʻchiramiz.', keyHidden: 'Saqlangan va yashirilgan',
    keyHint: 'Kalitni shifrlaymiz va boshqa koʻrsatmaymiz.', yourPassword: 'Bu saytdagi parolingiz', yourPasswordHint: 'Pulingizni boshqa birov oʻz kassasiga yoʻnaltira olmasligi uchun.', notifyAddress: 'Xabarnomalar manzili',
    copy: 'Nusxa olish', copied: 'Nusxa olindi', toRefund: 'Oʻyinchilarga qaytarish', toRefundText: 'Bu bronlar oʻz vaqtida bekor qilingan. Pulni toʻlov xizmatingizda qaytaring.',
    refundDone: 'Qaytarildi', refundDue: '{sum} qaytariladi',
    payService: 'Toʻlov xizmati', payServiceGone: 'Sayt siz ulagan xizmat bilan endi ishlamaydi. Boshqasini ulaguningizcha oʻyinchilar joyida toʻlaydi.',
    bills: 'Hisoblar', feeTitle: 'Xizmat haqi', feeMonthly: 'har bir maydon uchun oyiga {sum}', feePercent: 'oʻyinchilar shu yerda band qilib oʻynagan oʻyinlarning {n}%', feeFree: 'Hozir xizmat siz uchun bepul.', feeFrom: 'Birinchi pullik oy: {month}', feeOwnerText: 'Hisob har oy tugagach yoziladi. Oʻyinchilarning puli sizga toʻliq tushadi, xizmat haqi unga kirmaydi.', feeHowToPay: 'Qanday toʻlash kerak',
    billVenues: 'Maydonlar: {n}', billGames: 'Oʻyinlar: {n}, {sum}', billOpen: 'Toʻlash kerak', billPaid: 'Toʻlangan', billCancelled: 'Hisobdan chiqarilgan', noBills: 'Hozircha hisoblar yoʻq',
    feeAdminText: 'Egalar sozlamalarda koʻrsatilganidek toʻlaydi. Pul kelgach, hisobni belgilang.', openBills: 'Toʻlov kutilmoqda', noOpenBills: 'Toʻlanmagan hisob yoʻq', markPaid: 'Pul keldi', writeOff: 'Hisobdan chiqarish', billSure: 'Buni ortga qaytarib boʻlmaydi.', feeOwners: 'Kim toʻlaydi', feeFreeShort: 'Bepul', feeStart: 'Pullik qilish', feeStartText: 'Hozir yoqilsa, birinchi pullik oy: {month}', feeStop: 'Bepul qilish',
    loading: 'Yuklanmoqda…', retry: 'Qayta urinish', wrongRole: 'Bu boʻlim boshqa turdagi akkaunt uchun.', notFound: 'Sahifa topilmadi',
    days: ['Du', 'Se', 'Cho', 'Pa', 'Ju', 'Sha', 'Ya'],
    errors: {
      NETWORK: 'Server bilan aloqa yoʻq. Internetni tekshirib, qayta urining.', INTERNAL: 'Bizda nosozlik. Birozdan keyin urinib koʻring.', VALIDATION: 'Belgilangan maydonlarni tekshiring.',
      UNAUTHORIZED: 'Telefon yoki parol notoʻgʻri.', FORBIDDEN: 'Ruxsat yoʻq.', NOT_FOUND: 'Topilmadi. Balki oʻchirilgan.', CONFLICT: 'Allaqachon bajarilgan yoki mavjud.', BAD_REQUEST: 'Bunday qilib boʻlmaydi.', RATE_LIMIT: 'Urinishlar juda koʻp. Bir daqiqa kuting.',
      SLOT_TAKEN: 'Bu vaqt hozirgina band boʻldi. Boshqasini tanlang.', SLOT_OUTSIDE_SCHEDULE: 'Bu vaqtda maydon yopiq.', SLOT_BLACKOUT: 'Bu vaqtda maydon yopiq.', BOOKING_TOO_SOON: 'Boshlanishiga oz qoldi. Keyinroq vaqtni tanlang.', BOOKING_TOO_FAR: 'Bunchalik oldindan band qilib boʻlmaydi.', BOOKING_TOO_LONG: 'Bu maydon uchun juda uzoq.', BOOKING_LIMIT: 'Faol bronlar soni toʻlgan. Yangisi uchun bittasini bekor qiling.', PHONE_NOT_VERIFIED: 'Avval telefonni tasdiqlang.', CANCEL_NOT_ALLOWED: 'Bu bronni endi bekor qilib boʻlmaydi.',
      PAYMENT_UNAVAILABLE: 'Toʻlov xizmati javob bermayapti. Qayta urining yoki joyida toʻlang.', SERIES_CONFLICT: 'Bu kunlarning bir qismi band.',
      PASSWORD_WRONG: 'Parol notoʻgʻri.', PAYMENT_ACCOUNT_REFUSED: 'Toʻlov xizmati bu maʼlumotlarni qabul qilmadi. Kiritganingizni tekshiring.',
      CODE_INVALID: 'Kod notoʻgʻri yoki eskirgan.', CODE_COOLDOWN: 'Yangi kodni bir daqiqadan keyin soʻrang.', CODE_LIMIT: 'Bugunga kodlar tugadi. Ertaga urinib koʻring.', SMS_FAILED: 'SMS ketmadi. Yana urinib koʻring.', REGISTERED: 'Bu raqam roʻyxatdan oʻtgan. Kiring.',
    },
  },
};

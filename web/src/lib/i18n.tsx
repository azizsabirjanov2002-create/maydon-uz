'use client';

import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import type { Sport } from './types';

const ru = {
  brandLine: 'Бронь спортивных площадок',
  find: 'Найти площадку', myBookings: 'Мои брони', signIn: 'Войти', signOut: 'Выйти',
  ownerDay: 'Расписание', ownerVenues: 'Площадки', moderation: 'Модерация', forOwners: 'Владельцам',
  where: 'Где', nearMe: 'Рядом со мной', geoDenied: 'Браузер не дал доступ к геопозиции. Выберите город.',
  sport: 'Спорт', when: 'Когда', duration: 'Сколько играем', today: 'Сегодня', tomorrow: 'Завтра',
  hour1: '1 час', hour15: '1,5 часа', hour2: '2 часа', hour3: '3 часа',
  sortBy: 'Порядок', sortDistance: 'Ближе', sortPrice: 'Дешевле', sortEarliest: 'Раньше',
  list: 'Список', map: 'Карта', found: 'Свободно', nothingTitle: 'На это время свободных площадок нет',
  nothingText: 'Попробуйте другой день, меньше времени или другой город.', nextDay: 'Посмотреть следующий день',
  from: 'от', perHour: 'за час', currency: 'сум', km: 'км', more: 'ещё',
  back: 'Назад', fields: 'Поля и корты', freeTime: 'Свободное время', morning: 'Утро', afternoon: 'День', evening: 'Вечер',
  noSlots: 'На этот день свободного времени нет.', closedDay: 'В этот день площадка закрыта.',
  pickTime: 'Выберите время', book: 'Забронировать', booking: 'Бронируем…', payOnSite: 'Оплата на месте',
  cancelRule: 'Предупредите об отмене за {n} ч.', signInToBook: 'Войти и забронировать',
  confirmTitle: 'Проверьте бронь', confirmButton: 'Подтвердить', bookedTitle: 'Забронировано', bookedText: 'Покажите эту бронь на площадке.',
  addToCalendar: 'В календарь', showAll: 'Все мои брони', done: 'Готово', notes: 'Комментарий для площадки', optional: 'необязательно',
  light: 'Освещение', locker: 'Раздевалка', shower: 'Душ', parking: 'Парковка',
  GRASS: 'Трава', ARTIFICIAL: 'Искусственная трава', PARQUET: 'Паркет', CONCRETE: 'Твёрдое покрытие', SAND: 'Песок', OTHER: 'Другое',
  signInTitle: 'Вход', registerTitle: 'Регистрация', iPlay: 'Я играю', iOwn: 'У меня площадка', admin: 'Модератор',
  phone: 'Телефон', phoneHint: 'С кодом страны, например +998 90 123 45 67', password: 'Пароль', passwordHint: 'Не короче 8 символов', name: 'Имя и фамилия',
  register: 'Создать аккаунт', noAccount: 'Нет аккаунта?', haveAccount: 'Уже есть аккаунт?',
  verifyTitle: 'Подтвердите телефон', verifyText: 'Отправили код из 6 цифр на {phone}.', code: 'Код из SMS', confirm: 'Подтвердить',
  resend: 'Отправить ещё раз', resendIn: 'Ещё раз через {n} с', sendCode: 'Отправить код',
  upcoming: 'Предстоящие', past: 'Прошедшие', noBookings: 'Броней пока нет', noBookingsText: 'Найдите площадку и выберите время.',
  cancelBooking: 'Отменить бронь', cancelQuestion: 'Отменить бронь?', keep: 'Оставить',
  lateCancel: 'До игры осталось меньше {n} ч. Площадка просила предупреждать раньше.',
  CONFIRMED: 'Подтверждена', CANCELLED: 'Отменена', COMPLETED: 'Состоялась', NO_SHOW: 'Не пришли',
  todayIncome: 'Сумма за день', bookings: 'Брони', free: 'свободно', byPhone: 'По телефону', online: 'Онлайн',
  newBooking: 'Новая бронь', closeTime: 'Закрыть время', guestName: 'Имя гостя', guestPhone: 'Телефон гостя', reason: 'Причина', start: 'Начало', save: 'Сохранить', saved: 'Сохранено',
  noShow: 'Не пришли', reopen: 'Открыть время', closed: 'Закрыто', call: 'Позвонить', close: 'Закрыть', dayOff: 'Выходной',
  tapFree: 'Нажмите на свободное время, чтобы записать гостя или закрыть его.',
  addVenue: 'Добавить площадку', noVenues: 'Добавьте первую площадку', noVenuesText: 'Опишите её, добавьте поля и часы работы, затем отправьте на проверку.',
  venueInfo: 'О площадке', venueName: 'Название', about: 'Описание', address: 'Адрес', city: 'Город', location: 'Точка на карте', locationHint: 'Нажмите на карту или перетащите метку.',
  photos: 'Фото', photosHint: 'По одной ссылке в строке', create: 'Создать', editWarning: 'После изменения площадка уйдёт на проверку и временно пропадёт из поиска.',
  addField: 'Добавить поле', fieldName: 'Название поля', price: 'Цена за час', buffer: 'Перерыв между играми, мин', maxHours: 'Не дольше, часов', horizon: 'Бронь вперёд, дней', surface: 'Покрытие', policy: 'Отмена без претензий',
  SOFT: 'за 1 час', STANDARD: 'за 3 часа', STRICT: 'за 24 часа', hours: 'Часы работы', copyToAll: 'Все дни как в понедельник', visible: 'Принимает брони', noHours: 'Часы не указаны',
  submit: 'Отправить на проверку', submitHint: 'Нужно хотя бы одно поле с часами работы.', submitted: 'Площадка на проверке. Когда модератор одобрит её, она появится в поиске.',
  DRAFT: 'Черновик', SUBMITTED: 'На проверке', UNDER_REVIEW: 'На проверке', APPROVED: 'В поиске', REJECTED: 'Отклонена', NEEDS_REVISION: 'Нужны правки', hidden: 'Скрыта модератором', moderatorNote: 'Комментарий модератора',
  queueEmpty: 'Все площадки проверены', approve: 'Одобрить', reject: 'Отклонить', askChanges: 'Попросить правки', noteForOwner: 'Комментарий для владельца',
  players: 'Игроки', owners: 'Владельцы', venuesLive: 'Площадки в поиске', bookingsToday: 'Броней сегодня',
  loading: 'Загружаем…', retry: 'Повторить', wrongRole: 'Этот раздел для другого типа аккаунта.', notFound: 'Страница не найдена',
  days: ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'],
  errors: {
    NETWORK: 'Нет связи с сервером. Проверьте интернет и повторите.', INTERNAL: 'Что-то сломалось у нас. Повторите чуть позже.', VALIDATION: 'Проверьте выделенные поля.',
    UNAUTHORIZED: 'Неверный телефон или пароль.', FORBIDDEN: 'Нет доступа.', NOT_FOUND: 'Не нашли. Возможно, это уже удалили.', CONFLICT: 'Уже сделано или уже есть.', BAD_REQUEST: 'Так сделать нельзя.', RATE_LIMIT: 'Слишком много попыток. Подождите минуту.',
    SLOT_TAKEN: 'Это время только что заняли. Выберите другое.', SLOT_OUTSIDE_SCHEDULE: 'В это время площадка закрыта.', SLOT_BLACKOUT: 'В это время площадка закрыта.', BOOKING_TOO_SOON: 'До начала слишком мало времени. Выберите позже.', BOOKING_TOO_FAR: 'Так далеко вперёд бронировать нельзя.', BOOKING_TOO_LONG: 'Слишком долго для этого поля.', BOOKING_LIMIT: 'У вас уже максимум активных броней. Отмените одну, чтобы взять новую.', PHONE_NOT_VERIFIED: 'Сначала подтвердите телефон.', CANCEL_NOT_ALLOWED: 'Эту бронь уже нельзя отменить.',
    CODE_INVALID: 'Код неверный или устарел.', CODE_COOLDOWN: 'Новый код можно запросить через минуту.', CODE_LIMIT: 'На сегодня кодов больше нет. Попробуйте завтра.', SMS_FAILED: 'SMS не отправилось. Попробуйте ещё раз.', REGISTERED: 'Этот номер уже зарегистрирован. Войдите.',
  } as Record<string, string>,
};
type Dict = typeof ru;

const uz: Dict = {
  brandLine: 'Sport maydonlarini band qilish',
  find: 'Maydon topish', myBookings: 'Bronlarim', signIn: 'Kirish', signOut: 'Chiqish',
  ownerDay: 'Jadval', ownerVenues: 'Maydonlar', moderation: 'Moderatsiya', forOwners: 'Egalarga',
  where: 'Qayerda', nearMe: 'Yonimda', geoDenied: 'Brauzer joylashuvga ruxsat bermadi. Shaharni tanlang.',
  sport: 'Sport', when: 'Qachon', duration: 'Qancha oʻynaymiz', today: 'Bugun', tomorrow: 'Ertaga',
  hour1: '1 soat', hour15: '1,5 soat', hour2: '2 soat', hour3: '3 soat',
  sortBy: 'Tartib', sortDistance: 'Yaqinroq', sortPrice: 'Arzonroq', sortEarliest: 'Ertaroq',
  list: 'Roʻyxat', map: 'Xarita', found: 'Boʻsh', nothingTitle: 'Bu vaqtga boʻsh maydon yoʻq',
  nothingText: 'Boshqa kun, qisqaroq vaqt yoki boshqa shaharni tanlab koʻring.', nextDay: 'Keyingi kunni koʻrish',
  from: 'dan', perHour: 'soatiga', currency: 'soʻm', km: 'km', more: 'yana',
  back: 'Orqaga', fields: 'Maydon va kortlar', freeTime: 'Boʻsh vaqt', morning: 'Ertalab', afternoon: 'Kunduzi', evening: 'Kechqurun',
  noSlots: 'Bu kunga boʻsh vaqt yoʻq.', closedDay: 'Bu kuni maydon yopiq.',
  pickTime: 'Vaqtni tanlang', book: 'Band qilish', booking: 'Band qilinmoqda…', payOnSite: 'Toʻlov joyida',
  cancelRule: 'Bekor qilsangiz, {n} soat oldin ayting.', signInToBook: 'Kirish va band qilish',
  confirmTitle: 'Bronni tekshiring', confirmButton: 'Tasdiqlash', bookedTitle: 'Band qilindi', bookedText: 'Maydonda shu bronni koʻrsating.',
  addToCalendar: 'Taqvimga', showAll: 'Barcha bronlarim', done: 'Tayyor', notes: 'Maydon uchun izoh', optional: 'ixtiyoriy',
  light: 'Yoritish', locker: 'Kiyinish xonasi', shower: 'Dush', parking: 'Avtoturargoh',
  GRASS: 'Oʻt', ARTIFICIAL: 'Sunʼiy oʻt', PARQUET: 'Parket', CONCRETE: 'Qattiq qoplama', SAND: 'Qum', OTHER: 'Boshqa',
  signInTitle: 'Kirish', registerTitle: 'Roʻyxatdan oʻtish', iPlay: 'Men oʻynayman', iOwn: 'Maydonim bor', admin: 'Moderator',
  phone: 'Telefon', phoneHint: 'Davlat kodi bilan, masalan +998 90 123 45 67', password: 'Parol', passwordHint: 'Kamida 8 belgi', name: 'Ism va familiya',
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
  loading: 'Yuklanmoqda…', retry: 'Qayta urinish', wrongRole: 'Bu boʻlim boshqa turdagi akkaunt uchun.', notFound: 'Sahifa topilmadi',
  days: ['Du', 'Se', 'Cho', 'Pa', 'Ju', 'Sha', 'Ya'],
  errors: {
    NETWORK: 'Server bilan aloqa yoʻq. Internetni tekshirib, qayta urining.', INTERNAL: 'Bizda nosozlik. Birozdan keyin urinib koʻring.', VALIDATION: 'Belgilangan maydonlarni tekshiring.',
    UNAUTHORIZED: 'Telefon yoki parol notoʻgʻri.', FORBIDDEN: 'Ruxsat yoʻq.', NOT_FOUND: 'Topilmadi. Balki oʻchirilgan.', CONFLICT: 'Allaqachon bajarilgan yoki mavjud.', BAD_REQUEST: 'Bunday qilib boʻlmaydi.', RATE_LIMIT: 'Urinishlar juda koʻp. Bir daqiqa kuting.',
    SLOT_TAKEN: 'Bu vaqt hozirgina band boʻldi. Boshqasini tanlang.', SLOT_OUTSIDE_SCHEDULE: 'Bu vaqtda maydon yopiq.', SLOT_BLACKOUT: 'Bu vaqtda maydon yopiq.', BOOKING_TOO_SOON: 'Boshlanishiga oz qoldi. Keyinroq vaqtni tanlang.', BOOKING_TOO_FAR: 'Bunchalik oldindan band qilib boʻlmaydi.', BOOKING_TOO_LONG: 'Bu maydon uchun juda uzoq.', BOOKING_LIMIT: 'Faol bronlar soni toʻlgan. Yangisi uchun bittasini bekor qiling.', PHONE_NOT_VERIFIED: 'Avval telefonni tasdiqlang.', CANCEL_NOT_ALLOWED: 'Bu bronni endi bekor qilib boʻlmaydi.',
    CODE_INVALID: 'Kod notoʻgʻri yoki eskirgan.', CODE_COOLDOWN: 'Yangi kodni bir daqiqadan keyin soʻrang.', CODE_LIMIT: 'Bugunga kodlar tugadi. Ertaga urinib koʻring.', SMS_FAILED: 'SMS ketmadi. Yana urinib koʻring.', REGISTERED: 'Bu raqam roʻyxatdan oʻtgan. Kiring.',
  },
};

const en: Dict = {
  brandLine: 'Book a sports field',
  find: 'Find a field', myBookings: 'My bookings', signIn: 'Sign in', signOut: 'Sign out',
  ownerDay: 'Schedule', ownerVenues: 'Venues', moderation: 'Moderation', forOwners: 'For owners',
  where: 'Where', nearMe: 'Near me', geoDenied: 'The browser did not share your location. Pick a city.',
  sport: 'Sport', when: 'When', duration: 'How long', today: 'Today', tomorrow: 'Tomorrow',
  hour1: '1 hour', hour15: '1.5 hours', hour2: '2 hours', hour3: '3 hours',
  sortBy: 'Order', sortDistance: 'Closest', sortPrice: 'Cheapest', sortEarliest: 'Earliest',
  list: 'List', map: 'Map', found: 'Available', nothingTitle: 'Nothing is free at this time',
  nothingText: 'Try another day, a shorter game or another city.', nextDay: 'Look at the next day',
  from: 'from', perHour: 'per hour', currency: 'UZS', km: 'km', more: 'more',
  back: 'Back', fields: 'Fields and courts', freeTime: 'Free time', morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening',
  noSlots: 'Nothing is free on this day.', closedDay: 'The venue is closed on this day.',
  pickTime: 'Pick a time', book: 'Book', booking: 'Booking…', payOnSite: 'Pay at the venue',
  cancelRule: 'If you cancel, tell the venue {n} h ahead.', signInToBook: 'Sign in to book',
  confirmTitle: 'Check your booking', confirmButton: 'Confirm', bookedTitle: 'Booked', bookedText: 'Show this booking at the venue.',
  addToCalendar: 'Add to calendar', showAll: 'All my bookings', done: 'Done', notes: 'Note for the venue', optional: 'optional',
  light: 'Lighting', locker: 'Locker room', shower: 'Shower', parking: 'Parking',
  GRASS: 'Grass', ARTIFICIAL: 'Artificial turf', PARQUET: 'Parquet', CONCRETE: 'Hard court', SAND: 'Sand', OTHER: 'Other',
  signInTitle: 'Sign in', registerTitle: 'Create an account', iPlay: 'I play', iOwn: 'I run a venue', admin: 'Moderator',
  phone: 'Phone', phoneHint: 'With the country code, like +998 90 123 45 67', password: 'Password', passwordHint: 'At least 8 characters', name: 'Full name',
  register: 'Create account', noAccount: 'No account yet?', haveAccount: 'Already registered?',
  verifyTitle: 'Confirm your phone', verifyText: 'We sent a 6-digit code to {phone}.', code: 'Code from the SMS', confirm: 'Confirm',
  resend: 'Send again', resendIn: 'Send again in {n} s', sendCode: 'Send the code',
  upcoming: 'Upcoming', past: 'Past', noBookings: 'No bookings yet', noBookingsText: 'Find a field and pick a time.',
  cancelBooking: 'Cancel booking', cancelQuestion: 'Cancel this booking?', keep: 'Keep it',
  lateCancel: 'The game starts in less than {n} h. The venue asked for earlier notice.',
  CONFIRMED: 'Confirmed', CANCELLED: 'Cancelled', COMPLETED: 'Played', NO_SHOW: 'No-show',
  todayIncome: 'Total for the day', bookings: 'Bookings', free: 'free', byPhone: 'By phone', online: 'Online',
  newBooking: 'New booking', closeTime: 'Close time', guestName: 'Guest name', guestPhone: 'Guest phone', reason: 'Reason', start: 'Start', save: 'Save', saved: 'Saved',
  noShow: 'No-show', reopen: 'Reopen', closed: 'Closed', call: 'Call', close: 'Close', dayOff: 'Day off',
  tapFree: 'Tap a free time to add a guest or to close it.',
  addVenue: 'Add a venue', noVenues: 'Add your first venue', noVenuesText: 'Describe it, add fields and opening hours, then send it for review.',
  venueInfo: 'About the venue', venueName: 'Name', about: 'Description', address: 'Address', city: 'City', location: 'Point on the map', locationHint: 'Tap the map or drag the marker.',
  photos: 'Photos', photosHint: 'One link per line', create: 'Create', editWarning: 'Changes send the venue back for review and hide it from search until then.',
  addField: 'Add a field', fieldName: 'Field name', price: 'Price per hour', buffer: 'Break between games, min', maxHours: 'Longest game, hours', horizon: 'Book ahead, days', surface: 'Surface', policy: 'Cancel without a complaint',
  SOFT: '1 hour ahead', STANDARD: '3 hours ahead', STRICT: '24 hours ahead', hours: 'Opening hours', copyToAll: 'Copy Monday to all days', visible: 'Takes bookings', noHours: 'No opening hours',
  submit: 'Send for review', submitHint: 'It needs at least one field with opening hours.', submitted: 'The venue is in review. It appears in search once a moderator approves it.',
  DRAFT: 'Draft', SUBMITTED: 'In review', UNDER_REVIEW: 'In review', APPROVED: 'In search', REJECTED: 'Rejected', NEEDS_REVISION: 'Needs changes', hidden: 'Hidden by a moderator', moderatorNote: 'Moderator’s note',
  queueEmpty: 'Every venue has been reviewed', approve: 'Approve', reject: 'Reject', askChanges: 'Ask for changes', noteForOwner: 'Note for the owner',
  players: 'Players', owners: 'Owners', venuesLive: 'Venues in search', bookingsToday: 'Bookings today',
  loading: 'Loading…', retry: 'Try again', wrongRole: 'This page is for another kind of account.', notFound: 'Page not found',
  days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
  errors: {
    NETWORK: 'Cannot reach the server. Check your connection and try again.', INTERNAL: 'Something broke on our side. Try again shortly.', VALIDATION: 'Check the marked fields.',
    UNAUTHORIZED: 'Wrong phone or password.', FORBIDDEN: 'No access.', NOT_FOUND: 'Not found. It may have been removed.', CONFLICT: 'Already done or already exists.', BAD_REQUEST: 'That is not possible.', RATE_LIMIT: 'Too many attempts. Wait a minute.',
    SLOT_TAKEN: 'Someone just took this time. Pick another.', SLOT_OUTSIDE_SCHEDULE: 'The venue is closed at this time.', SLOT_BLACKOUT: 'The venue is closed at this time.', BOOKING_TOO_SOON: 'That starts too soon. Pick a later time.', BOOKING_TOO_FAR: 'That is too far ahead.', BOOKING_TOO_LONG: 'Too long for this field.', BOOKING_LIMIT: 'You have the most active bookings allowed. Cancel one to add another.', PHONE_NOT_VERIFIED: 'Confirm your phone first.', CANCEL_NOT_ALLOWED: 'This booking can no longer be cancelled.',
    CODE_INVALID: 'The code is wrong or has expired.', CODE_COOLDOWN: 'You can ask for a new code in a minute.', CODE_LIMIT: 'No more codes today. Try tomorrow.', SMS_FAILED: 'The SMS was not sent. Try again.', REGISTERED: 'This number is registered. Sign in.',
  },
};

const dicts = { ru, uz, en };
export type Lang = keyof typeof dicts;
export const LANGS: { code: Lang; label: string }[] = [
  { code: 'uz', label: 'Oʻz' },
  { code: 'ru', label: 'Рус' },
  { code: 'en', label: 'Eng' },
];
// Uzbek writes numbers the way Russian does, and browsers often lack Uzbek dates: Chrome shows "M12 31".
const LOCALE = { ru: 'ru-RU', uz: 'ru-RU', en: 'en-GB' };
const UZ_MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
const UZ_DAYS = ['yakshanba', 'dushanba', 'seshanba', 'chorshanba', 'payshanba', 'juma', 'shanba'];

function uzDate(date: Date, weekday?: Intl.DateTimeFormatOptions['weekday']) {
  const text = `${date.getUTCDate()}-${UZ_MONTHS[date.getUTCMonth()]}`;
  if (!weekday) return text;
  const wd = date.getUTCDay();
  return `${weekday === 'short' ? uz.days[(wd + 6) % 7]!.toLowerCase() : UZ_DAYS[wd]}, ${text}`;
}
const KEY = 'maydon.lang';

const Ctx = createContext<{ lang: Lang; setLang: (l: Lang) => void }>({ lang: 'ru', setLang: () => {} });

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, set] = useState<Lang>('ru');
  useEffect(() => {
    const saved = localStorage.getItem(KEY) ?? navigator.language.slice(0, 2);
    if (saved in dicts) set(saved as Lang);
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  const setLang = (l: Lang) => {
    localStorage.setItem(KEY, l);
    set(l);
  };
  return <Ctx value={{ lang, setLang }}>{children}</Ctx>;
}

export function useLang() {
  const { lang, setLang } = useContext(Ctx);
  const t = dicts[lang];
  const locale = LOCALE[lang];
  return {
    lang,
    setLang,
    t,
    money: (n: number) => `${new Intl.NumberFormat('ru-RU').format(n)} ${t.currency}`,
    num: (n: number) => new Intl.NumberFormat(locale).format(n),
    /** "18 июня". The date is already the venue's, so it is read as UTC. */
    day: (date: string, options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long' }) => {
      const at = new Date(`${date}T00:00:00Z`);
      return lang === 'uz' ? uzDate(at, options.weekday) : new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(at);
    },
    month: (date: string) => {
      const at = new Date(`${date}T00:00:00Z`);
      return lang === 'uz' ? UZ_MONTHS[at.getUTCMonth()]! : new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' }).format(at);
    },
    sport: (s: Sport) => ({ ru: s.nameRu, uz: s.nameUz, en: s.nameEn })[lang],
    error: (err: unknown) => t.errors[(err as { code?: string })?.code ?? ''] ?? t.errors.INTERNAL!,
    fill: (text: string, values: Record<string, string | number>) =>
      text.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? '')),
  };
}

export interface Place {
  id: string;
  ru: string;
  uz: string;
  en: string;
  lat: number;
  lng: number;
}

/** City centres to search around. The first one is the default. Add your own. */
export const PLACES: [Place, ...Place[]] = [
  { id: 'samarkand', ru: 'Самарканд', uz: 'Samarqand', en: 'Samarkand', lat: 39.6547, lng: 66.9758 },
  { id: 'tashkent', ru: 'Ташкент', uz: 'Toshkent', en: 'Tashkent', lat: 41.3111, lng: 69.2797 },
  { id: 'bukhara', ru: 'Бухара', uz: 'Buxoro', en: 'Bukhara', lat: 39.7747, lng: 64.4286 },
  { id: 'andijan', ru: 'Андижан', uz: 'Andijon', en: 'Andijan', lat: 40.7821, lng: 72.3442 },
  { id: 'namangan', ru: 'Наманган', uz: 'Namangan', en: 'Namangan', lat: 40.9983, lng: 71.6726 },
  { id: 'fergana', ru: 'Фергана', uz: 'Fargʻona', en: 'Fergana', lat: 40.3842, lng: 71.7843 },
  { id: 'karshi', ru: 'Карши', uz: 'Qarshi', en: 'Karshi', lat: 38.8606, lng: 65.7891 },
  { id: 'nukus', ru: 'Нукус', uz: 'Nukus', en: 'Nukus', lat: 42.4531, lng: 59.6103 },
];

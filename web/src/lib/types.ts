export type Role = 'USER' | 'OWNER' | 'ADMIN';
export type VenueStatus = 'DRAFT' | 'SUBMITTED' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED' | 'NEEDS_REVISION';
export type BookingStatus = 'CONFIRMED' | 'CANCELLED' | 'COMPLETED' | 'NO_SHOW';
export type Coverage = 'GRASS' | 'ARTIFICIAL' | 'PARQUET' | 'CONCRETE' | 'SAND' | 'OTHER';
export type Policy = 'SOFT' | 'STANDARD' | 'STRICT';

export interface Sport {
  id: number;
  slug: string;
  nameEn: string;
  nameRu: string;
  nameUz: string;
}
export interface Slot {
  startTime: string;
  endTime: string;
  price: number;
}
export interface DayHours {
  dayOfWeek: number;
  openTime: string;
  closeTime: string;
}
export interface Field {
  id: number;
  name: string;
  sportCategoryId: number;
  sportCategory: Sport;
  pricePerHour: number;
  bufferMinutes: number;
  maxBookingHours: number;
  bookingHorizonDays: number;
  cancellationPolicy: Policy;
  coverageType: Coverage | null;
  hasLighting: boolean;
  hasLockerRoom: boolean;
  hasShower: boolean;
  hasParking: boolean;
  isActive: boolean;
  schedule: DayHours[];
}
export interface VenueBase {
  id: number;
  name: string;
  description: string | null;
  address: string;
  city: string;
  district: string | null;
  lat: number;
  lng: number;
  photos: string[];
}
export interface Venue extends VenueBase {
  fields: Field[];
}
export interface OwnerVenue extends VenueBase {
  status: VenueStatus;
  isActive: boolean;
  moderationNote: string | null;
}
export interface SearchResult {
  venue: VenueBase;
  distanceKm: number;
  minPricePerHour: number;
  earliestSlot: string;
  fields: { id: number; name: string; pricePerHour: number; coverageType: Coverage | null; slots: Slot[] }[];
}
export interface Booking {
  id: number;
  status: BookingStatus;
  date: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  totalAmount: number;
  notes: string | null;
  field: { id: number; name: string };
  venue: { id: number; name: string; address: string };
  source: 'ONLINE' | 'OWNER';
  customer: { fullName: string | null; phone: string | null };
  freeCancellationHours: number;
}
export interface Blackout {
  id: number;
  startAt: string;
  endAt: string;
  reason: string | null;
}
export interface Me {
  id: number;
  role: Role;
  phone: string;
  fullName: string | null;
  isPhoneVerified: boolean | null;
}

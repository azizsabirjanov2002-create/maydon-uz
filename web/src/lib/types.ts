export type Role = 'USER' | 'OWNER' | 'ADMIN';
export type VenueStatus = 'DRAFT' | 'SUBMITTED' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED' | 'NEEDS_REVISION';
export type BookingStatus = 'AWAITING_PAYMENT' | 'CONFIRMED' | 'CANCELLED' | 'COMPLETED' | 'NO_SHOW';
export type Coverage = 'GRASS' | 'ARTIFICIAL' | 'PARQUET' | 'CONCRETE' | 'SAND' | 'OTHER';
export type Policy = 'SOFT' | 'STANDARD' | 'STRICT';

export interface Sport {
  id: number;
  slug: string;
  names: Record<string, string>;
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
export interface PriceRule {
  /** 0 = Monday ... 6 = Sunday */
  days: number[];
  from: string;
  to: string;
  pricePerHour: number;
}
export interface Field {
  id: number;
  name: string;
  sportCategoryId: number;
  sportCategory: Sport;
  pricePerHour: number;
  priceRules: PriceRule[];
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
  /** Only in what players see */
  paysOnline?: boolean;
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
  /** The cheapest free time, for the length that was asked for */
  minPrice: number;
  earliestSlot: string;
  fields: { id: number; name: string; coverageType: Coverage | null; slots: Slot[] }[];
}
export interface Booking {
  id: number;
  status: BookingStatus;
  date: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  totalAmount: number;
  paidAmount: number;
  refundedAmount: number;
  /** Promised, but not given back yet */
  refundPending: boolean;
  expiresAt: string | null;
  seriesId: string | null;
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
export interface PaymentKind {
  name: string;
  title: string;
  fields: { name: string; label: Record<string, string>; secret: boolean }[];
  guide: Record<string, string> | null;
}
export interface PaymentAccount {
  services: PaymentKind[];
  account: { service: string; details: Record<string, string>; notifyUrl: string; connectedAt: string } | null;
}
export interface Tariff {
  monthly: number;
  percent: number;
}
export interface Bill {
  id: number;
  /** YYYY-MM */
  month: string;
  monthlyFee: number;
  venues: number;
  percent: number;
  bookings: number;
  turnover: number;
  amount: number;
  status: 'OPEN' | 'PAID' | 'CANCELLED';
}
export interface Refund {
  id: number;
  amount: number;
  date: string;
  startTime: string;
  venue: string;
  field: string;
  customer: { fullName: string | null; phone: string | null };
}
export interface Place {
  name: string;
  lat: number;
  lng: number;
  venues: number;
}

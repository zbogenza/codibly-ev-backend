export const CLEAN_ENERGY_FUELS = [
  'biomass',
  'nuclear',
  'hydro',
  'wind',
  'solar',
] as const;

export type CleanFuel = (typeof CLEAN_ENERGY_FUELS)[number];

export interface FuelShare {
  fuel: string;
  averagePercentage: number;
  isClean: boolean;
}

export interface DailyEnergyMix {
  date: string;
  slotCount: number;
  isComplete: boolean;
  cleanEnergyShare: number;
  fuels: FuelShare[];
}

export interface EnergyMixResponse {
  days: DailyEnergyMix[];
  cleanestDate: string | null;
}

export interface OptimalChargingWindowResponse {
  durationHours: number;
  requiredSlots: number;
  startTime: string;
  endTime: string;
  averageCleanEnergyShare: number;
  slotsFound: number;
}

export type ReservationStatus = 'ACTIVE' | 'COMPLETED' | 'CANCELLED';

export interface Charger {
  id: number;
  code: string;
  name: string;
  location: string;
  powerKw: number;
}

export interface Reservation {
  id: number;
  chargerId: number;
  chargerCode?: string;
  chargerName?: string;
  chargerLocation?: string;
  startTime: string;
  endTime: string;
  durationHours: number;
  status: ReservationStatus;
  createdAt: string;
}

export interface CreateReservationInput {
  chargerId: number;
  startTime: string;
  durationHours: number;
}
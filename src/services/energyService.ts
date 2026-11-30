import { CarbonIntensityClient, GenerationInterval } from '../clients/carbonIntensityClient';
import {
  CLEAN_ENERGY_FUELS,
  DailyEnergyMix,
  EnergyMixResponse,
  FuelShare,
  OptimalChargingWindowResponse,
} from '../types/domain';

const CLEAN_FUEL_SET = new Set<string>(CLEAN_ENERGY_FUELS);
const SLOTS_PER_HOUR = 2;
const EXPECTED_SLOTS_PER_DAY = 48;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function getUtcDayStart(date: Date, dayOffset = 0): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + dayOffset, 0, 0, 0, 0)
  );
}

function getUtcDayEnd(date: Date, dayOffset = 0): Date {
  return new Date(
    Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate() + dayOffset,
      23,
      59,
      59,
      999
    )
  );
}

function toUtcDateKey(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  return d.toISOString().slice(0, 10);
}

function calculateSlotCleanShare(interval: GenerationInterval): number {
  if (!Array.isArray(interval.generationmix)) {
    return 0;
  }
  const sum = interval.generationmix.reduce((acc, item) => {
    if (CLEAN_FUEL_SET.has(item.fuel) && typeof item.perc === 'number') {
      return acc + item.perc;
    }
    return acc;
  }, 0);
  return sum;
}

export class EnergyService {
  constructor(private readonly client: CarbonIntensityClient = new CarbonIntensityClient()) {}

  async getThreeDayMix(referenceDate: Date = new Date()): Promise<EnergyMixResponse> {
    const from = getUtcDayStart(referenceDate, 0).toISOString();
    const to = getUtcDayEnd(referenceDate, 2).toISOString();

    const intervals = await this.client.getGenerationBetween(from, to);

    const dayKeys = [0, 1, 2].map((offset) => toUtcDateKey(getUtcDayStart(referenceDate, offset)));
    const groupedByDay = new Map<string, GenerationInterval[]>();
    for (const key of dayKeys) {
      groupedByDay.set(key, []);
    }

    for (const interval of intervals) {
      if (!interval.from) continue;
      const key = toUtcDateKey(interval.from);
      if (groupedByDay.has(key)) {
        groupedByDay.get(key)!.push(interval);
      }
    }

    const days: DailyEnergyMix[] = dayKeys.map((dateKey) => {
      const dayIntervals = groupedByDay.get(dateKey) ?? [];
      const slotCount = dayIntervals.length;

      if (slotCount === 0) {
        return {
          date: dateKey,
          slotCount: 0,
          isComplete: false,
          cleanEnergyShare: 0,
          fuels: [],
        };
      }

      const fuelTotals = new Map<string, number>();
      for (const interval of dayIntervals) {
        for (const item of interval.generationmix ?? []) {
          if (typeof item.perc === 'number') {
            fuelTotals.set(item.fuel, (fuelTotals.get(item.fuel) ?? 0) + item.perc);
          }
        }
      }

      const fuels: FuelShare[] = Array.from(fuelTotals.entries())
        .map(([fuel, total]) => ({
          fuel,
          averagePercentage: round2(total / slotCount),
          isClean: CLEAN_FUEL_SET.has(fuel),
        }))
        .sort((a, b) => b.averagePercentage - a.averagePercentage);

      const cleanEnergyShare = round2(
        fuels.filter((f) => f.isClean).reduce((acc, f) => acc + f.averagePercentage, 0)
      );

      return {
        date: dateKey,
        slotCount,
        isComplete: slotCount >= EXPECTED_SLOTS_PER_DAY,
        cleanEnergyShare,
        fuels,
      };
    });

    const daysWithData = days.filter((d) => d.slotCount > 0);
    let cleanestDate: string | null = null;
    if (daysWithData.length > 0) {
      const bestDay = daysWithData.reduce((best, current) =>
        current.cleanEnergyShare > best.cleanEnergyShare ? current : best
      );
      cleanestDate = bestDay.date;
    }

    return {
      days,
      cleanestDate,
    };
  }

  async getOptimalChargingWindow(
    durationHours: number,
    referenceDate: Date = new Date()
  ): Promise<OptimalChargingWindowResponse> {
    if (!Number.isInteger(durationHours) || durationHours < 1 || durationHours > 6) {
      throw new Error('INVALID_DURATION');
    }

    const requiredSlots = durationHours * SLOTS_PER_HOUR;
    const from = getUtcDayStart(referenceDate, 0).toISOString();
    const to = getUtcDayEnd(referenceDate, 1).toISOString();

    const intervals = await this.client.getGenerationBetween(from, to);
    const sortedIntervals = [...intervals]
      .filter((i) => i.from && i.to)
      .sort((a, b) => new Date(a.from).getTime() - new Date(b.from).getTime());

    if (sortedIntervals.length < requiredSlots) {
      throw new Error('INSUFFICIENT_INTERVALS');
    }

    const slotShares = sortedIntervals.map(calculateSlotCleanShare);

    let bestStartIndex = 0;
    let bestAverage = -1;

    for (let i = 0; i <= slotShares.length - requiredSlots; i++) {
      let windowSum = 0;
      for (let j = 0; j < requiredSlots; j++) {
        windowSum += slotShares[i + j];
      }
      const avg = windowSum / requiredSlots;
      if (avg > bestAverage) {
        bestAverage = avg;
        bestStartIndex = i;
      }
    }

    const startSlot = sortedIntervals[bestStartIndex];
    const endSlot = sortedIntervals[bestStartIndex + requiredSlots - 1];

    return {
      durationHours,
      requiredSlots,
      startTime: new Date(startSlot.from).toISOString(),
      endTime: new Date(endSlot.to).toISOString(),
      averageCleanEnergyShare: round2(bestAverage),
      slotsFound: sortedIntervals.length,
    };
  }
}
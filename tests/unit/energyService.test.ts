import { describe, expect, it, vi } from 'vitest';
import { CarbonIntensityClient, GenerationInterval } from '../../src/clients/carbonIntensityClient';
import { EnergyService } from '../../src/services/energyService';

function makeSlot(fromIso: string, toIso: string, cleanPerc: number, gasPerc = 20): GenerationInterval {
  return {
    from: fromIso,
    to: toIso,
    generationmix: [
      { fuel: 'wind', perc: cleanPerc },
      { fuel: 'gas', perc: gasPerc },
    ],
  };
}

describe('EnergyService', () => {
  it('finds the best 2-hour charging window (4 slots) across midnight', async () => {
    const mockClient = {
      getGenerationBetween: vi.fn().mockResolvedValue([
        makeSlot('2026-11-26T22:30:00Z', '2026-11-26T23:00:00Z', 30),
        makeSlot('2026-11-26T23:00:00Z', '2026-11-26T23:30:00Z', 80),
        makeSlot('2026-11-26T23:30:00Z', '2026-11-27T00:00:00Z', 90),
        makeSlot('2026-11-27T00:00:00Z', '2026-11-27T00:30:00Z', 85),
        makeSlot('2026-11-27T00:30:00Z', '2026-11-27T01:00:00Z', 95),
        makeSlot('2026-11-27T01:00:00Z', '2026-11-27T01:30:00Z', 20),
      ]),
    } as unknown as CarbonIntensityClient;

    const service = new EnergyService(mockClient);
    const result = await service.getOptimalChargingWindow(2, new Date('2026-11-26T12:00:00Z'));

    expect(result.durationHours).toBe(2);
    expect(result.requiredSlots).toBe(4);
    expect(result.startTime).toBe('2026-11-26T23:00:00.000Z');
    expect(result.endTime).toBe('2026-11-27T01:00:00.000Z');
    expect(result.averageCleanEnergyShare).toBe(87.5);
  });

  it('throws INSUFFICIENT_INTERVALS when there are too few slots', async () => {
    const mockClient = {
      getGenerationBetween: vi
        .fn()
        .mockResolvedValue([makeSlot('2026-11-26T00:00:00Z', '2026-11-26T00:30:00Z', 50)]),
    } as unknown as CarbonIntensityClient;

    const service = new EnergyService(mockClient);

    await expect(
      service.getOptimalChargingWindow(2, new Date('2026-11-26T12:00:00Z'))
    ).rejects.toThrow('INSUFFICIENT_INTERVALS');
  });

  it('calculates the 3-day mix, sums only clean sources, and identifies the cleanest day', async () => {
    const mockClient = {
      getGenerationBetween: vi.fn().mockResolvedValue([
        {
          from: '2026-11-26T10:00:00Z',
          to: '2026-11-26T10:30:00Z',
          generationmix: [
            { fuel: 'wind', perc: 25 },
            { fuel: 'solar', perc: 15 },
            { fuel: 'gas', perc: 60 },
          ],
        },
        {
          from: '2026-11-27T10:00:00Z',
          to: '2026-11-27T10:30:00Z',
          generationmix: [
            { fuel: 'nuclear', perc: 30 },
            { fuel: 'hydro', perc: 20 },
            { fuel: 'biomass', perc: 10 },
            { fuel: 'coal', perc: 40 },
          ],
        },
      ]),
    } as unknown as CarbonIntensityClient;

    const service = new EnergyService(mockClient);
    const mix = await service.getThreeDayMix(new Date('2026-11-26T12:00:00Z'));

    expect(mix.days).toHaveLength(3);
    expect(mix.days[0].cleanEnergyShare).toBe(40);
    expect(mix.days[0].isComplete).toBe(false);
    expect(mix.days[1].cleanEnergyShare).toBe(60);
    expect(mix.days[2].slotCount).toBe(0);
    expect(mix.cleanestDate).toBe('2026-11-27');
  });
});
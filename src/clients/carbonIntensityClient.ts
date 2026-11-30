import { env } from '../config/env';

export interface GenerationMixItem {
  fuel: string;
  perc: number;
}

export interface GenerationInterval {
  from: string;
  to: string;
  generationmix: GenerationMixItem[];
}

interface CarbonIntensityGenerationResponse {
  data?: GenerationInterval[];
}

interface CacheEntry {
  expiresAt: number;
  intervals: GenerationInterval[];
}

export class ExternalApiError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 502) {
    super(message);
    this.name = 'ExternalApiError';
    this.statusCode = statusCode;
  }
}

function toCarbonApiTimestamp(isoString: string): string {
  const date = new Date(isoString);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  const hours = String(date.getUTCHours()).padStart(2, '0');
  const minutes = String(date.getUTCMinutes()).padStart(2, '0');
  return `${year}-${month}-${day}T${hours}:${minutes}Z`;
}

export class CarbonIntensityClient {
  private cache = new Map<string, CacheEntry>();
  private readonly ttlMs: number;
  private readonly baseUrl: string;

  constructor(baseUrl = env.carbonApiBaseUrl, ttlMs = 15 * 60 * 1000) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.ttlMs = ttlMs;
  }

  async getGenerationBetween(fromIso: string, toIso: string): Promise<GenerationInterval[]> {
    const fromFormatted = toCarbonApiTimestamp(fromIso);
    const toFormatted = toCarbonApiTimestamp(toIso);
    const cacheKey = `${fromFormatted}|${toFormatted}`;
    const cached = this.cache.get(cacheKey);
    const now = Date.now();

    if (cached && cached.expiresAt > now) {
      return cached.intervals;
    }


    const url = `${this.baseUrl}/generation/${fromFormatted}/${toFormatted}`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);

    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });

      if (!response.ok) {
        throw new ExternalApiError(
          `Carbon Intensity external API returned status ${response.status}`,
          502
        );
      }

      const payload = (await response.json()) as CarbonIntensityGenerationResponse;
      const intervals = Array.isArray(payload?.data) ? payload.data : [];

      this.cache.set(cacheKey, {
        expiresAt: now + this.ttlMs,
        intervals,
      });

      return intervals;
    } catch (error) {
      if (error instanceof ExternalApiError) {
        throw error;
      }
      throw new ExternalApiError(
        'Failed to retrieve energy mix data from the external API',
        503
      );
    } finally {
      clearTimeout(timeoutId);
    }
  }
}
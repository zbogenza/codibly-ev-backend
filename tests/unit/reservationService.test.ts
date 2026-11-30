import { beforeEach, describe, expect, it, vi } from 'vitest';

const poolMock = vi.hoisted(() => ({
  query: vi.fn(),
  connect: vi.fn(),
}));

vi.mock('../../src/db/pool', () => ({
  pool: poolMock,
}));

import { Request, Response } from 'express';
import {
  cancelReservationHandler,
  createReservationHandler,
  getReservationsHandler,
} from '../../src/controllers/reservationController';
import {
  hasTimeOverlap,
  ReservationError,
  ReservationService,
  resolveReservationStatus,
} from '../../src/services/reservationService';

function reservationRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 7,
    charger_id: 3,
    charger_code: 'CH-03',
    charger_name: 'Fast Charger',
    charger_location: 'Garage',
    start_time: new Date('2026-12-01T10:00:00Z'),
    end_time: new Date('2026-12-01T12:00:00Z'),
    duration_hours: 2,
    status: 'ACTIVE',
    created_at: new Date('2026-11-30T10:00:00Z'),
    ...overrides,
  };
}

function mockResponse() {
  const res = {
    status: vi.fn(),
    json: vi.fn(),
  };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res as unknown as Response & {
    status: ReturnType<typeof vi.fn>;
    json: ReturnType<typeof vi.fn>;
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('hasTimeOverlap', () => {
  it('detects partial overlap between time intervals', () => {
    const overlap = hasTimeOverlap(
      new Date('2026-11-27T10:00:00Z'),
      new Date('2026-11-27T12:00:00Z'),
      new Date('2026-11-27T11:00:00Z'),
      new Date('2026-11-27T13:00:00Z')
    );
    expect(overlap).toBe(true);
  });

  it('does not treat adjacent intervals as a collision', () => {
    const overlap = hasTimeOverlap(
      new Date('2026-11-27T10:00:00Z'),
      new Date('2026-11-27T12:00:00Z'),
      new Date('2026-11-27T12:00:00Z'),
      new Date('2026-11-27T14:00:00Z')
    );
    expect(overlap).toBe(false);
  });
});

describe('resolveReservationStatus', () => {
  const now = new Date('2026-12-01T12:00:00Z');

  it('keeps cancelled reservations cancelled', () => {
    expect(resolveReservationStatus('CANCELLED', '2026-12-01T13:00:00Z', now)).toBe('CANCELLED');
  });

  it('marks reservations completed at or before the end time', () => {
    expect(resolveReservationStatus('ACTIVE', '2026-12-01T12:00:00Z', now)).toBe('COMPLETED');
  });

  it('keeps future reservations active', () => {
    expect(resolveReservationStatus('ACTIVE', '2026-12-01T13:00:00Z', now)).toBe('ACTIVE');
  });
});

describe('ReservationService', () => {
  it('lists reservations and resolves their current status', async () => {
    poolMock.query.mockResolvedValue({
      rows: [reservationRow({ end_time: new Date(Date.now() - 60_000) })],
    });

    const result = await new ReservationService().listReservations();

    expect(poolMock.query).toHaveBeenCalledWith(expect.stringContaining('FROM reservations r'));
    expect(result).toHaveLength(1);
    expect(result[0].status).toBe('COMPLETED');
  });

  it.each([
    [{ chargerId: 0, startTime: '2026-12-01T10:00:00Z', durationHours: 2 }, 'INVALID_CHARGER'],
    [{ chargerId: 3, startTime: '2026-12-01T10:00:00Z', durationHours: 0 }, 'INVALID_DURATION'],
    [{ chargerId: 3, startTime: 'not-a-date', durationHours: 2 }, 'INVALID_START_TIME'],
  ])('rejects invalid create input with %s', async (input, code) => {
    await expect(
      new ReservationService().createReservation(input as never, new Date('2026-12-01T09:00:00Z'))
    ).rejects.toMatchObject({
      statusCode: 400,
      code,
    });
  });

  it('rejects reservations that start in the past', async () => {
    await expect(
      new ReservationService().createReservation(
        { chargerId: 3, startTime: '2026-12-01T08:58:00Z', durationHours: 2 },
        new Date('2026-12-01T09:00:00Z')
      )
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'START_IN_PAST',
    });
  });

  it('creates a reservation and commits the transaction', async () => {
    const client = {
      query: vi.fn(),
      release: vi.fn(),
    };
    client.query.mockImplementation(async (sql: string) => {
      if (sql === 'BEGIN') return { rowCount: null, rows: [] };
      if (sql.includes('FROM chargers')) {
        return {
          rowCount: 1,
          rows: [{ id: 3, code: 'CH-03', name: 'Fast Charger', location: 'Garage' }],
        };
      }
      if (sql.includes('FROM reservations')) return { rowCount: 0, rows: [] };
      if (sql.includes('INSERT INTO reservations')) {
        return { rowCount: 1, rows: [reservationRow()] };
      }
      if (sql === 'COMMIT') return { rowCount: null, rows: [] };
      throw new Error(`Unexpected SQL: ${sql}`);
    });
    poolMock.connect.mockResolvedValue(client);

    const result = await new ReservationService().createReservation(
      { chargerId: 3, startTime: '2026-12-01T10:00:00Z', durationHours: 2 },
      new Date('2026-12-01T09:00:00Z')
    );

    expect(result.id).toBe(7);
    expect(result.chargerCode).toBe('CH-03');
    expect(client.query).toHaveBeenCalledWith('BEGIN');
    expect(client.query).toHaveBeenCalledWith('COMMIT');
    expect(client.release).toHaveBeenCalled();
  });

  it('returns charger-not-found and rolls back', async () => {
    const client = {
      query: vi.fn(),
      release: vi.fn(),
    };
    client.query.mockImplementation(async (sql: string) => {
      if (sql === 'BEGIN') return { rowCount: null, rows: [] };
      if (sql.includes('FROM chargers')) return { rowCount: 0, rows: [] };
      if (sql === 'ROLLBACK') return { rowCount: null, rows: [] };
      throw new Error(`Unexpected SQL: ${sql}`);
    });
    poolMock.connect.mockResolvedValue(client);

    await expect(
      new ReservationService().createReservation(
        { chargerId: 999, startTime: '2026-12-01T10:00:00Z', durationHours: 2 },
        new Date('2026-12-01T09:00:00Z')
      )
    ).rejects.toMatchObject({ statusCode: 404, code: 'CHARGER_NOT_FOUND' });
    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
  });

  it('rejects an overlapping reservation and rolls back', async () => {
    const client = {
      query: vi.fn(),
      release: vi.fn(),
    };
    client.query.mockImplementation(async (sql: string) => {
      if (sql === 'BEGIN') return { rowCount: null, rows: [] };
      if (sql.includes('FROM chargers')) {
        return {
          rowCount: 1,
          rows: [{ id: 3, code: 'CH-03', name: 'Fast Charger', location: 'Garage' }],
        };
      }
      if (sql.includes('FROM reservations')) {
        return { rowCount: 1, rows: [{ id: 5 }] };
      }
      if (sql === 'ROLLBACK') return { rowCount: null, rows: [] };
      throw new Error(`Unexpected SQL: ${sql}`);
    });
    poolMock.connect.mockResolvedValue(client);

    await expect(
      new ReservationService().createReservation(
        { chargerId: 3, startTime: '2026-12-01T10:00:00Z', durationHours: 2 },
        new Date('2026-12-01T09:00:00Z')
      )
    ).rejects.toMatchObject({ statusCode: 409, code: 'OVERLAPPING_RESERVATION' });
  });

  it('cancels a reservation', async () => {
    poolMock.query.mockResolvedValue({
      rowCount: 1,
      rows: [reservationRow({ status: 'CANCELLED' })],
    });

    const result = await new ReservationService().cancelReservation(7);

    expect(result.status).toBe('CANCELLED');
  });

  it('validates cancellation IDs and missing reservations', async () => {
    await expect(new ReservationService().cancelReservation(0)).rejects.toMatchObject({
      statusCode: 400,
      code: 'INVALID_ID',
    });

    poolMock.query.mockResolvedValue({ rowCount: 0, rows: [] });
    await expect(new ReservationService().cancelReservation(999)).rejects.toMatchObject({
      statusCode: 404,
      code: 'RESERVATION_NOT_FOUND',
    });
  });
});

describe('reservationController', () => {
  it('returns 200 with reservations', async () => {
    poolMock.query.mockResolvedValue({ rows: [reservationRow()] });
    const res = mockResponse();

    await getReservationsHandler({} as Request, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ reservations: expect.any(Array) })
    );
  });

  it('returns 500 when listing reservations fails', async () => {
    poolMock.query.mockRejectedValue(new Error('database unavailable'));
    const res = mockResponse();

    await getReservationsHandler({} as Request, res);

    expect(res.status).toHaveBeenCalledWith(500);
  });

  it('maps ReservationError to the correct HTTP response', async () => {
    const client = {
      query: vi.fn(),
      release: vi.fn(),
    };
    client.query.mockImplementation(async (sql: string) => {
      if (sql === 'BEGIN') return { rowCount: null, rows: [] };
      if (sql.includes('FROM chargers')) return { rowCount: 0, rows: [] };
      if (sql === 'ROLLBACK') return { rowCount: null, rows: [] };
      throw new Error(`Unexpected SQL: ${sql}`);
    });
    poolMock.connect.mockResolvedValue(client);
    const res = mockResponse();
    const req = {
      body: { chargerId: 999, startTime: '2026-12-01T10:00:00Z', durationHours: 2 },
    } as Request;

    await createReservationHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({
      error: 'Selected charger does not exist',
      code: 'CHARGER_NOT_FOUND',
    });
  });

  it('returns a generic 500 for unexpected create errors', async () => {
    poolMock.connect.mockRejectedValue(new Error('database unavailable'));
    const res = mockResponse();
    const req = {
      body: { chargerId: 3, startTime: '2026-12-01T10:00:00Z', durationHours: 2 },
    } as Request;

    await createReservationHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
  });

  it('returns the cancelled reservation', async () => {
    poolMock.query.mockResolvedValue({
      rowCount: 1,
      rows: [reservationRow({ status: 'CANCELLED' })],
    });
    const res = mockResponse();
    const req = { params: { id: '7' } } as unknown as Request;

    await cancelReservationHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
  });
});
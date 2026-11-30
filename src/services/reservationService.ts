import { pool } from '../db/pool';
import { CreateReservationInput, Reservation, ReservationStatus } from '../types/domain';

export class ReservationError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode: number, code: string) {
    super(message);
    this.name = 'ReservationError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

interface ReservationRow {
  id: number;
  charger_id: number;
  charger_code?: string;
  charger_name?: string;
  charger_location?: string;
  start_time: Date | string;
  end_time: Date | string;
  duration_hours: number;
  status: ReservationStatus;
  created_at: Date | string;
}

export function resolveReservationStatus(
  status: ReservationStatus,
  endTime: Date | string,
  now: Date = new Date()
): ReservationStatus {
  if (status === 'CANCELLED') {
    return 'CANCELLED';
  }
  if (new Date(endTime).getTime() <= now.getTime()) {
    return 'COMPLETED';
  }
  return 'ACTIVE';
}

function mapReservationRow(row: ReservationRow, now: Date = new Date()): Reservation {
  return {
    id: row.id,
    chargerId: row.charger_id,
    chargerCode: row.charger_code,
    chargerName: row.charger_name,
    chargerLocation: row.charger_location,
    startTime: new Date(row.start_time).toISOString(),
    endTime: new Date(row.end_time).toISOString(),
    durationHours: row.duration_hours,
    status: resolveReservationStatus(row.status, row.end_time, now),
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export function hasTimeOverlap(
  startA: Date,
  endA: Date,
  startB: Date,
  endB: Date
): boolean {
  return startA.getTime() < endB.getTime() && endA.getTime() > startB.getTime();
}

export class ReservationService {
  async listReservations(): Promise<Reservation[]> {
    const result = await pool.query<ReservationRow>(
      `
      SELECT
        r.id,
        r.charger_id,
        c.code AS charger_code,
        c.name AS charger_name,
        c.location AS charger_location,
        r.start_time,
        r.end_time,
        r.duration_hours,
        r.status,
        r.created_at
      FROM reservations r
      JOIN chargers c ON c.id = r.charger_id
      ORDER BY r.start_time ASC, r.id ASC
      `
    );

    const now = new Date();
    return result.rows.map((row) => mapReservationRow(row, now));
  }

  async createReservation(
    input: CreateReservationInput,
    now: Date = new Date()
  ): Promise<Reservation> {
    const chargerId = Number(input.chargerId);
    const durationHours = Number(input.durationHours);

    if (!Number.isInteger(chargerId) || chargerId <= 0) {
      throw new ReservationError('Invalid charger ID', 400, 'INVALID_CHARGER');
    }

    if (!Number.isInteger(durationHours) || durationHours < 1 || durationHours > 6) {
      throw new ReservationError(
        'Charging time must be between 1 and 6 full hours',
        400,
        'INVALID_DURATION'
      );
    }

    const startDate = new Date(input.startTime);
    if (!input.startTime || Number.isNaN(startDate.getTime())) {
      throw new ReservationError('Invalid start date and time', 400, 'INVALID_START_TIME');
    }

    // Reservations cannot start in the past (allow 1 minute for request delays)
    const minAllowedStart = new Date(now.getTime() - 60 * 1000);
    if (startDate.getTime() < minAllowedStart.getTime()) {
      throw new ReservationError(
        'Reservation cannot start in the past',
        400,
        'START_IN_PAST'
      );
    }

    const endDate = new Date(startDate.getTime() + durationHours * 60 * 60 * 1000);

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const chargerResult = await client.query<{
        id: number;
        code: string;
        name: string;
        location: string;
      }>(
        `
        SELECT id, code, name, location
        FROM chargers
        WHERE id = $1
        `,
        [chargerId]
      );

      if (chargerResult.rowCount === 0) {
        throw new ReservationError('Selected charger does not exist', 404, 'CHARGER_NOT_FOUND');
      }

      // Lock this charger's active reservations while checking and inserting
      const existingResult = await client.query<{
        id: number;
        start_time: Date;
        end_time: Date;
      }>(
        `
        SELECT id, start_time, end_time
        FROM reservations
        WHERE charger_id = $1
          AND status = 'ACTIVE'
          AND start_time < $3
          AND end_time > $2
        FOR UPDATE
        `,
        [chargerId, startDate.toISOString(), endDate.toISOString()]
      );

      if ((existingResult.rowCount ?? 0) > 0) {
        throw new ReservationError(
          'The selected time for this charger is already occupied',
          409,
          'OVERLAPPING_RESERVATION'
        );
      }

      const insertResult = await client.query<ReservationRow>(
        `
        INSERT INTO reservations (charger_id, start_time, end_time, duration_hours, status)
        VALUES ($1, $2, $3, $4, 'ACTIVE')
        RETURNING id, charger_id, start_time, end_time, duration_hours, status, created_at
        `,
        [chargerId, startDate.toISOString(), endDate.toISOString(), durationHours]
      );

      await client.query('COMMIT');

      const charger = chargerResult.rows[0];
      return mapReservationRow({
        ...insertResult.rows[0],
        charger_code: charger.code,
        charger_name: charger.name,
        charger_location: charger.location,
      });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async cancelReservation(reservationId: number): Promise<Reservation> {
    const id = Number(reservationId);
    if (!Number.isInteger(id) || id <= 0) {
      throw new ReservationError('Invalid reservation ID', 400, 'INVALID_ID');
    }

    const result = await pool.query<ReservationRow>(
      `
      UPDATE reservations
      SET status = 'CANCELLED'
      WHERE id = $1
      RETURNING id, charger_id, start_time, end_time, duration_hours, status, created_at
      `,
      [id]
    );

    if (result.rowCount === 0) {
      throw new ReservationError('Reservation with the provided ID does not exist', 404, 'RESERVATION_NOT_FOUND');
    }

    return mapReservationRow(result.rows[0]);
  }
}
import { pool } from '../db/pool';
import { Charger } from '../types/domain';

interface ChargerRow {
  id: number;
  code: string;
  name: string;
  location: string;
  power_kw: number;
}

function mapChargerRow(row: ChargerRow): Charger {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    location: row.location,
    powerKw: row.power_kw,
  };
}

export class ChargerService {
  async listChargers(): Promise<Charger[]> {
    const result = await pool.query<ChargerRow>(
      `
      SELECT id, code, name, location, power_kw
      FROM chargers
      ORDER BY id ASC
      `
    );
    return result.rows.map(mapChargerRow);
  }
}
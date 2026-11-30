import { Request, Response } from 'express';
import { ChargerService } from '../services/chargerService';

const chargerService = new ChargerService();

export async function getChargersHandler(_req: Request, res: Response): Promise<void> {
  try {
    const chargers = await chargerService.listChargers();
    res.status(200).json({ chargers });
  } catch {
    res.status(500).json({ error: 'Internal server error while retrieving chargers' });
  }
}
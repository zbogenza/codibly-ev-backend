import { Request, Response } from 'express';
import { ExternalApiError } from '../clients/carbonIntensityClient';
import { EnergyService } from '../services/energyService';

const energyService = new EnergyService();

export async function getEnergyMixHandler(_req: Request, res: Response): Promise<void> {
  try {
    const mix = await energyService.getThreeDayMix();
    res.status(200).json(mix);
  } catch (error) {
    if (error instanceof ExternalApiError) {
      res.status(error.statusCode).json({ error: error.message });
      return;
    }
    res.status(500).json({ error: 'Internal server error while retrieving the energy mix' });
  }
}

export async function getOptimalWindowHandler(req: Request, res: Response): Promise<void> {
  const rawHours = req.query.hours;
  const parsedHours = Number(rawHours);

  if (
    rawHours === undefined ||
    String(rawHours).trim() === '' ||
    !Number.isInteger(parsedHours) ||
    parsedHours < 1 ||
    parsedHours > 6
  ) {
    res.status(400).json({
      error: 'The "hours" parameter must be an integer from 1 to 6',
    });
    return;
  }

  try {
    const windowResult = await energyService.getOptimalChargingWindow(parsedHours);
    res.status(200).json(windowResult);
  } catch (error) {
    if (error instanceof ExternalApiError) {
      res.status(error.statusCode).json({ error: error.message });
      return;
    }
    if (error instanceof Error && error.message === 'INSUFFICIENT_INTERVALS') {
      res.status(422).json({
        error: 'There are not enough API time intervals to determine a charging window',
      });
      return;
    }
    res.status(500).json({ error: 'Internal server error while determining the charging window' });
  }
}
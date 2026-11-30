import { Request, Response } from 'express';
import { ReservationError, ReservationService } from '../services/reservationService';

const reservationService = new ReservationService();

export async function getReservationsHandler(_req: Request, res: Response): Promise<void> {
  try {
    const reservations = await reservationService.listReservations();
    res.status(200).json({ reservations });
  } catch {
    res.status(500).json({ error: 'Internal server error while retrieving reservations' });
  }
}

export async function createReservationHandler(req: Request, res: Response): Promise<void> {
  try {
    const reservation = await reservationService.createReservation({
      chargerId: req.body?.chargerId,
      startTime: req.body?.startTime,
      durationHours: req.body?.durationHours,
    });
    res.status(201).json(reservation);
  } catch (error) {
    if (error instanceof ReservationError) {
      res.status(error.statusCode).json({ error: error.message, code: error.code });
      return;
    }
    res.status(500).json({ error: 'Internal server error while creating a reservation' });
  }
}

export async function cancelReservationHandler(req: Request, res: Response): Promise<void> {
  try {
    const id = Number(req.params.id);
    const reservation = await reservationService.cancelReservation(id);
    res.status(200).json(reservation);
  } catch (error) {
    if (error instanceof ReservationError) {
      res.status(error.statusCode).json({ error: error.message, code: error.code });
      return;
    }
    res.status(500).json({ error: 'Internal server error while cancelling a reservation' });
  }
}
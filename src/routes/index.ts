import { Router } from 'express';
import { getChargersHandler } from '../controllers/chargerController';
import { getEnergyMixHandler, getOptimalWindowHandler } from '../controllers/energyController';
import {
  cancelReservationHandler,
  createReservationHandler,
  getReservationsHandler,
} from '../controllers/reservationController';

export const apiRouter = Router();

apiRouter.get('/energy/mix', getEnergyMixHandler);
apiRouter.get('/energy/optimal-window', getOptimalWindowHandler);

apiRouter.get('/chargers', getChargersHandler);
apiRouter.get('/reservations', getReservationsHandler);
apiRouter.post('/reservations', createReservationHandler);
apiRouter.patch('/reservations/:id/cancel', cancelReservationHandler);
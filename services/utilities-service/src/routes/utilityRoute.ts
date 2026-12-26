import { Router } from 'express'
import {
  createTopupHandler,
  getOrderHandler,
  lookupBillHandler,
  payBillHandler
} from '../controllers/utilityController'
import {
  createTravelBookingHandler,
  getTravelBookingHandler,
  listTravelBookingsHandler,
  listTravelRoutesHandler,
  listTravelSeatsHandler
} from '../controllers/travelController'
import type { PaymentClient } from '../types/utility'

export function createUtilityRouter(paymentClient: PaymentClient): Router {
  const router = Router()
  router.post('/topup', createTopupHandler(paymentClient))
  router.get('/orders/:id', getOrderHandler)
  router.get('/bills/lookup', lookupBillHandler)
  router.post('/bills/pay', payBillHandler(paymentClient))
  router.get('/travel/routes', listTravelRoutesHandler)
  router.get('/travel/seats', listTravelSeatsHandler)
  router.get('/travel/bookings', listTravelBookingsHandler)
  router.get('/travel/bookings/:id', getTravelBookingHandler)
  router.post('/travel/bookings', createTravelBookingHandler(paymentClient))
  return router
}

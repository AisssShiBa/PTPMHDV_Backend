import { Router } from 'express';
import { requireGateway } from 'finvault-internal-auth';
import { attachRequestId } from '../middlewares/requestId';
import { validate } from '../middlewares/validate';
import * as voucherController from '../controllers/voucher.controller';
import * as schemas from '../validations/voucher.validation';

const router = Router();

router.get(
  '/me',
  requireGateway,
  attachRequestId,
  validate(schemas.listMyVouchersSchema),
  voucherController.listMine
);

router.post(
  '/preview',
  requireGateway,
  attachRequestId,
  validate(schemas.previewVoucherSchema),
  voucherController.preview
);

// Nhận voucher 
router.post(
  '/:code/claim',
  requireGateway,
  attachRequestId,
  validate(schemas.claimVoucherSchema),
  voucherController.claim
);

router.get(
  '/',
  requireGateway,
  attachRequestId,
  validate(schemas.listAvailableVouchersSchema),
  voucherController.listAvailable
);

export default router;

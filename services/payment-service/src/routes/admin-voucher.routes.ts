import { Router } from 'express';
import { requireGateway, requireRole } from 'finvault-internal-auth';
import { attachRequestId } from '../middlewares/requestId';
import { validate } from '../middlewares/validate';
import * as adminVoucherController from '../controllers/admin-voucher.controller';
import * as schemas from '../validations/admin-voucher.validation';

const router = Router();

// Phân quyền 2 lớp ở tầng service:
//   1. Bắt buộc qua API Gateway (xác thực ES256 x-gateway-token)
//   2. Bắt buộc role ADMIN trong token
router.use(requireGateway);
router.use(requireRole('ADMIN'));
router.use(attachRequestId);

// Các router cho admin  POST /, GET /, PATCH /:id/status
router.post('/', validate(schemas.createAdminVoucherSchema), adminVoucherController.createVoucher);
router.get('/', validate(schemas.listAdminVouchersSchema), adminVoucherController.listVouchers);
router.patch(
  '/:id/status',
  validate(schemas.updateAdminVoucherStatusSchema),
  adminVoucherController.updateVoucherStatus
);

export default router;

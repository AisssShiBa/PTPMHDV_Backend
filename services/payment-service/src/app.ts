import './config/secrets';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import paymentRoutes from './routes/payment.routes';
import voucherRoutes from './routes/voucher.routes';
import adminVoucherRoutes from './routes/admin-voucher.routes';
import fundingVnpayRoutes from './funding/routes/vnpay.routes';
import fundingPayosRoutes from './funding/routes/payos.routes';
import fundingCashOutRoutes from './funding/routes/cashout.routes';
import mockPayoutRoutes from './funding/routes/mock-payout.internal.routes';
import internalPayoutRoutes from './funding/routes/payout.internal.routes';
import { errorHandler } from './middlewares/errorHandler';
import { requireInternalAuth } from './middlewares/internalAuth';
import { attachRequestId } from './middlewares/requestId';
import { validate } from './middlewares/validate';
import { paramIdSchema } from './validations/payment.validation';
import * as paymentController from './controllers/payment.controller';

const app = express();

app.use(helmet());
app.use(cors({
  origin: 'http://localhost:5173',
  credentials: true
}));
app.use(morgan('dev'));
app.use(express.json());

app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'payment-service' }));

// Route nội bộ theo đúng yêu cầu P0-2: /internal/payments/:id/confirm
app.post('/internal/payments/:id/confirm', requireInternalAuth, attachRequestId, validate(paramIdSchema), paymentController.internalConfirm);

// Mock bank control surface lives under /internal, outside every gateway mount.
app.use('/internal/mock-payout', mockPayoutRoutes);
// Internal payout disbursement bridge for sibling services (e.g. merchant-service).
app.use('/internal/payouts', internalPayoutRoutes);

app.use('/api/payments', paymentRoutes);
app.use('/api/vouchers', voucherRoutes);
app.use('/api/admin/vouchers', adminVoucherRoutes);
app.use('/api/funding/vnpay', fundingVnpayRoutes);
app.use('/api/funding/payos', fundingPayosRoutes);
app.use('/api/funding/cash-out', fundingCashOutRoutes);

app.use(errorHandler);

export default app;

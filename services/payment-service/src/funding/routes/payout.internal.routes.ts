import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { requireInternalAuth } from '../../middlewares/internalAuth';
import { attachRequestId } from '../../middlewares/requestId';
import { validate } from '../../middlewares/validate';
import { PayoutClient, resolvePayoutProvider } from '../clients/payout.client';

const router = Router();
const payoutClient = new PayoutClient();

const executePayoutSchema = z.object({
  body: z.object({
    referenceId: z.string().trim().min(4).max(100),
    amount: z.string().trim().regex(/^[1-9]\d{0,11}$/, 'Amount must be a positive integer VND value'),
    bankBin: z.string().trim().regex(/^\d{6}$/, 'Bank BIN must be 6 digits'),
    accountNumber: z.string().trim().regex(/^[A-Za-z0-9]{4,30}$/, 'Account number must be 4-30 alphanumeric characters'),
  }).strict(),
});

const queryPayoutSchema = z.object({
  params: z.object({
    referenceId: z.string().trim().min(4).max(100),
  }),
});

router.use(requireInternalAuth);
router.use(attachRequestId);

// POST ./internal/payouts: thực hiện lệnh chi tiền ra tài khoản ngân hàng
router.post('/', validate(executePayoutSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { referenceId, amount, bankBin, accountNumber } = req.body as {
      referenceId: string;
      amount: string;
      bankBin: string;
      accountNumber: string;
    };
    const outcome = await payoutClient.payout(referenceId, amount, { bankBin, accountNumber });
    return res.status(200).json({
      success: true,
      message: 'Payout request processed',
      data: {
        provider: resolvePayoutProvider(),
        ...outcome,
      },
    });
  } catch (err) {
    return next(err);
  }
});

// GET /internal/payouts/:referenceId: để truy vấn/ đối soát trạng thái hiện
// tại của một lệnh chi tiền đã gửi.
router.get('/:referenceId', validate(queryPayoutSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const outcome = await payoutClient.query(String(req.params.referenceId));
    return res.status(200).json({
      success: true,
      message: 'Payout status queried',
      data: {
        provider: resolvePayoutProvider(),
        outcome,
      },
    });
  } catch (err) {
    return next(err);
  }
});

export default router;

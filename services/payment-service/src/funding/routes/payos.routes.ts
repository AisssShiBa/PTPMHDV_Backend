import { Router } from 'express';
import * as topupController from '../../controllers/topup.controller';

const router = Router();

// Public webhook endpoint: authenticated by the payOS HMAC-SHA256 signature
// using PAYOS_CHECKSUM_KEY inside TopupService.handlePayosWebhook.
router.post('/webhook', topupController.payosWebhook);

export default router;

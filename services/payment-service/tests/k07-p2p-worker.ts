import { randomUUID } from 'node:crypto';
import { P2pService } from '../src/services/p2p.service';
import { WalletClient } from '../src/clients/wallet.client';
import { PaymentType } from '../src/utils/enums';

async function run() {
  const senderId = process.env.K07_SENDER_ID!;
  const receiverId = process.env.K07_RECEIVER_ID!;
  const amount = process.env.K07_AMOUNT || '60000';
  const walletUrl = process.env.WALLET_SERVICE_URL!;
  const workerIndex = process.env.K07_WORKER_INDEX || '0';

  const walletClient = new WalletClient(walletUrl);
  const p2p = new P2pService(walletClient);

  try {
    const { payment } = await p2p.checkout({
      userId: senderId,
      destinationUserId: receiverId,
      destinationOwnerType: 'USER',
      amount,
      type: PaymentType.WALLET_TRANSFER,
      idempotencyKey: `k07_mp_${workerIndex}_${randomUUID()}`,
    });

    const confirmed = await p2p.confirm(payment.id, senderId, {
      jti: randomUUID(),
      sub: senderId,
      paymentId: payment.id,
      amount,
    } as any);

    process.send?.({ ok: confirmed.status === 'SUCCESS', status: confirmed.status });
  } catch (err: any) {
    process.send?.({ ok: false, code: err?.code || 'ERROR', message: err?.message });
  }
  process.exit(0);
}

void run();

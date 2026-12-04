import { Request, Response } from 'express';
import { WalletService } from '../services/wallet.service';
import { LedgerService } from '../services/ledger.service';
import { WalletAdminService } from '../services/wallet-admin.service';
import { ReconciliationService } from '../services/reconciliation.service';
import { walletView } from '../utils/wallet.helpers';
import { OwnerType } from '@prisma/client';

const walletService = new WalletService();
const ledgerService = new LedgerService();
const walletAdminService = new WalletAdminService(ledgerService);
const reconciliationService = new ReconciliationService();

// Khoá người dùng theo userId.
export const lock = async (req: Request, res: Response) => {
  const userId = req.params.userId as string;
  const ownerType = (req.query.ownerType as string as OwnerType) || OwnerType.USER;
  const wallet = await walletAdminService.setLock(userId, true, ownerType);
  res.json({ success: true, data: walletView(wallet) });
};

// Mở khóa người dùng theo userId.
// - Về thực chất autherId chiếu đến wallet.userId đối với ví USER/
// - Đối với ví merchant thì wallet.userId sẽ lấy trường id của bảng merchant tại service MERCHANT, đồng thời authUserID hiện tại sẽ trỏ đến ownerId
export const unlock = async (req: Request, res: Response) => {
  const userId = req.params.userId as string;
  // Hệ thống sẽ có 3 loại ví USER, MERCHANT, SYSTEM:
  //  - Không truyền ownerType hoặc type = USER -> Hệ thống sẽ khóa ví cá nhân.
  //  - type = MERCHANT -> Hệ thống khóa ví merchant, ví User (Cá nhân) sẽ không bị ảnh hưởng.
  //  - type = SYSTEM -> vì ví hệ thống không có userId nên sẽ không khớp và trả 404.
  const ownerType = (req.query.ownerType as string as OwnerType) || OwnerType.USER;
  const wallet = await walletAdminService.setLock(userId, false, ownerType);
  res.json({ success: true, data: walletView(wallet) });
};

export const adjust = async (req: Request, res: Response) => {
  const userId = req.params.userId as string;
  const ownerType = (req.query.ownerType as string as OwnerType) || OwnerType.USER;
  const result = await walletAdminService.adjust(userId, req.body, ownerType);
  res.json({ success: true, data: {
    userWallet: walletView(
      result.sourceWallet.userId === userId ? result.sourceWallet : result.destinationWallet
    ),
    transactionId: result.transactionId,
    replayed: result.replayed
  } });
};

export const list = async (req: Request, res: Response) => {
  const result = await walletService.listWallets(req.query as any);
  res.json({ success: true, data: {
    items: result.wallets.map(walletView),
    total: result.total,
    page: result.page,
    limit: result.limit
  } });
};

export const reconciliation = async (req: Request, res: Response) => {
  let mode: 'quick' | 'full' = 'quick';
  if (req.query.mode !== undefined) {
    const qMode = String(req.query.mode).toLowerCase();
    if (qMode !== 'quick' && qMode !== 'full') {
      return res.status(400).json({
        success: false,
        error: {
          code: 'INVALID_MODE',
          message: "mode must be 'quick' or 'full'",
        },
      });
    }
    mode = qMode as 'quick' | 'full';
  } else if (req.query.isFull === 'true') {
    mode = 'full';
  }

  const report = await reconciliationService.runReconciliation(mode);
  return res.json({ 
    success: true, 
    data: report 
  });
};

export const listReports = async (req: Request, res: Response) => {
  const cursor = req.query.cursor ? String(req.query.cursor) : undefined;
  const limit = req.query.limit ? Number(req.query.limit) : undefined;
  const page = req.query.page ? Number(req.query.page) : undefined;
  const includeAnomalies = req.query.includeAnomalies === 'true';

  const result = await reconciliationService.listReports({
    cursor,
    limit,
    page,
    includeAnomalies,
  });

  return res.json({
    success: true,
    data: result,
  });
};

export const getReport = async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const report = await reconciliationService.getReportById(id);
  return res.json({
    success: true,
    data: report,
  });
};

export const adjustAnomaly = async (req: Request, res: Response) => {
  const anomalyId = req.params.id as string;
  const { reason, direction, amount, referenceId } = req.body || {};
  const adminId = (req as any).auth?.userId || (req.headers['x-user-id'] as string) || 'ADMIN';

  const result = await reconciliationService.adjustAnomaly(
    anomalyId,
    { reason, direction, amount, referenceId },
    adminId
  );
  return res.json({
    success: true,
    data: result,
  });
};

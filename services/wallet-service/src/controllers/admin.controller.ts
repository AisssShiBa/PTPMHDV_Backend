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

// Điều chỉnh số dư ví thủ công cho một USER or MERCHANT. 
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

// Lấy danh sách tất cả các ví trong hệ thống dành cho người dùng role Admin.
export const list = async (req: Request, res: Response) => {
  const result = await walletService.listWallets(req.query as any);
  res.json({ success: true, data: {
    items: result.wallets.map(walletView),
    total: result.total,
    page: result.page,
    limit: result.limit
  } });
};

// Chạy đối soát kế toán toàn hệ thống ví.
// Sai lệch dữ liệu (anomalies) -> lưu báo cáo database -> trả kết quả. 
export const reconciliation = async (req: Request, res: Response) => {
  /*
  Quick:
    - So sánh Wallet.balance hiện tại với trường balanceAfter của dòng LedgerEntry mưới nhất của mỗi ví.
  Full:
    - Tính lại SUM(CREDIT - DEBIT) trên toàn bộ lịch sử LedgerEntry của từng ví rồi so với Wallet.balance.
  -> Lệch > 0.01 -> Ghi bất thường BALANCE_DRIFT  (Lưu BALANCE_DRIFT_QUICK hoặc BALANCE_DRIFT_FULL).
  */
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

// Lấy danh sách lịch sử các báo cáo đối soát đã từng chạy.
export const listReports = async (req: Request, res: Response) => {
  // Phân trang kiểu cursor-based lấy từ nextCursor của lần gọi trước.
  const cursor = req.query.cursor ? String(req.query.cursor) : undefined;
  // Số bản ghi mỗi trang.
  const limit = req.query.limit ? Number(req.query.limit) : undefined;
  // Phân trang kiểu offset-based.
  const page = req.query.page ? Number(req.query.page) : undefined;
  // True để load kèm danh sách anomalies chi tiết trong từng báo cáo, false thì rỗng giúp payload nhẹ hơn.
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

// Lấy báo cáo đối soát theo id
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
  // Lấy req.auth.userId fallback sang header x-user-id, cuối cùng là 'ADMIN'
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

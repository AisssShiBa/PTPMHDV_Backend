import { Request, Response } from 'express';
import { VoucherService } from '../services/voucher.service';
import { VoucherStatus } from '../utils/enums';

const voucherService = new VoucherService();

// Tạo voucher
export const createVoucher = async (req: Request, res: Response) => {
  const data = await voucherService.createAdminVoucher(req.body);
  res.status(201).json({ success: true, data });
};

// Lấy danh sách voucher cho admin
export const listVouchers = async (req: Request, res: Response) => {
  const { status, search } = req.query as {
    status?: VoucherStatus;
    search?: string;
  };
  const data = await voucherService.listAdminVouchers({ status, search });
  res.json({ success: true, data });
};

// Cập nhật trạng thái voucher
export const updateVoucherStatus = async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const { status } = req.body as { status: VoucherStatus };
  const data = await voucherService.updateAdminVoucherStatus(id, status);
  res.json({ success: true, data });
};

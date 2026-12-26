import { Request, Response } from 'express';
import { VoucherService } from '../services/voucher.service';
import { UserVoucherStatus } from '../utils/enums';

const voucherService = new VoucherService();

export const listAvailable = async (req: Request, res: Response) => {
  const userId = req.auth!.userId;
  const { paymentType } = req.query as { paymentType?: string };
  const data = await voucherService.listAvailableVouchers(userId, paymentType);
  res.json({ success: true, data });
};

export const claim = async (req: Request, res: Response) => {
  const userId = req.auth!.userId;
  const code = String(req.params.code);
  const data = await voucherService.claimVoucher(userId, code);
  res.status(201).json({ success: true, data });
};

export const listMine = async (req: Request, res: Response) => {
  const userId = req.auth!.userId;
  const { status, paymentType, amount } = req.query as {
    status?: UserVoucherStatus;
    paymentType?: string;
    amount?: string;
  };
  const data = await voucherService.listMyVouchers(userId, { status, paymentType, amount });
  res.json({ success: true, data });
};

export const preview = async (req: Request, res: Response) => {
  const userId = req.auth!.userId;
  const { voucherCode, paymentType, amount } = req.body as {
    voucherCode: string;
    paymentType: string;
    amount: string;
  };
  const data = await voucherService.previewVoucher(userId, { voucherCode, paymentType, amount });
  res.json({ success: true, data });
};

import { LedgerDirection, OwnerType, SystemWalletCode, TransferType } from '@prisma/client';

export interface CreateWalletDto {
  userId: string;
  ownerType?: OwnerType;
  currency?: string;
}

export interface CreditDto {
  amount: string;
  referenceId: string;
  transferType?: TransferType;
  systemCode?: SystemWalletCode;
  note?: string;
}

export interface DebitDto {
  amount: string;
  referenceId: string;
  transferType?: TransferType;
  systemCode?: SystemWalletCode;
  note?: string;
}

export interface TransferDto {
  fromUserId: string;
  fromOwnerType?: OwnerType;
  toUserId: string;
  toOwnerType?: OwnerType;
  amount: string;
  referenceId: string;
  transferType?: TransferType;
  note?: string;
}

export interface CreateHoldDto {
  amount: string;
  referenceId: string;
  expiresAt: string;
  destinationUserId: string;
  destinationOwnerType?: OwnerType;
}

export interface CaptureHoldDto {
  referenceId: string;
  subsidyAmount?: string;
}

export interface PromoSettleDto {
  referenceId: string;
  amount: string;
  destinationUserId?: string;
  destinationOwnerType?: 'MERCHANT' | 'SYSTEM';
  note?: string;
}

export interface PromoRefundDto {
  referenceId: string;
  originalReferenceId: string;
  amount: string;
  destinationUserId?: string;
  destinationOwnerType?: 'MERCHANT' | 'SYSTEM';
  note?: string;
}

export interface AdjustDto {
  amount: string;
  direction: LedgerDirection;
  referenceId: string;
  reason: string;
}

export interface HistoryQueryDto {
  ownerType?: OwnerType;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}

export interface ListWalletsDto {
  userId?: string;
  ownerType?: OwnerType;
  status?: string;
  page?: number;
  limit?: number;
}

import type { DashboardStats } from '../types'
import { AuditService } from './auditService'
import { KycService, type UserKycRecord } from './kycService'
import { MerchantAdminService, type MerchantRecord } from './merchantAdminService'

function totalElements(page: { totalElements: number }): number {
  if (!Number.isSafeInteger(page?.totalElements) || page.totalElements < 0) {
    throw new Error('Dịch vụ trả về tổng số hồ sơ không hợp lệ')
  }
  return page.totalElements
}

export const DashboardService = {
  getOverviewStats: async (requestId: string): Promise<DashboardStats> => {
    const countUsers = (status: UserKycRecord['kycStatus']) =>
      KycService.getKycList({ status, limit: 1 }, requestId).then(totalElements)
    const countMerchants = (status: MerchantRecord['status']) =>
      MerchantAdminService.getMerchantList({ status, limit: 1 }, requestId).then(totalElements)

    const [none, pending, approved, rejected, merchantPending, merchantApproved, merchantRejected, audits] =
      await Promise.all([
        countUsers('NONE'),
        countUsers('PENDING'),
        countUsers('APPROVED'),
        countUsers('REJECTED'),
        countMerchants('PENDING'),
        countMerchants('APPROVED'),
        countMerchants('REJECTED'),
        AuditService.getStats()
      ])

    return {
      users: {
        total: none + pending + approved + rejected,
        kycBreakdown: { none, pending, approved, rejected }
      },
      merchants: {
        total: merchantPending + merchantApproved + merchantRejected,
        statusBreakdown: { pending: merchantPending, approved: merchantApproved, rejected: merchantRejected }
      },
      audits
    }
  }
}

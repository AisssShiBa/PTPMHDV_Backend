import crypto from 'crypto'
import type { PrismaClient } from '@prisma/client'
import { HttpError } from '../utils/errors'
import {
  DEFAULT_SEED_CUSTOMERS,
  formatPeriod,
  generateReasonableBillAmount,
  type SeedCustomer,
  type SupportedProvider,
} from './billGenerator'

export type BillStatus = 'UNPAID' | 'PAID'

export type BillRecord = {
  id: string
  provider: string
  customerCode: string
  customerName: string
  period: string
  amount: string
  status: BillStatus
  utilityOrderId: string | null
  providerRef: string | null
  paidAt: Date | null
  createdAt: Date
}

export interface BillRepository {
  findLatestBill(provider: string, customerCode: string): Promise<BillRecord | null>
  findLatestUnpaid(provider: string, customerCode: string): Promise<BillRecord | null>
  findByUtilityOrderId(orderId: string): Promise<BillRecord | null>
  listDistinctCustomers(): Promise<SeedCustomer[]>
  createBill(input: {
    provider: string
    customerCode: string
    customerName: string
    period: string
    amount: string
  }): Promise<BillRecord>
  markPaid(input: {
    id: string
    utilityOrderId: string
    providerRef: string
    paidAt: Date
  }): Promise<BillRecord>
}

export class PrismaBillRepository implements BillRepository {
  constructor(private readonly prisma: PrismaClient) {}

  private toRecord(row: {
    id: string
    provider: string
    customerCode: string
    customerName: string
    period: string
    amount: { toString(): string }
    status: 'UNPAID' | 'PAID'
    utilityOrderId: string | null
    providerRef: string | null
    paidAt: Date | null
    createdAt: Date
  }): BillRecord {
    return {
      ...row,
      amount: row.amount.toString().replace(/\.00$/, ''),
    }
  }

  async findLatestBill(provider: string, customerCode: string): Promise<BillRecord | null> {
    const row = await this.prisma.bill.findFirst({
      where: { provider, customerCode },
      orderBy: { createdAt: 'desc' },
    })
    return row ? this.toRecord(row) : null
  }

  async findLatestUnpaid(provider: string, customerCode: string): Promise<BillRecord | null> {
    const row = await this.prisma.bill.findFirst({
      where: { provider, customerCode, status: 'UNPAID' },
      orderBy: { createdAt: 'desc' },
    })
    return row ? this.toRecord(row) : null
  }

  async findByUtilityOrderId(orderId: string): Promise<BillRecord | null> {
    const row = await this.prisma.bill.findUnique({ where: { utilityOrderId: orderId } })
    return row ? this.toRecord(row) : null
  }

  async listDistinctCustomers(): Promise<SeedCustomer[]> {
    const rows = await this.prisma.bill.findMany({
      distinct: ['provider', 'customerCode'],
      select: { provider: true, customerCode: true, customerName: true },
    })
    return rows.map((r) => ({
      provider: r.provider as SupportedProvider,
      customerCode: r.customerCode,
      customerName: r.customerName,
    }))
  }

  async createBill(input: {
    provider: string
    customerCode: string
    customerName: string
    period: string
    amount: string
  }): Promise<BillRecord> {
    const row = await this.prisma.bill.create({
      data: {
        provider: input.provider,
        customerCode: input.customerCode,
        customerName: input.customerName,
        period: input.period,
        amount: input.amount,
        status: 'UNPAID',
      },
    })
    return this.toRecord(row)
  }

  async markPaid(input: {
    id: string
    utilityOrderId: string
    providerRef: string
    paidAt: Date
  }): Promise<BillRecord> {
    const row = await this.prisma.bill.update({
      where: { id: input.id },
      data: {
        status: 'PAID',
        utilityOrderId: input.utilityOrderId,
        providerRef: input.providerRef,
        paidAt: input.paidAt,
      },
    })
    return this.toRecord(row)
  }
}

export class InMemoryBillRepository implements BillRepository {
  private readonly rows: BillRecord[] = []

  async findLatestBill(provider: string, customerCode: string): Promise<BillRecord | null> {
    const matches = this.rows.filter((r) => r.provider === provider && r.customerCode === customerCode)
    return matches.length ? matches[matches.length - 1] : null
  }

  async findLatestUnpaid(provider: string, customerCode: string): Promise<BillRecord | null> {
    const matches = this.rows.filter(
      (r) => r.provider === provider && r.customerCode === customerCode && r.status === 'UNPAID'
    )
    return matches.length ? matches[matches.length - 1] : null
  }

  async findByUtilityOrderId(orderId: string): Promise<BillRecord | null> {
    return this.rows.find((r) => r.utilityOrderId === orderId) ?? null
  }

  async listDistinctCustomers(): Promise<SeedCustomer[]> {
    const seen = new Set<string>()
    const out: SeedCustomer[] = []
    for (const r of this.rows) {
      const key = `${r.provider}:${r.customerCode}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push({
        provider: r.provider as SupportedProvider,
        customerCode: r.customerCode,
        customerName: r.customerName,
      })
    }
    return out
  }

  async createBill(input: {
    provider: string
    customerCode: string
    customerName: string
    period: string
    amount: string
  }): Promise<BillRecord> {
    const dup = this.rows.find(
      (r) => r.provider === input.provider && r.customerCode === input.customerCode && r.period === input.period
    )
    if (dup) throw new Error('DUPLICATE_BILL_PERIOD')
    const row: BillRecord = {
      id: crypto.randomUUID(),
      provider: input.provider,
      customerCode: input.customerCode,
      customerName: input.customerName,
      period: input.period,
      amount: input.amount,
      status: 'UNPAID',
      utilityOrderId: null,
      providerRef: null,
      paidAt: null,
      createdAt: new Date(),
    }
    this.rows.push(row)
    return row
  }

  async markPaid(input: {
    id: string
    utilityOrderId: string
    providerRef: string
    paidAt: Date
  }): Promise<BillRecord> {
    const row = this.rows.find((r) => r.id === input.id)
    if (!row) throw new Error('BILL_NOT_FOUND')
    row.status = 'PAID'
    row.utilityOrderId = input.utilityOrderId
    row.providerRef = input.providerRef
    row.paidAt = input.paidAt
    return row
  }
}

export class BillProviderService {
  constructor(
    private readonly repo: BillRepository,
    private readonly customers: SeedCustomer[] = DEFAULT_SEED_CUSTOMERS
  ) {}

  async generatePeriodicBills(now = new Date(), rng = Math.random): Promise<BillRecord[]> {
    const created: BillRecord[] = []
    const period = formatPeriod(now)
    const dbCustomers = await this.repo.listDistinctCustomers()
    const merged = new Map<string, SeedCustomer>()
    for (const c of [...this.customers, ...dbCustomers]) {
      merged.set(`${c.provider}:${c.customerCode}`, c)
    }

    for (const customer of merged.values()) {
      const unpaid = await this.repo.findLatestUnpaid(customer.provider, customer.customerCode)
      if (unpaid) continue
      const amount = generateReasonableBillAmount(customer.provider as SupportedProvider, rng)
      const bill = await this.repo.createBill({
        provider: customer.provider,
        customerCode: customer.customerCode,
        customerName: customer.customerName,
        period,
        amount,
      })
      created.push(bill)
    }
    return created
  }

  async lookup(provider: string, customerCode: string) {
    if (!/^[A-Za-z0-9._-]{2,32}$/.test(provider)) {
      throw new HttpError(400, 'INVALID_PROVIDER', 'Mã nhà cung cấp không hợp lệ.')
    }
    if (!/^[A-Za-z0-9._-]{2,64}$/.test(customerCode)) {
      throw new HttpError(400, 'INVALID_CUSTOMER_CODE', 'Mã khách hàng không hợp lệ.')
    }

    const unpaid = await this.repo.findLatestUnpaid(provider, customerCode)
    if (unpaid) {
      return {
        provider: unpaid.provider,
        customerCode: unpaid.customerCode,
        customerName: unpaid.customerName,
        amount: unpaid.amount,
        period: unpaid.period,
        status: unpaid.status,
      }
    }

    const latest = await this.repo.findLatestBill(provider, customerCode)
    if (latest && latest.status === 'PAID') {
      throw new HttpError(409, 'BILL_ALREADY_PAID', 'Không có hóa đơn nào cần thanh toán (kỳ hiện tại đã hoàn thành).')
    }

    throw new HttpError(422, 'BILL_NOT_FOUND', 'Không có hóa đơn nào cần thanh toán.')
  }

  async payBill(input: {
    orderId: string
    providerCode: string
    customerCode: string
    amount: string
  }): Promise<{ status: 'SUCCESS'; providerRef: string }> {
    const existingOrder = await this.repo.findByUtilityOrderId(input.orderId)
    if (existingOrder && existingOrder.providerRef) {
      return { status: 'SUCCESS', providerRef: existingOrder.providerRef }
    }

    const unpaid = await this.repo.findLatestUnpaid(input.providerCode, input.customerCode)
    if (!unpaid) {
      const latest = await this.repo.findLatestBill(input.providerCode, input.customerCode)
      if (latest && latest.status === 'PAID') {
        throw new HttpError(409, 'BILL_ALREADY_PAID', 'Hóa đơn đã được thanh toán trước đó.')
      }
      throw new HttpError(422, 'BILL_NOT_FOUND', 'Không tìm thấy hóa đơn cần thanh toán.')
    }

    if (BigInt(unpaid.amount) !== BigInt(input.amount)) {
      throw new HttpError(409, 'BILL_AMOUNT_CHANGED', 'Số tiền hóa đơn không khớp.')
    }

    const providerRef = `BILL-${crypto.randomUUID()}`
    await this.repo.markPaid({
      id: unpaid.id,
      utilityOrderId: input.orderId,
      providerRef,
      paidAt: new Date(),
    })

    return { status: 'SUCCESS', providerRef }
  }

  async getOrderStatus(orderId: string): Promise<{ status: 'SUCCESS'; providerRef: string } | { status: 'FAILED'; reason: string }> {
    const paid = await this.repo.findByUtilityOrderId(orderId)
    if (paid && paid.status === 'PAID' && paid.providerRef) {
      return { status: 'SUCCESS', providerRef: paid.providerRef }
    }
    return { status: 'FAILED', reason: 'BILL_NOT_FOUND' }
  }
}

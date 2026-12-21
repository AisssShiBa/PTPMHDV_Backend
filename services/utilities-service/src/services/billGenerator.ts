export type SupportedProvider = 'EVN' | 'WATER' | 'INTERNET'

export type SeedCustomer = {
  provider: SupportedProvider
  customerCode: string
  customerName: string
}

export const DEFAULT_SEED_CUSTOMERS: SeedCustomer[] = [
  { provider: 'EVN', customerCode: 'EVN0001', customerName: 'Nguyễn Văn An' },
  { provider: 'EVN', customerCode: 'EVN0002', customerName: 'Trần Thị Bình' },
  { provider: 'EVN', customerCode: 'EVN0003', customerName: 'Lê Hoàng Cường' },
  { provider: 'EVN', customerCode: 'EVN0004', customerName: 'Phạm Minh Dũng' },
  { provider: 'EVN', customerCode: 'EVN0005', customerName: 'Hoàng Ngọc Hà' },
  { provider: 'WATER', customerCode: 'WATER0001', customerName: 'Nguyễn Văn An' },
  { provider: 'WATER', customerCode: 'WATER0002', customerName: 'Trần Thị Bình' },
  { provider: 'WATER', customerCode: 'WATER0003', customerName: 'Lê Hoàng Cường' },
  { provider: 'WATER', customerCode: 'WATER0004', customerName: 'Phạm Minh Dũng' },
  { provider: 'WATER', customerCode: 'WATER0005', customerName: 'Hoàng Ngọc Hà' },
  { provider: 'INTERNET', customerCode: 'NET0001', customerName: 'Nguyễn Văn An' },
  { provider: 'INTERNET', customerCode: 'NET0002', customerName: 'Trần Thị Bình' },
  { provider: 'INTERNET', customerCode: 'NET0003', customerName: 'Lê Hoàng Cường' },
  { provider: 'INTERNET', customerCode: 'NET0004', customerName: 'Phạm Minh Dũng' },
  { provider: 'INTERNET', customerCode: 'NET0005', customerName: 'Hoàng Ngọc Hà' },
]

const AMOUNT_RANGES_THOUSANDS: Record<SupportedProvider, { min: number; max: number }> = {
  EVN: { min: 150, max: 1500 },
  WATER: { min: 50, max: 300 },
  INTERNET: { min: 180, max: 500 },
}

export function generateReasonableBillAmount(provider: SupportedProvider, rng = Math.random): string {
  const range = AMOUNT_RANGES_THOUSANDS[provider] ?? { min: 100, max: 500 }
  const thousands = Math.floor(rng() * (range.max - range.min + 1)) + range.min
  return String(thousands * 1000)
}

export function formatPeriod(date = new Date()): string {
  const y = date.getUTCFullYear()
  const m = String(date.getUTCMonth() + 1).padStart(2, '0')
  const d = String(date.getUTCDate()).padStart(2, '0')
  const hh = String(date.getUTCHours()).padStart(2, '0')
  const mm = String(date.getUTCMinutes()).padStart(2, '0')
  return `${y}-${m}-${d}-${hh}${mm}`
}

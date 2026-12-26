export type TravelKind = 'BUS' | 'TRAIN' | 'MOVIE'

export type TravelRoute = {
  routeCode: string
  kind: TravelKind
  operator: string
  from: string
  to: string
  departTime: string
  arriveTime: string
  seatOrClass: string
  price: string
}

const TRAVEL_CATALOG: readonly TravelRoute[] = [
  // Tàu hỏa (TRAIN)
  {
    routeCode: 'TRN-SE1-SGN-HAN',
    kind: 'TRAIN',
    operator: 'Đường sắt Việt Nam - Tàu SE1 (Mô phỏng)',
    from: 'TP.HCM (Ga Sài Gòn)',
    to: 'Hà Nội (Ga Hà Nội)',
    departTime: '22:10',
    arriveTime: '05:45 (+2)',
    seatOrClass: 'Giường nằm khoang 4 điều hòa',
    price: '1250000',
  },
  {
    routeCode: 'TRN-SE3-SGN-DAD',
    kind: 'TRAIN',
    operator: 'Đường sắt Việt Nam - Tàu SE3 (Mô phỏng)',
    from: 'TP.HCM (Ga Sài Gòn)',
    to: 'Đà Nẵng (Ga Đà Nẵng)',
    departTime: '19:25',
    arriveTime: '12:15 (+1)',
    seatOrClass: 'Ngồi mềm điều hòa',
    price: '680000',
  },
  {
    routeCode: 'TRN-SNT2-SGN-NHA',
    kind: 'TRAIN',
    operator: 'Đường sắt Việt Nam - Tàu SNT2 (Mô phỏng)',
    from: 'TP.HCM (Ga Sài Gòn)',
    to: 'Nha Trang (Ga Nha Trang)',
    departTime: '20:00',
    arriveTime: '04:30 (+1)',
    seatOrClass: 'Giường nằm khoang 6 điều hòa',
    price: '450000',
  },
  {
    routeCode: 'TRN-HP1-HAN-HPH',
    kind: 'TRAIN',
    operator: 'Đường sắt Việt Nam - Tàu HP1 (Mô phỏng)',
    from: 'Hà Nội (Ga Hà Nội)',
    to: 'Hải Phòng (Ga Hải Phòng)',
    departTime: '06:00',
    arriveTime: '08:25',
    seatOrClass: 'Ngồi mềm điều hòa',
    price: '120000',
  },

  // Xe buýt / Xe khách (BUS)
  {
    routeCode: 'BUS-PT-SGN-DLI',
    kind: 'BUS',
    operator: 'FinBus Express - Giường nằm (Mô phỏng)',
    from: 'TP.HCM (Bến xe Miền Đông)',
    to: 'Đà Lạt (Bến xe Liên Tỉnh)',
    departTime: '23:00',
    arriveTime: '06:00 (+1)',
    seatOrClass: 'Giường nằm 34 chỗ VIP',
    price: '320000',
  },
  {
    routeCode: 'BUS-LM-SGN-VUT',
    kind: 'BUS',
    operator: 'FinBus Limousine 9 chỗ (Mô phỏng)',
    from: 'TP.HCM (Quận 1)',
    to: 'Vũng Tàu (Bãi Sau)',
    departTime: '08:30',
    arriveTime: '10:45',
    seatOrClass: 'Ghế Limousine massage',
    price: '190000',
  },
  {
    routeCode: 'BUS-MT-SGN-CTO',
    kind: 'BUS',
    operator: 'FinBus Miền Tây (Mô phỏng)',
    from: 'TP.HCM (Bến xe Miền Tây)',
    to: 'Cần Thơ (Bến xe Trung Tâm)',
    departTime: '09:15',
    arriveTime: '12:45',
    seatOrClass: 'Ghế ngồi điều hòa',
    price: '165000',
  },
  {
    routeCode: 'BUS-NB-HAN-NBI',
    kind: 'BUS',
    operator: 'FinBus Tràng An (Mô phỏng)',
    from: 'Hà Nội (Bến xe Giáp Bát)',
    to: 'Ninh Bình (TP. Ninh Bình)',
    departTime: '07:30',
    arriveTime: '09:15',
    seatOrClass: 'Limousine 11 chỗ',
    price: '150000',
  },

  // Vé xem phim (MOVIE)
  {
    routeCode: 'MOV-Q1-1930',
    kind: 'MOVIE',
    operator: 'Địa Đạo: Mặt Trời Trong Bóng Tối (Mô phỏng)',
    from: 'FinCinema Quận 1 (TP.HCM)',
    to: 'Phòng 03 - 2D Phụ đề',
    departTime: '19:30',
    arriveTime: '21:45',
    seatOrClass: 'Ghế VIP',
    price: '110000',
  },
  {
    routeCode: 'MOV-LM-2015',
    kind: 'MOVIE',
    operator: 'Thám Tử Kiên: Kỳ Án Không Đầu (Mô phỏng)',
    from: 'FinCinema Landmark (TP.HCM)',
    to: 'Phòng 01 - IMAX 2D',
    departTime: '20:15',
    arriveTime: '22:25',
    seatOrClass: 'Ghế Đôi Sweetbox',
    price: '195000',
  },
  {
    routeCode: 'MOV-CG-1800',
    kind: 'MOVIE',
    operator: 'Doraemon: Nobita và Thế Giới Tranh (Mô phỏng)',
    from: 'FinCinema Cầu Giấy (Hà Nội)',
    to: 'Phòng 05 - 2D Lồng tiếng',
    departTime: '18:00',
    arriveTime: '19:50',
    seatOrClass: 'Ghế Thường',
    price: '85000',
  },
  {
    routeCode: 'MOV-DN-2100',
    kind: 'MOVIE',
    operator: 'Lật Mặt 8: Vòng Tay Nắng (Mô phỏng)',
    from: 'FinCinema Hải Châu (Đà Nẵng)',
    to: 'Phòng 02 - 2D Việt',
    departTime: '21:00',
    arriveTime: '23:10',
    seatOrClass: 'Ghế VIP',
    price: '95000',
  },
]

function normalizeSearch(value?: string): string {
  return value?.trim().toLowerCase() ?? ''
}

export function searchTravelRoutes(filter: {
  kind?: TravelKind
  from?: string
  to?: string
}): TravelRoute[] {
  const fromQuery = normalizeSearch(filter.from)
  const toQuery = normalizeSearch(filter.to)

  return TRAVEL_CATALOG.filter((item) => {
    if (filter.kind && item.kind !== filter.kind) return false
    if (fromQuery && !item.from.toLowerCase().includes(fromQuery) && !item.operator.toLowerCase().includes(fromQuery)) {
      return false
    }
    if (toQuery && !item.to.toLowerCase().includes(toQuery)) return false
    return true
  })
}

export function findTravelRoute(routeCode: string, kind: TravelKind): TravelRoute | undefined {
  return TRAVEL_CATALOG.find((item) => item.routeCode === routeCode && item.kind === kind)
}

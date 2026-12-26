export type TravelKind = 'BUS' | 'TRAIN' | 'MOVIE'
export type SeatLayoutType = 'BUS_DOUBLE_DECKER' | 'TRAIN_COACH' | 'CINEMA_HALL'

export type TravelRoute = {
  routeCode: string
  kind: TravelKind
  seatLayout: SeatLayoutType
  operator: string
  from: string
  to: string
  departTime: string
  arriveTime: string
  seatOrClass: string
  price: string
}

export const TRAVEL_CATALOG: readonly TravelRoute[] = [
  // Tàu hỏa (TRAIN)
  {
    routeCode: 'TRN-SE1-QN-SGN',
    kind: 'TRAIN',
    seatLayout: 'TRAIN_COACH',
    operator: 'Đường sắt Việt Nam - Tàu SE1 (Mô phỏng)',
    from: 'Quảng Nam (Ga Tam Kỳ)',
    to: 'TP. Hồ Chí Minh (Ga Sài Gòn)',
    departTime: '14:20',
    arriveTime: '04:30 (+1)',
    seatOrClass: 'Giường nằm khoang 4 điều hòa',
    price: '760000',
  },
  {
    routeCode: 'TRN-SE1-SGN-HAN',
    kind: 'TRAIN',
    seatLayout: 'TRAIN_COACH',
    operator: 'Đường sắt Việt Nam - Tàu SE1 (Mô phỏng)',
    from: 'TP. Hồ Chí Minh (Ga Sài Gòn)',
    to: 'Hà Nội (Ga Hà Nội)',
    departTime: '22:10',
    arriveTime: '05:45 (+2)',
    seatOrClass: 'Giường nằm khoang 4 điều hòa',
    price: '1250000',
  },
  {
    routeCode: 'TRN-SE3-SGN-DAD',
    kind: 'TRAIN',
    seatLayout: 'TRAIN_COACH',
    operator: 'Đường sắt Việt Nam - Tàu SE3 (Mô phỏng)',
    from: 'TP. Hồ Chí Minh (Ga Sài Gòn)',
    to: 'Đà Nẵng (Ga Đà Nẵng)',
    departTime: '19:25',
    arriveTime: '12:15 (+1)',
    seatOrClass: 'Ngồi mềm điều hòa',
    price: '680000',
  },
  {
    routeCode: 'TRN-SNT2-SGN-NHA',
    kind: 'TRAIN',
    seatLayout: 'TRAIN_COACH',
    operator: 'Đường sắt Việt Nam - Tàu SNT2 (Mô phỏng)',
    from: 'TP. Hồ Chí Minh (Ga Sài Gòn)',
    to: 'Nha Trang (Ga Nha Trang)',
    departTime: '20:00',
    arriveTime: '04:30 (+1)',
    seatOrClass: 'Giường nằm khoang 6 điều hòa',
    price: '450000',
  },
  {
    routeCode: 'TRN-HP1-HAN-HPH',
    kind: 'TRAIN',
    seatLayout: 'TRAIN_COACH',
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
    routeCode: 'BUS-PT-QN-SGN',
    kind: 'BUS',
    seatLayout: 'BUS_DOUBLE_DECKER',
    operator: 'FinBus Express - Giường nằm (Mô phỏng)',
    from: 'Quảng Nam',
    to: 'TP. Hồ Chí Minh',
    departTime: '16:30',
    arriveTime: '07:15 (+1)',
    seatOrClass: 'Giường nằm 34 chỗ VIP',
    price: '420000',
  },
  {
    routeCode: 'BUS-LM-QN-SGN',
    kind: 'BUS',
    seatLayout: 'BUS_DOUBLE_DECKER',
    operator: 'FinBus Limousine Cabin (Mô phỏng)',
    from: 'Quảng Nam',
    to: 'TP. Hồ Chí Minh',
    departTime: '18:00',
    arriveTime: '08:30 (+1)',
    seatOrClass: 'Phòng đôi / Giường đơn VIP',
    price: '550000',
  },
  {
    routeCode: 'BUS-PT-SGN-DLI',
    kind: 'BUS',
    seatLayout: 'BUS_DOUBLE_DECKER',
    operator: 'FinBus Express - Giường nằm (Mô phỏng)',
    from: 'TP. Hồ Chí Minh',
    to: 'Đà Lạt',
    departTime: '23:00',
    arriveTime: '06:00 (+1)',
    seatOrClass: 'Giường nằm 34 chỗ VIP',
    price: '320000',
  },
  {
    routeCode: 'BUS-LM-SGN-VUT',
    kind: 'BUS',
    seatLayout: 'BUS_DOUBLE_DECKER',
    operator: 'FinBus Limousine 9 chỗ (Mô phỏng)',
    from: 'TP. Hồ Chí Minh',
    to: 'Vũng Tàu',
    departTime: '08:30',
    arriveTime: '10:45',
    seatOrClass: 'Ghế Limousine massage',
    price: '190000',
  },
  {
    routeCode: 'BUS-MT-SGN-CTO',
    kind: 'BUS',
    seatLayout: 'BUS_DOUBLE_DECKER',
    operator: 'FinBus Miền Tây (Mô phỏng)',
    from: 'TP. Hồ Chí Minh',
    to: 'Cần Thơ',
    departTime: '09:15',
    arriveTime: '12:45',
    seatOrClass: 'Ghế ngồi điều hòa',
    price: '165000',
  },
  {
    routeCode: 'BUS-NB-HAN-NBI',
    kind: 'BUS',
    seatLayout: 'BUS_DOUBLE_DECKER',
    operator: 'FinBus Tràng An (Mô phỏng)',
    from: 'Hà Nội',
    to: 'Ninh Bình',
    departTime: '07:30',
    arriveTime: '09:15',
    seatOrClass: 'Limousine 11 chỗ',
    price: '150000',
  },

  // Vé xem phim (MOVIE)
  {
    routeCode: 'MOV-Q1-1930',
    kind: 'MOVIE',
    seatLayout: 'CINEMA_HALL',
    operator: 'Địa Đạo: Mặt Trời Trong Bóng Tối (Mô phỏng)',
    from: 'FinCinema Quận 1 (TP. HCM)',
    to: 'Phòng 05 - 2D Phụ đề',
    departTime: '19:30',
    arriveTime: '21:45',
    seatOrClass: 'Ghế rạp chiếu phim',
    price: '110000',
  },
  {
    routeCode: 'MOV-LM-2015',
    kind: 'MOVIE',
    seatLayout: 'CINEMA_HALL',
    operator: 'Thám Tử Kiên: Kỳ Án Không Đầu (Mô phỏng)',
    from: 'FinCinema Landmark (TP. HCM)',
    to: 'Phòng 01 - IMAX 2D',
    departTime: '20:15',
    arriveTime: '22:25',
    seatOrClass: 'Ghế rạp chiếu phim',
    price: '145000',
  },
  {
    routeCode: 'MOV-CG-1800',
    kind: 'MOVIE',
    seatLayout: 'CINEMA_HALL',
    operator: 'Doraemon: Nobita và Thế Giới Tranh (Mô phỏng)',
    from: 'FinCinema Cầu Giấy (Hà Nội)',
    to: 'Phòng 03 - 2D Lồng tiếng',
    departTime: '18:00',
    arriveTime: '19:50',
    seatOrClass: 'Ghế rạp chiếu phim',
    price: '85000',
  },
  {
    routeCode: 'MOV-DN-2100',
    kind: 'MOVIE',
    seatLayout: 'CINEMA_HALL',
    operator: 'Lật Mặt 8: Vòng Tay Nắng (Mô phỏng)',
    from: 'FinCinema Hải Châu (Đà Nẵng)',
    to: 'Phòng 02 - 2D Việt',
    departTime: '21:00',
    arriveTime: '23:10',
    seatOrClass: 'Ghế rạp chiếu phim',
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
    if (
      fromQuery &&
      !item.from.toLowerCase().includes(fromQuery) &&
      !item.operator.toLowerCase().includes(fromQuery)
    ) {
      return false
    }
    if (toQuery && !item.to.toLowerCase().includes(toQuery)) return false
    return true
  })
}

export function findTravelRoute(routeCode: string, kind: TravelKind): TravelRoute | undefined {
  return TRAVEL_CATALOG.find((item) => item.routeCode === routeCode && item.kind === kind)
}

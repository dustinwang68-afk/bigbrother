// ============================================================================
// 老大哥房屋户型数据（纯数据，根据玩家提供的户型图整理，供可视化页面渲染）
// ============================================================================

export interface RoomDef {
  id: string;
  name: string;
  floor: number; // 1-4
  rect: { x: number; y: number; w: number; h: number };
  /** 贫民房：保卫战输家本周睡觉的地方 */
  isHaveNotRoom?: boolean;
  /** 厨房/餐厅类：正常房客在此补充饱腹感 */
  isFoodRoom?: boolean;
  /** 浴室类：正常房客在此补充心情 */
  isBathRoom?: boolean;
}

export interface FloorDef {
  floor: number;
  label: string;
  width: number;
  height: number;
}

export const FLOORS: FloorDef[] = [
  { floor: 1, label: '1楼', width: 400, height: 560 },
  { floor: 2, label: '2楼', width: 400, height: 420 },
  { floor: 3, label: '3楼', width: 400, height: 420 },
  { floor: 4, label: '4楼', width: 400, height: 420 },
];

export const ROOMS: RoomDef[] = [
  // ---- 1楼：公共区 ----
  { id: 'f1_living', name: '客厅', floor: 1, rect: { x: 0, y: 0, w: 180, h: 150 } },
  { id: 'f1_study', name: '书房', floor: 1, rect: { x: 180, y: 0, w: 110, h: 150 } },
  { id: 'f1_toilet', name: '卫生间', floor: 1, rect: { x: 290, y: 0, w: 110, h: 75 }, isBathRoom: true },
  { id: 'f1_laundry', name: '洗衣房', floor: 1, rect: { x: 290, y: 75, w: 110, h: 75 } },
  { id: 'f1_hall', name: '走廊', floor: 1, rect: { x: 0, y: 150, w: 400, h: 60 } },
  { id: 'f1_kitchen', name: '厨房', floor: 1, rect: { x: 0, y: 210, w: 150, h: 160 }, isFoodRoom: true },
  { id: 'f1_dining', name: '餐厅', floor: 1, rect: { x: 150, y: 210, w: 140, h: 160 }, isFoodRoom: true },
  { id: 'f1_havenot', name: '贫民房', floor: 1, rect: { x: 290, y: 210, w: 110, h: 160 }, isHaveNotRoom: true },
  { id: 'f1_garden', name: '花园', floor: 1, rect: { x: 0, y: 370, w: 400, h: 190 } },

  // ---- 2楼：卧室区 ----
  { id: 'f2_bed1', name: '卧室', floor: 2, rect: { x: 0, y: 0, w: 140, h: 170 } },
  { id: 'f2_master_bath', name: '主浴室', floor: 2, rect: { x: 140, y: 0, w: 120, h: 170 }, isBathRoom: true },
  { id: 'f2_bed2', name: '卧室2', floor: 2, rect: { x: 260, y: 0, w: 140, h: 170 } },
  { id: 'f2_hall', name: '走廊', floor: 2, rect: { x: 0, y: 170, w: 400, h: 60 } },
  { id: 'f2_bed3', name: '卧室3', floor: 2, rect: { x: 0, y: 230, w: 140, h: 190 } },
  { id: 'f2_kids', name: '儿童房', floor: 2, rect: { x: 140, y: 230, w: 140, h: 190 } },
  { id: 'f2_bath', name: '浴室', floor: 2, rect: { x: 280, y: 230, w: 120, h: 190 }, isBathRoom: true },

  // ---- 3楼：娱乐区 ----
  { id: 'f3_activity', name: '活动室', floor: 3, rect: { x: 0, y: 0, w: 400, h: 210 } },
  { id: 'f3_hall', name: '走廊', floor: 3, rect: { x: 0, y: 210, w: 400, h: 60 } },
  { id: 'f3_gym', name: '健身房', floor: 3, rect: { x: 0, y: 270, w: 190, h: 150 } },
  { id: 'f3_games', name: '棋牌室', floor: 3, rect: { x: 190, y: 270, w: 210, h: 150 } },

  // ---- 4楼：HOH 套房 ----
  { id: 'f4_toilet', name: '卫生间', floor: 4, rect: { x: 0, y: 0, w: 130, h: 130 }, isBathRoom: true },
  { id: 'f4_master', name: '主卧', floor: 4, rect: { x: 130, y: 0, w: 100, h: 170 } },
  { id: 'f4_hoh', name: 'HOH房', floor: 4, rect: { x: 230, y: 0, w: 170, h: 270 } },
  { id: 'f4_hall', name: '走廊', floor: 4, rect: { x: 0, y: 130, w: 230, h: 60 } },
  { id: 'f4_terrace', name: '露台', floor: 4, rect: { x: 0, y: 190, w: 130, h: 230 } },
  { id: 'f4_balcony', name: '阳台', floor: 4, rect: { x: 130, y: 270, w: 270, h: 150 } },
];

export const HAVE_NOT_ROOM_ID = 'f1_havenot';
export const DEFAULT_ROOM_ID = 'f1_living';
export const HOH_ROOM_ID = 'f4_hoh';
/** 2 楼可分配给普通房客当"床位"的卧室（不含走廊/浴室） */
export const BEDROOM_ROOM_IDS = ['f2_bed1', 'f2_bed2', 'f2_bed3', 'f2_kids'];

export function getRoom(id: string | undefined): RoomDef | undefined {
  return ROOMS.find((r) => r.id === id);
}

export function roomsOnFloor(floor: number): RoomDef[] {
  return ROOMS.filter((r) => r.floor === floor);
}

/** 房客可以闲逛进入的房间（不含走廊，走廊只是通道，避免头像一直堆在过道里） */
export const WANDERABLE_ROOM_IDS = ROOMS.filter((r) => r.name !== '走廊').map((r) => r.id);

import type { Vec3 } from './model'

export type PoseName = '自然站立' | '挥手' | '指向左侧' | '坐姿预演' | '行走定格' | '双手举高' | '抱臂' | '叉腰' | '蹲伏' | '奔跑' | '敬礼' | '指向右侧' | '回头' | '防御姿态' | '弓步'

export const poseNames: PoseName[] = ['自然站立', '挥手', '指向左侧', '坐姿预演', '行走定格', '双手举高', '抱臂', '叉腰', '蹲伏', '奔跑', '敬礼', '指向右侧', '回头', '防御姿态', '弓步']

// 骨骼角度相对于随项目提供的人物 GLB 绑定姿势，单位为度；root_offset 的单位为米。
export const posePresets: Record<PoseName, Record<string, Vec3>> = {
  自然站立: {},
  挥手: {
    upperarm_r: [30, 0, 105],
    lowerarm_r: [60, 0, 105],
    hand_r: [0, 0, 20],
  },
  指向左侧: {
    upperarm_l: [-30, 0, 15],
    lowerarm_l: [-120, 0, -45],
    head: [0, 0, 10],
  },
  坐姿预演: {
    thigh_l: [72, 0, 0],
    thigh_r: [72, 0, 0],
    calf_l: [-80, 0, 0],
    calf_r: [-80, 0, 0],
    root_offset: [0, -0.21, 0],
    spine_01: [-9, 0, 0],
    upperarm_l: [13, -110, -13],
    lowerarm_l: [20, 29, -8],
    upperarm_r: [-37, -82, -61],
    lowerarm_r: [35, -115, 10],
  },
  行走定格: {
    thigh_l: [25, 0, 0],
    thigh_r: [-25, 0, 0],
    calf_l: [-10, 0, 0],
    calf_r: [30, 0, 0],
    upperarm_l: [-25, 0, -12],
    upperarm_r: [-25, 0, 12],
  },
  双手举高: {
    upperarm_l: [0, 0, -120], upperarm_r: [0, 0, 120],
    lowerarm_l: [0, 0, -8], lowerarm_r: [0, 0, 8],
  },
  抱臂: {
    upperarm_l: [0, 0, 45], lowerarm_l: [-120, 0, 15],
    upperarm_r: [0, 0, -45], lowerarm_r: [-120, 0, -15],
  },
  叉腰: {
    upperarm_l: [30, 0, -15], lowerarm_l: [-60, 0, 60],
    upperarm_r: [30, 0, 15], lowerarm_r: [60, 0, -75],
  },
  蹲伏: {
    thigh_l: [82, 0, 0], thigh_r: [82, 0, 0],
    calf_l: [-100, 0, 0], calf_r: [-100, 0, 0], spine_01: [-18, 0, 0],
    root_offset: [0, -0.27, 0],
    upperarm_l: [-90, 0, -45], lowerarm_l: [30, 0, 105],
    upperarm_r: [-90, 0, 45], lowerarm_r: [30, 0, -105],
  },
  奔跑: {
    thigh_l: [42, 0, 0], thigh_r: [-35, 0, 0], calf_l: [-34, 0, 0], calf_r: [48, 0, 0],
    root_offset: [0, -0.08, 0],
    upperarm_l: [60, 0, -120], lowerarm_l: [30, 0, 120],
    upperarm_r: [-60, 0, 45], lowerarm_r: [30, 0, -105],
    spine_01: [8, 0, 0],
  },
  敬礼: {
    upperarm_r: [60, 0, -105], lowerarm_r: [0, 0, -120], hand_r: [0, 0, 15], head: [0, 0, -4],
  },
  指向右侧: {
    upperarm_r: [-30, 0, -15], lowerarm_r: [-120, 0, 45], head: [0, 0, -10],
  },
  回头: { spine_01: [0, 18, 0], spine_02: [0, 15, 0], head: [0, -35, 0] },
  防御姿态: {
    upperarm_l: [30, 0, 105], lowerarm_l: [-120, 0, 45],
    upperarm_r: [-90, 0, 45], lowerarm_r: [-120, 0, -60],
    thigh_l: [14, 0, 0], thigh_r: [-14, 0, 0],
  },
  弓步: {
    thigh_l: [38, 0, 0], thigh_r: [-55, 0, 0], calf_l: [-30, 0, 0], calf_r: [58, 0, 0],
    root_offset: [0, -0.07, 0],
    upperarm_l: [0, 0, 30], lowerarm_l: [0, 0, -120],
    upperarm_r: [-90, 0, 60], lowerarm_r: [30, 0, -105], spine_01: [-6, 0, 0],
  },
}

export const editableBones = [
  ['头部', 'head'], ['颈部', 'neck_01'], ['胸腔', 'spine_03'], ['腰部', 'spine_01'],
  ['左锁骨', 'clavicle_l'], ['左上臂', 'upperarm_l'], ['左前臂', 'lowerarm_l'], ['左手', 'hand_l'],
  ['右锁骨', 'clavicle_r'], ['右上臂', 'upperarm_r'], ['右前臂', 'lowerarm_r'], ['右手', 'hand_r'],
  ['左大腿', 'thigh_l'], ['左小腿', 'calf_l'], ['左脚', 'foot_l'],
  ['右大腿', 'thigh_r'], ['右小腿', 'calf_r'], ['右脚', 'foot_r'],
] as const

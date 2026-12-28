// ============================================================================
// 房屋可视化·自由闲逛时的"flavor"文本：根据所在房间 + 爱好匹配，
// 随机生成类似"陈宇 拆开机械键盘换轴「咔哒」"这种带拟声词 + 配文的动态，
// 以及两人同处一室时的互动文本（并驱动好感度变化，见 weekFlow 外的 houseLive.ts）。
// ============================================================================

export interface ActivityTemplate {
  /** 动作描述，如"刷锅洗碗" */
  verb: string;
  /** 拟声词，如"哗啦哗啦" */
  sound: string;
  /** 配文候选（画外音/内心 OS），随机挑一条 */
  quotes: string[];
}

export type RoomCategory =
  | 'lounge' // 客厅/活动室类：休闲
  | 'study' // 书房：看书/工作
  | 'bath' // 卫生间/浴室：洗漱
  | 'kitchen' // 厨房/餐厅：做饭
  | 'bedroom' // 卧室类：休息
  | 'havenot' // 贫民房
  | 'laundry' // 洗衣房
  | 'garden' // 花园/露台/阳台
  | 'gym' // 健身房
  | 'games' // 棋牌室
  | 'hoh'; // HOH 房

export const ROOM_NAME_TO_CATEGORY: Record<string, RoomCategory> = {
  客厅: 'lounge',
  活动室: 'lounge',
  书房: 'study',
  卫生间: 'bath',
  主浴室: 'bath',
  浴室: 'bath',
  厨房: 'kitchen',
  餐厅: 'kitchen',
  贫民房: 'havenot',
  洗衣房: 'laundry',
  花园: 'garden',
  露台: 'garden',
  阳台: 'garden',
  卧室: 'bedroom',
  卧室2: 'bedroom',
  卧室3: 'bedroom',
  儿童房: 'bedroom',
  主卧: 'bedroom',
  HOH房: 'hoh',
  健身房: 'gym',
  棋牌室: 'games',
};

export function getRoomCategory(roomName: string): RoomCategory {
  return ROOM_NAME_TO_CATEGORY[roomName] ?? 'lounge';
}

/** 独自行动的通用动作池，按房间分类 */
export const CATEGORY_SOLO_ACTIVITIES: Record<RoomCategory, ActivityTemplate[]> = {
  lounge: [
    { verb: '窝在沙发上刷手机', sound: '滴滴滴', quotes: ['消息越刷越多', '表情包存了一堆'] },
    { verb: '盯着电视发呆', sound: '嗡嗡', quotes: ['其实没在看剧情', '只是想放空一下'] },
    { verb: '整理桌上的零食', sound: '沙沙', quotes: ['薯片袋子被捏得咔咔响', '偷偷藏了一包'] },
  ],
  study: [
    { verb: '对着电脑赶工作', sound: '噼里啪啦', quotes: ['旁边的水杯已经空了', '进度条动得很慢'] },
    { verb: '翻看一本书', sound: '沙沙', quotes: ['已经看到第三章', '做了几页笔记'] },
    { verb: '整理桌面上的文件', sound: '哗啦', quotes: ['分了好几个文件夹', '贴了一堆便签'] },
  ],
  bath: [
    { verb: '对着镜子打理头发', sound: '呲呲', quotes: ['换了个新发型', '照了好久的镜子'] },
    { verb: '冲了个热水澡', sound: '哗啦哗啦', quotes: ['水汽把镜子都糊住了', '哼着跑调的歌'] },
  ],
  kitchen: [
    { verb: '刷锅洗碗', sound: '哗啦哗啦', quotes: ['碗叠得高高的', '手上全是泡沫'] },
    { verb: '煎了两个鸡蛋', sound: '滋滋', quotes: ['翻面翻得很小心', '闻着味道咽了咽口水'] },
    { verb: '泡了杯热茶', sound: '咕嘟咕嘟', quotes: ['茶叶慢慢舒展开', '捧着杯子暖手'] },
  ],
  bedroom: [
    { verb: '躺在床上刷消息', sound: '滴滴', quotes: ['翻来覆去睡不着', '顺手把床铺重新整理了一下'] },
    { verb: '靠在床头发呆', sound: '……', quotes: ['想着今天发生的事', '关了灯又开了灯'] },
  ],
  havenot: [
    { verb: '盯着天花板发呆', sound: '叹气', quotes: ['肚子又叫了一声', '裹紧了身上的毯子'] },
    { verb: '数着贫民房墙上的裂纹', sound: '……', quotes: ['有点想念自己的床', '盼着下周的保卫战'] },
  ],
  laundry: [
    { verb: '把衣服丢进洗衣机', sound: '哗啦', quotes: ['顺手分了深色浅色', '洗衣液倒多了一点'] },
    { verb: '叠着刚烘干的衣服', sound: '噗噗', quotes: ['袜子一直配不成对', '叠得整整齐齐'] },
  ],
  garden: [
    { verb: '在花园里散步', sound: '沙沙', quotes: ['踩着草地发呆', '抬头看了会儿天'] },
    { verb: '浇了浇花', sound: '哗啦', quotes: ['水壶里的水不太够', '顺手拔了根杂草'] },
    { verb: '躺在躺椅上晒太阳', sound: '呼呼', quotes: ['差点睡着', '风刮得很舒服'] },
  ],
  gym: [
    { verb: '举铁训练', sound: '哐当', quotes: ['汗水把衣服都浸湿了', '数着组数咬牙坚持'] },
    { verb: '在跑步机上慢跑', sound: '哒哒哒', quotes: ['耳机里放着节奏很快的歌', '呼吸越来越重'] },
  ],
  games: [
    { verb: '一个人摆弄棋盘', sound: '咔哒', quotes: ['复盘上一局的失误', '想着要不要找人对战'] },
    { verb: '洗了洗扑克牌', sound: '哗啦哗啦', quotes: ['手法越来越熟练', '想找人斗地主'] },
  ],
  hoh: [
    { verb: '躺在 HOH 房的大床上', sound: '呼呼', quotes: ['这张床是真的软', '难得睡个好觉'] },
    { verb: '站在 HOH 房的窗边', sound: '……', quotes: ['想着这周该提名谁', '一个人安静了一会儿'] },
  ],
};

/** 命中爱好关键词时的加强版动作（与 traits.ts 的 HOBBY_KEYWORD_GROUPS 下标一一对应） */
export const HOBBY_GROUP_ACTIVITIES: Record<number, ActivityTemplate[]> = {
  0: [{ verb: '做高强度间歇训练', sound: '刷刷刷', quotes: ['一下都不肯偷懒', '擦汗的毛巾都湿透了'] }], // 健身
  1: [{ verb: '沉浸在一本书里', sound: '沙沙', quotes: ['翻页的速度很慢', '做了好几处标注'] }], // 读书
  2: [{ verb: '摆出一局残局自己推演', sound: '咔哒', quotes: ['手指悬在棋子上半天', '嘴里念念有词'] }], // 下棋
  3: [{ verb: '琢磨着今天的菜谱', sound: '叮叮当当', quotes: ['调料加了又加', '尝了一口味道满意地点头'] }], // 烹饪
  4: [{ verb: '蹲下来修剪花园里的枝叶', sound: '咔嚓', quotes: ['指甲缝里全是泥', '多修了几盆'] }], // 园艺
  5: [{ verb: '哼着小曲打着节拍', sound: '哒哒', quotes: ['调子跑了也不在意', '沉浸在自己的世界里'] }], // 音乐
  6: [{ verb: '练习了几杆击球', sound: '哐', quotes: ['角度算得很认真', '连赢了自己好几局'] }], // 台球
  7: [{ verb: '发消息跟外面的朋友吐槽房里的事', sound: '滴滴', quotes: ['打字速度飞快', '憋了一肚子话想说'] }], // 社交（独自时）
};

/** 两人同处一室时的互动：根据好感度走向分成"热络"和"紧张"两类 */
export const ENCOUNTER_WARM_ACTIVITIES: ActivityTemplate[] = [
  { verb: '凑在一起小声聊八卦', sound: '嘀嘀咕咕', quotes: ['越聊越投机', '笑得停不下来'] },
  { verb: '一起吐槽昨天的竞赛', sound: '哈哈哈', quotes: ['越说越夸张', '笑出了眼泪'] },
  { verb: '分享了手里的零食', sound: '沙沙', quotes: ['掰了一半给对方', '气氛很轻松'] },
  { verb: '聊起了彼此的爱好', sound: '嗯嗯', quotes: ['发现原来有很多共同话题', '约好以后一起玩'] },
];

export const ENCOUNTER_TENSE_ACTIVITIES: ActivityTemplate[] = [
  { verb: '话里带刺地聊了几句', sound: '……', quotes: ['气氛有点僵', '谁都没把话说开'] },
  { verb: '因为一件小事争执了两句', sound: '哼', quotes: ['谁也不肯先让步', '不欢而散'] },
  { verb: '敷衍地应付了几句就各自走开', sound: '……', quotes: ['明显没什么话想说', '表情都很勉强'] },
];

export function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

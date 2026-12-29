import { useEffect, useMemo, useRef, useState } from 'react';
import { useSeasonContext } from './SeasonLayout';
import { EmptyState } from '../components/EmptyState';
import { getCurrentWeekState, type ActivityLogEntry, type Houseguest, type Relationship, type Season } from '../game/types';
import { FLOORS, ROOMS, HAVE_NOT_ROOM_ID, DEFAULT_ROOM_ID, WANDERABLE_ROOM_IDS, getRoom } from '../game/house';
import { runHouseLiveTick } from '../game/houseLive';
import { evolveAlliances } from '../game/alliances';
import { createSeededRng } from '../game/rng';
import { canAdvanceWeek, getNextWeekAction } from '../game/weekAdvance';

const PHASE_LABEL: Record<string, string> = {
  hoh_competition: 'HOH 竞赛',
  nomination: '提名仪式',
  freeroam: '自由活动日',
  safety_competition: '保卫战',
  veto_competition: 'Veto 竞赛',
  veto_decision: 'Veto 仪式',
  voting: '投票之夜',
  eviction: '驱逐结算',
  jury_update: '陪审团更新',
  week_complete: '本周已完成',
  final_hoh_part1: '终极 HOH 第一轮',
  final_hoh_part2: '终极 HOH 第二轮',
  final_hoh_part3: '终极 HOH 第三轮',
  final_hoh_decision: '终极 HOH 驱逐决定',
  final_jury_vote: '终局陪审团投票',
};

/** 第一次开局时用来随机打散房客初始位置的房间池（排除贫民房，贫民单独处理） */
const SCATTER_ROOM_IDS = WANDERABLE_ROOM_IDS.filter((id) => id !== HAVE_NOT_ROOM_ID);

function pickScatterRoom(): string {
  return SCATTER_ROOM_IDS[Math.floor(Math.random() * SCATTER_ROOM_IDS.length)];
}

type Speed = 0.5 | 1 | 2 | 4;

// 每个 tick 代表模拟时钟走多少分钟；1x 速度下一个 tick 对应的真实毫秒数
// （刻意放慢：之前是"1 小时≈1 秒"，现在 1 小时 = 4 个 tick ≈ 9 秒，更容易看清每条动态）
const TICK_MINUTES = 15;
const BASE_MS_PER_TICK = 2200;
const FLUSH_EVERY_N_TICKS = 8;
const MAX_STORED_LOG_ENTRIES = 60;
const MAX_SHOWN_LOG_ENTRIES = 30;

function initials(name: string) {
  return name.slice(0, 1);
}

function formatClock(totalMinutes: number) {
  const h = Math.floor(totalMinutes / 60) % 24;
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function isNight(totalMinutes: number) {
  const h = Math.floor(totalMinutes / 60) % 24;
  return h >= 23 || h < 7;
}

function formatRelativeTime(ts: number) {
  const diffMs = Date.now() - ts;
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin <= 0) return '刚刚';
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  return `${diffHour} 小时前`;
}

function nameOf(houseguests: Houseguest[], id: string) {
  return houseguests.find((h) => h.id === id)?.name ?? id;
}

function avatarOf(houseguests: Houseguest[], id: string) {
  return houseguests.find((h) => h.id === id)?.avatarDataUrl ?? null;
}

export function HousePage() {
  const { season, saveSeason } = useSeasonContext();
  const week = getCurrentWeekState(season);
  const [floor, setFloor] = useState(1);
  // 时钟从上次离开时停留的分钟数继续走，而不是每次都从早上 9 点重新开始
  const [clockMinutes, setClockMinutes] = useState(() => season.houseClockMinutes ?? 9 * 60);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<Speed>(1);
  const [positions, setPositions] = useState<Record<string, string>>({});
  const [activityLog, setActivityLog] = useState<ActivityLogEntry[]>(() => season.activityLog ?? []);

  const clockMinutesRef = useRef(season.houseClockMinutes ?? 9 * 60);
  const positionsRef = useRef<Record<string, string>>({});
  const relationshipsRef = useRef<Relationship[]>(season.relationships);
  const activityLogRef = useRef<ActivityLogEntry[]>(activityLog);
  const totalEntryCountRef = useRef(activityLog.length);
  const dirtyRef = useRef(false);
  const tickCountRef = useRef(0);

  const activeHouseguests = useMemo(() => season.houseguests.filter((h) => h.status === 'active'), [season.houseguests]);

  // 初始化：从 season 里读取每位房客当前所在房间；贫民固定在贫民房；
  // 从来没有记录过位置的房客（新一周/新加入），不要全部堆到同一个默认房间，
  // 而是随机打散到各个房间，避免每次打开页面大家都挤在"客厅"里
  useEffect(() => {
    setPositions((prev) => {
      const next = { ...prev };
      for (const h of activeHouseguests) {
        if (next[h.id]) continue;
        next[h.id] = h.isHaveNot ? HAVE_NOT_ROOM_ID : h.currentRoom ?? pickScatterRoom();
      }

      // 保险检查：如果非贫民房客里，绝大多数人都挤在同一个房间（典型是旧存档里
      // 遗留下来的"大家都卡在客厅/一楼"问题——老数据里 currentRoom 早就被写死了，
      // 单靠"没记录才打散"救不回来），直接把这些人重新打散到各个房间
      const nonHaveNot = activeHouseguests.filter((h) => !h.isHaveNot);
      if (nonHaveNot.length >= 3) {
        const roomCounts = new Map<string, number>();
        for (const h of nonHaveNot) {
          const roomId = next[h.id];
          if (roomId) roomCounts.set(roomId, (roomCounts.get(roomId) ?? 0) + 1);
        }
        const maxCount = Math.max(0, ...roomCounts.values());
        if (maxCount / nonHaveNot.length >= 0.6) {
          for (const h of nonHaveNot) {
            next[h.id] = pickScatterRoom();
          }
        }
      }

      positionsRef.current = next;
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeHouseguests.map((h) => h.id).join(',')]);

  async function persistAll() {
    if (!dirtyRef.current) return;
    dirtyRef.current = false;
    const latestPositions = positionsRef.current;
    const nextHouseguests = season.houseguests.map((h) =>
      latestPositions[h.id] ? { ...h, currentRoom: latestPositions[h.id] } : h
    );
    // 顺手推进一次联盟演化：好感度在闲逛里涨得比每周两次的自由活动日结算更频繁，
    // 不借着这个机会检查一下的话，联盟永远要等到周三/周六才有可能结成
    const seasonWithAlliances = evolveAlliances(
      { ...season, relationships: relationshipsRef.current },
      createSeededRng(Math.random())
    );
    await saveSeason({
      ...seasonWithAlliances,
      houseguests: nextHouseguests,
      relationships: relationshipsRef.current,
      activityLog: activityLogRef.current,
      houseClockMinutes: clockMinutesRef.current,
    });
  }

  const persistAllRef = useRef(persistAll);
  useEffect(() => {
    persistAllRef.current = persistAll;
  });

  // 离开这个页面（切换到别的标签）时也要落盘一次，否则没攒够 FLUSH_EVERY_N_TICKS
  // 的闲逛进度/好感度变化会被静默丢弃，下次回来又变成"重新开局"
  useEffect(() => {
    return () => {
      void persistAllRef.current();
    };
  }, []);

  const [dayAdvanceNotice, setDayAdvanceNotice] = useState<string | null>(null);
  const advancingDayRef = useRef(false);

  // 观察模式的时钟走满 24 小时（跨过午夜）时，自动推进游戏本身的下一天/下一个节点，
  // 不用再手动跳去"本周流程"页点按钮——跟手动点一次按钮是完全一样的动作，只是触发方式变了
  async function advanceOneDay() {
    if (advancingDayRef.current) return;
    advancingDayRef.current = true;
    try {
      const latestPositions = positionsRef.current;
      const nextHouseguests = season.houseguests.map((h) =>
        latestPositions[h.id] ? { ...h, currentRoom: latestPositions[h.id] } : h
      );
      const seasonWithHouseLive: Season = {
        ...season,
        houseguests: nextHouseguests,
        relationships: relationshipsRef.current,
        activityLog: activityLogRef.current,
        houseClockMinutes: clockMinutesRef.current,
      };
      const seasonWithAlliances = evolveAlliances(seasonWithHouseLive, createSeededRng(Math.random()));

      dirtyRef.current = false;

      if (!canAdvanceWeek(seasonWithAlliances)) {
        await saveSeason(seasonWithAlliances);
        return;
      }

      const action = getNextWeekAction(seasonWithAlliances)!;
      const rng = createSeededRng(`${season.id}-house-auto-advance-${season.currentWeek}-${Date.now()}`);
      const advanced = action.run(seasonWithAlliances, rng);
      await saveSeason(advanced);

      setDayAdvanceNotice(`🌅 新的一天：${action.label}`);
    } finally {
      advancingDayRef.current = false;
    }
  }

  // 提示条显示几秒后自动消失
  useEffect(() => {
    if (!dayAdvanceNotice) return;
    const timer = setTimeout(() => setDayAdvanceNotice(null), 6000);
    return () => clearTimeout(timer);
  }, [dayAdvanceNotice]);

  useEffect(() => {
    if (!playing) return;
    const intervalMs = BASE_MS_PER_TICK / speed;
    const timer = setInterval(() => {
      const previousMinutes = clockMinutesRef.current;
      const nextMinutes = (previousMinutes + TICK_MINUTES) % (24 * 60);
      clockMinutesRef.current = nextMinutes;
      setClockMinutes(nextMinutes);
      const rng = createSeededRng(Math.random());
      const result = runHouseLiveTick(activeHouseguests, positionsRef.current, relationshipsRef.current, rng, isNight(nextMinutes));

      positionsRef.current = result.positions;
      relationshipsRef.current = result.relationships;
      setPositions(result.positions);

      if (result.newEntries.length > 0) {
        totalEntryCountRef.current += result.newEntries.length;
        const merged = [...result.newEntries, ...activityLogRef.current].slice(0, MAX_STORED_LOG_ENTRIES);
        activityLogRef.current = merged;
        setActivityLog(merged);
      }

      dirtyRef.current = true;
      tickCountRef.current += 1;

      // 跨过午夜（这一跳让时钟从接近 24:00 绕回到接近 00:00）：观察时间走满了 24 小时，
      // 自动推进游戏本身的下一天
      if (nextMinutes < previousMinutes) {
        void advanceOneDay();
      } else if (tickCountRef.current % FLUSH_EVERY_N_TICKS === 0) {
        void persistAll();
      }
    }, intervalMs);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, speed, activeHouseguests]);

  function togglePlaying() {
    setPlaying((p) => {
      if (p) void persistAll(); // 暂停时落盘，避免闲逛进度/好感度变化丢失
      return !p;
    });
  }

  if (season.houseguests.length < 3) {
    return (
      <div className="px-4 py-6">
        <EmptyState title="房客人数不足" description="请先在“总览”页添加至少 3 位房客" />
      </div>
    );
  }

  const floorDef = FLOORS.find((f) => f.floor === floor)!;
  const roomsOnThisFloor = ROOMS.filter((r) => r.floor === floor);

  const byRoom = new Map<string, Houseguest[]>();
  for (const h of activeHouseguests) {
    const roomId = positions[h.id] ?? (h.isHaveNot ? HAVE_NOT_ROOM_ID : DEFAULT_ROOM_ID);
    const room = getRoom(roomId);
    if (!room || room.floor !== floor) continue;
    byRoom.set(roomId, [...(byRoom.get(roomId) ?? []), h]);
  }

  return (
    <div className="px-4 py-6">
      <h1 className="mb-1 text-xl font-bold">老大哥房屋</h1>
      <p className="mb-3 text-xs text-white/40">
        观察模式：没有固定任务的房客会在屋里自由闲逛，偶遇时会聊天/产生摩擦，这些互动会真实影响彼此的好感度，并进而影响之后的提名/投票决策。观察时间每走满 24 小时，会自动推进游戏本身的下一天。
      </p>

      {week && (
        <p className="mb-3 text-xs text-white/50">
          第 {week.week} 周 · 第 {week.currentDay} 天 · {PHASE_LABEL[week.phase] ?? week.phase}
        </p>
      )}

      {dayAdvanceNotice && (
        <div className="mb-3 rounded-xl bg-brand-accent/20 px-3 py-2 text-center text-xs text-brand-accent">
          {dayAdvanceNotice}
        </div>
      )}

      <div className="mb-3 flex items-center justify-between rounded-xl bg-white/5 px-3 py-2">
        <div className="flex items-center gap-2">
          <button
            onClick={togglePlaying}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-accent text-sm"
          >
            {playing ? '❚❚' : '▶'}
          </button>
          <span className="text-sm tabular-nums">{formatClock(clockMinutes)}</span>
          {isNight(clockMinutes) && <span className="text-xs text-white/40">🌙 大家在睡觉</span>}
        </div>
        <div className="flex gap-1">
          {([0.5, 1, 2, 4] as Speed[]).map((s) => (
            <button
              key={s}
              onClick={() => setSpeed(s)}
              className={`min-h-9 rounded-lg px-3 text-xs ${speed === s ? 'bg-brand-accent' : 'bg-white/10 text-white/60'}`}
            >
              {s}x
            </button>
          ))}
        </div>
      </div>

      <div className="mb-3 flex gap-1 rounded-xl bg-white/5 p-1">
        {FLOORS.map((f) => (
          <button
            key={f.floor}
            onClick={() => setFloor(f.floor)}
            className={`min-h-9 flex-1 rounded-lg text-sm ${floor === f.floor ? 'bg-brand-accent' : 'text-white/60'}`}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div
        className="relative mx-auto overflow-hidden rounded-2xl border-2 border-amber-200/30 bg-[#f1e7d6]"
        style={{ width: '100%', aspectRatio: `${floorDef.width} / ${floorDef.height}` }}
      >
        {roomsOnThisFloor.map((room) => (
          <div
            key={room.id}
            className={`absolute border border-black/20 ${
              room.isHaveNotRoom ? 'bg-rose-900/20' : room.name === '走廊' ? 'bg-black/5' : 'bg-white/10'
            }`}
            style={{
              left: `${(room.rect.x / floorDef.width) * 100}%`,
              top: `${(room.rect.y / floorDef.height) * 100}%`,
              width: `${(room.rect.w / floorDef.width) * 100}%`,
              height: `${(room.rect.h / floorDef.height) * 100}%`,
            }}
          >
            <span className="absolute left-1 top-1 rounded bg-black/30 px-1 text-[10px] text-white/80">
              {room.name}
            </span>
            <div className="flex h-full w-full flex-wrap content-end items-end justify-center gap-1.5 p-1 pt-4">
              {(byRoom.get(room.id) ?? []).map((h) => {
                const worstStat = Math.min(h.mood, h.satiety);
                const dotColor = worstStat < 30 ? 'bg-red-500' : worstStat < 60 ? 'bg-yellow-400' : 'bg-green-500';
                return (
                  <div key={h.id} className="flex flex-col items-center" style={{ width: 34 }}>
                    <div className="relative">
                      <div
                        title={`${h.name} · 心情${h.mood} 饱腹${h.satiety}${h.isHaveNot ? ' · 贫民' : ''}`}
                        className={`flex h-7 w-7 items-center justify-center overflow-hidden rounded-full border-2 text-[10px] font-medium ${
                          h.isHaveNot ? 'border-rose-400' : week?.hohId === h.id ? 'border-amber-300' : 'border-white/40'
                        } bg-brand-dark`}
                      >
                        {h.avatarDataUrl ? (
                          <img src={h.avatarDataUrl} alt={h.name} className="h-full w-full object-cover" />
                        ) : (
                          initials(h.name)
                        )}
                      </div>
                      <span
                        className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border border-black/40 ${dotColor}`}
                      />
                    </div>
                    <span className="mt-0.5 max-w-[34px] truncate text-center text-[9px] leading-tight text-white/70">
                      {h.name}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="mb-2 mt-3 flex items-center gap-3 px-1 text-[10px] text-white/40">
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-green-500" /> 状态良好
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-yellow-400" /> 心情/饱腹偏低
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-red-500" /> 心情/饱腹过低
        </span>
      </div>

      <h2 className="mb-2 mt-4 flex items-center justify-between text-sm font-semibold text-white/70">
        <span>动态时间线</span>
        <span className="text-xs font-normal text-white/30">本局已产生 {totalEntryCountRef.current} 条</span>
      </h2>
      {activityLog.length === 0 ? (
        <p className="mb-4 rounded-xl bg-white/5 px-3 py-3 text-center text-xs text-white/40">
          暂时风平浪静，继续播放观察模式，房客们会慢慢产生互动
        </p>
      ) : (
        <ul className="mb-4 flex max-h-[420px] flex-col gap-2 overflow-y-auto">
          {activityLog.slice(0, MAX_SHOWN_LOG_ENTRIES).map((entry) => {
            const names = entry.houseguestIds.map((id) => nameOf(season.houseguests, id)).join(' 和 ');
            const primaryAvatar = avatarOf(season.houseguests, entry.houseguestIds[0]);
            return (
              <li key={entry.id} className="flex gap-2 rounded-lg bg-white/5 px-3 py-2">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-dark text-[10px] font-medium">
                  {primaryAvatar ? (
                    <img src={primaryAvatar} alt="" className="h-full w-full object-cover" />
                  ) : (
                    initials(names)
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs leading-snug text-white/85">
                    <span className="font-medium">{names}</span> 在{entry.roomName}
                    {entry.text}
                    <span className="text-white/40">「{entry.sound}」</span>
                    {typeof entry.trustDelta === 'number' && (
                      <span className={entry.trustDelta > 0 ? 'ml-1 text-emerald-300' : entry.trustDelta < 0 ? 'ml-1 text-rose-300' : ''}>
                        {entry.trustDelta > 0 ? `（好感 +${entry.trustDelta}）` : entry.trustDelta < 0 ? `（好感 ${entry.trustDelta}）` : ''}
                      </span>
                    )}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] italic text-white/40">“{entry.quote}”</p>
                </div>
                <span className="shrink-0 text-[10px] text-white/30">{formatRelativeTime(entry.ts)}</span>
              </li>
            );
          })}
        </ul>
      )}

      <div className="flex flex-col gap-1.5">
        {activeHouseguests.map((h) => {
          const roomId = positions[h.id] ?? (h.isHaveNot ? HAVE_NOT_ROOM_ID : DEFAULT_ROOM_ID);
          const roomName = getRoom(roomId)?.name ?? '未知';
          const homeRoomName = h.homeRoomId ? getRoom(h.homeRoomId)?.name : undefined;
          return (
            <div key={h.id} className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-1.5 text-[11px]">
              <span className={h.isHaveNot ? 'text-rose-300' : 'text-white/80'}>
                {h.name}
                {week?.hohId === h.id && <span className="ml-1 text-amber-300">HOH</span>}
                {h.isHaveNot && <span className="ml-1 text-rose-300">贫民</span>}
                {homeRoomName && !h.isHaveNot && <span className="ml-1 text-white/30">床位：{homeRoomName}</span>}
              </span>
              <span className="text-white/40">
                {roomName} · 心{h.mood} 饱{h.satiety}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

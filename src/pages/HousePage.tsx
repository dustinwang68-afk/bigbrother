import { useEffect, useMemo, useRef, useState } from 'react';
import { useSeasonContext } from './SeasonLayout';
import { EmptyState } from '../components/EmptyState';
import { getCurrentWeekState, type Houseguest } from '../game/types';
import { FLOORS, ROOMS, WANDERABLE_ROOM_IDS, HAVE_NOT_ROOM_ID, DEFAULT_ROOM_ID, getRoom } from '../game/house';

type Speed = 1 | 2 | 4;

// 1x 速度下，模拟时钟每走 1 小时对应的真实毫秒数
const BASE_MS_PER_HOUR = 1400;
// 每次时钟跳动时，非贫民房客有多大概率换一个房间（营造"自由闲逛"的感觉）
const WANDER_CHANCE = 0.45;

function initials(name: string) {
  return name.slice(0, 1);
}

export function HousePage() {
  const { season, saveSeason } = useSeasonContext();
  const week = getCurrentWeekState(season);
  const [floor, setFloor] = useState(1);
  const [hour, setHour] = useState(9);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<Speed>(1);
  const [positions, setPositions] = useState<Record<string, string>>({});
  const dirtyRef = useRef(false);
  const tickCountRef = useRef(0);

  const activeHouseguests = useMemo(() => season.houseguests.filter((h) => h.status === 'active'), [season.houseguests]);

  // 初始化：从 season 里读取每位房客当前所在房间（没有则放客厅；本周贫民固定在贫民房）
  useEffect(() => {
    setPositions((prev) => {
      const next = { ...prev };
      for (const h of activeHouseguests) {
        if (next[h.id]) continue;
        next[h.id] = h.isHaveNot ? HAVE_NOT_ROOM_ID : h.currentRoom ?? DEFAULT_ROOM_ID;
      }
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeHouseguests.map((h) => h.id).join(',')]);

  async function persistPositions(latest: Record<string, string>) {
    if (!dirtyRef.current) return;
    dirtyRef.current = false;
    const nextHouseguests = season.houseguests.map((h) =>
      latest[h.id] ? { ...h, currentRoom: latest[h.id] } : h
    );
    await saveSeason({ ...season, houseguests: nextHouseguests });
  }

  useEffect(() => {
    if (!playing) return;
    const intervalMs = BASE_MS_PER_HOUR / speed;
    const timer = setInterval(() => {
      setHour((h) => (h + 1) % 24);
      setPositions((prev) => {
        const next = { ...prev };
        for (const h of activeHouseguests) {
          if (h.isHaveNot) {
            next[h.id] = HAVE_NOT_ROOM_ID; // 贫民本周固定住在贫民房，没有到处闲逛的自由
            continue;
          }
          if (Math.random() < WANDER_CHANCE) {
            const candidates = WANDERABLE_ROOM_IDS.filter((id) => id !== HAVE_NOT_ROOM_ID && id !== prev[h.id]);
            next[h.id] = candidates[Math.floor(Math.random() * candidates.length)] ?? prev[h.id];
          }
        }
        dirtyRef.current = true;
        return next;
      });
      tickCountRef.current += 1;
      if (tickCountRef.current % 6 === 0) {
        setPositions((p) => {
          void persistPositions(p);
          return p;
        });
      }
    }, intervalMs);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, speed, activeHouseguests]);

  function togglePlaying() {
    setPlaying((p) => {
      if (p) void persistPositions(positions); // 暂停时落盘，避免闲逛进度丢失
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
      <p className="mb-3 text-xs text-white/40">观察模式：没有固定任务的房客会在屋里自由闲逛</p>

      <div className="mb-3 flex items-center justify-between rounded-xl bg-white/5 px-3 py-2">
        <div className="flex items-center gap-2">
          <button
            onClick={togglePlaying}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-accent text-sm"
          >
            {playing ? '❚❚' : '▶'}
          </button>
          <span className="text-sm tabular-nums">{String(hour).padStart(2, '0')}:00</span>
        </div>
        <div className="flex gap-1">
          {([1, 2, 4] as Speed[]).map((s) => (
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

      <div className="mb-2 flex items-center gap-3 px-1 text-[10px] text-white/40">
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
      <div className="flex flex-col gap-1.5">
        {activeHouseguests.map((h) => {
          const roomId = positions[h.id] ?? (h.isHaveNot ? HAVE_NOT_ROOM_ID : DEFAULT_ROOM_ID);
          const roomName = getRoom(roomId)?.name ?? '未知';
          return (
            <div key={h.id} className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-1.5 text-[11px]">
              <span className={h.isHaveNot ? 'text-rose-300' : 'text-white/80'}>
                {h.name}
                {week?.hohId === h.id && <span className="ml-1 text-amber-300">HOH</span>}
                {h.isHaveNot && <span className="ml-1 text-rose-300">贫民</span>}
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

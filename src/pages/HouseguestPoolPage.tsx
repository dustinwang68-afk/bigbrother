import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { EmptyState } from '../components/EmptyState';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { AvatarCropUpload } from '../components/AvatarCropUpload';
import {
  deleteHouseguestProfile,
  listHouseguestProfiles,
  putHouseguestProfile,
} from '../lib/db/indexedDb';
import type { HouseguestProfile } from '../game/types';
import { MAX_PERSONALITY_TAGS, PERSONALITY_TRAITS } from '../game/traits';
import { generateRandomHouseguestDraft } from '../game/randomHouseguest';
import { ORIGINAL_ARCHETYPE_DRAFTS } from '../game/originalArchetypeDrafts';
import { autoCropToCircleCenterSquare, readFileAsDataUrl } from '../lib/cropImage';

/** 旧版"网球主题批量导入"功能生成的房客，职业字段里会带这个关键词，用于一次性清理 */
const TENNIS_OCCUPATION_KEYWORD = '职业网球运动员';

function normalizeNameForMatch(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

type DraftProfile = Omit<HouseguestProfile, 'id' | 'createdAt' | 'updatedAt' | 'seasonHistory'>;

const EMPTY_DRAFT: DraftProfile = {
  name: '',
  age: 25,
  occupation: '',
  personality: '',
  personalityTags: [],
  hobbies: '',
  avatarDataUrl: null,
  physical: 50,
  socialIntelligence: 50,
  strategy: 50,
  threatManagement: 50,
  adaptability: 50,
  narrativeAwareness: 50,
};

function StatSlider({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <div className="mb-3">
      <div className="mb-1 flex items-center justify-between text-xs text-white/60">
        <span>{label}</span>
        <span>{value}</span>
      </div>
      <input
        type="range"
        min={0}
        max={100}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full"
      />
    </div>
  );
}

export function HouseguestPoolPage() {
  const navigate = useNavigate();
  const [profiles, setProfiles] = useState<HouseguestProfile[] | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null); // null = 未打开编辑；'new' = 新建
  const [draft, setDraft] = useState<DraftProfile>(EMPTY_DRAFT);
  const [saving, setSaving] = useState(false);
  const [avatarImporting, setAvatarImporting] = useState(false);
  const [archetypeImporting, setArchetypeImporting] = useState(false);
  const avatarFileInputRef = useRef<HTMLInputElement>(null);

  async function reload() {
    setProfiles(await listHouseguestProfiles());
  }

  useEffect(() => {
    void (async () => {
      const all = await listHouseguestProfiles();
      const tennisOnes = all.filter((p) => p.occupation.includes(TENNIS_OCCUPATION_KEYWORD));
      if (tennisOnes.length > 0) {
        for (const p of tennisOnes) {
          await deleteHouseguestProfile(p.id);
        }
        window.alert(`已自动清除房客库里 ${tennisOnes.length} 位网球主题房客，该批量导入功能也已下线。`);
        setProfiles(await listHouseguestProfiles());
      } else {
        setProfiles(all);
      }
    })();
  }, []);

  function openCreate() {
    setDraft(EMPTY_DRAFT);
    setEditingId('new');
  }

  function openEdit(p: HouseguestProfile) {
    setDraft({
      name: p.name,
      age: p.age,
      occupation: p.occupation,
      personality: p.personality,
      personalityTags: p.personalityTags ?? [],
      hobbies: p.hobbies,
      avatarDataUrl: p.avatarDataUrl,
      physical: p.physical,
      socialIntelligence: p.socialIntelligence,
      strategy: p.strategy,
      threatManagement: p.threatManagement,
      adaptability: p.adaptability,
      narrativeAwareness: p.narrativeAwareness,
    });
    setEditingId(p.id);
  }

  function toggleTag(tagId: string) {
    setDraft((d) => {
      if (d.personalityTags.includes(tagId)) {
        return { ...d, personalityTags: d.personalityTags.filter((t) => t !== tagId) };
      }
      if (d.personalityTags.length >= MAX_PERSONALITY_TAGS) return d;
      return { ...d, personalityTags: [...d.personalityTags, tagId] };
    });
  }

  function handleRandomize() {
    const existingNames = (profiles ?? []).filter((p) => p.id !== editingId).map((p) => p.name);
    const generated = generateRandomHouseguestDraft(existingNames);
    setDraft((d) => ({ ...generated, avatarDataUrl: d.avatarDataUrl }));
  }

  async function handleSave() {
    if (!draft.name.trim()) {
      window.alert('请填写姓名');
      return;
    }
    setSaving(true);
    try {
      const now = new Date().toISOString();
      if (editingId === 'new') {
        const profile: HouseguestProfile = {
          ...draft,
          id: crypto.randomUUID(),
          createdAt: now,
          updatedAt: now,
          seasonHistory: [],
        };
        await putHouseguestProfile(profile);
      } else if (editingId) {
        const existing = profiles?.find((p) => p.id === editingId);
        if (existing) {
          await putHouseguestProfile({ ...existing, ...draft, updatedAt: now });
        }
      }
      setEditingId(null);
      await reload();
    } finally {
      setSaving(false);
    }
  }

  async function handleBulkAvatarFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setAvatarImporting(true);
    try {
      const currentProfiles = profiles ?? (await listHouseguestProfiles());
      const byNormalizedName = new Map(currentProfiles.map((p) => [normalizeNameForMatch(p.name), p]));
      const now = new Date().toISOString();
      let matchedCount = 0;
      const unmatched: string[] = [];

      for (const file of Array.from(fileList)) {
        const baseName = file.name.replace(/\.[^.]+$/, '');
        const profile = byNormalizedName.get(normalizeNameForMatch(baseName));
        if (!profile) {
          unmatched.push(file.name);
          continue;
        }
        const rawDataUrl = await readFileAsDataUrl(file);
        const avatarDataUrl = await autoCropToCircleCenterSquare(rawDataUrl);
        await putHouseguestProfile({ ...profile, avatarDataUrl, updatedAt: now });
        matchedCount += 1;
      }

      await reload();

      const summary =
        `成功匹配并导入 ${matchedCount} / ${fileList.length} 张头像。` +
        (unmatched.length > 0
          ? `\n\n以下 ${unmatched.length} 个文件名没有匹配到房客姓名（请改成跟房客姓名完全一致再试一次）：\n${unmatched.slice(0, 20).join('\n')}${unmatched.length > 20 ? '\n…' : ''}`
          : '');
      window.alert(summary);
    } finally {
      setAvatarImporting(false);
      if (avatarFileInputRef.current) avatarFileInputRef.current.value = '';
    }
  }

  async function handleImportArchetypes() {
    if (!window.confirm(`导入一组 ${ORIGINAL_ARCHETYPE_DRAFTS.length} 位原创人设房客（六维分数已按人设原型配置好）？同名已存在的会跳过。`)) {
      return;
    }
    setArchetypeImporting(true);
    try {
      const currentProfiles = profiles ?? (await listHouseguestProfiles());
      const existingNames = new Set(currentProfiles.map((p) => p.name));
      const now = new Date().toISOString();
      let added = 0;
      for (const draft of ORIGINAL_ARCHETYPE_DRAFTS) {
        if (existingNames.has(draft.name)) continue;
        await putHouseguestProfile({
          ...draft,
          id: crypto.randomUUID(),
          createdAt: now,
          updatedAt: now,
          seasonHistory: [],
        });
        added += 1;
      }
      await reload();
      window.alert(
        added > 0
          ? `已导入 ${added} 位原创人设房客${added < ORIGINAL_ARCHETYPE_DRAFTS.length ? `（${ORIGINAL_ARCHETYPE_DRAFTS.length - added} 位同名房客已存在，跳过）` : ''}`
          : '这些人设房客都已经在房客库里了，没有新增。',
      );
    } finally {
      setArchetypeImporting(false);
    }
  }

  async function handleDelete(id: string) {
    if (!window.confirm('确定删除这位房客的档案吗？已参加过的赛季内数据不受影响。')) return;
    await deleteHouseguestProfile(id);
    await reload();
  }

  return (
    <div className="mx-auto max-w-md px-4 py-6">
      <div className="mb-4 flex items-center justify-between">
        <button onClick={() => navigate('/')} className="min-h-11 text-sm text-white/60">
          ← 返回
        </button>
        <h1 className="text-xl font-bold">房客库</h1>
        <div className="w-10" />
      </div>
      <p className="mb-4 text-sm text-white/50">
        房客库里的档案可以反复用于不同赛季（全明星赛季），每次加入赛季时会复制一份独立快照。
      </p>

      <input
        ref={avatarFileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => void handleBulkAvatarFiles(e.target.files)}
      />
      <button
        onClick={() => avatarFileInputRef.current?.click()}
        disabled={avatarImporting}
        className="mb-4 min-h-11 w-full rounded-xl border border-dashed border-white/20 px-4 py-3 text-sm text-white/70 disabled:opacity-50"
      >
        {avatarImporting ? '匹配导入中…' : '📁 批量导入头像（文件名 = 房客姓名，自动匹配）'}
      </button>
      <p className="mb-4 text-xs text-white/40">
        先把图片文件改名成跟房客姓名完全一样（例如"Luca Veron.jpg"），一次性多选上传，会自动匹配并裁成圆形头像；没匹配上的文件名会在导入后列出来。图片是你自己准备的素材，我这边只负责按文件名匹配和裁剪，不会帮你下载或生成任何人的照片。
      </p>

      <button
        onClick={() => void handleImportArchetypes()}
        disabled={archetypeImporting}
        className="mb-4 min-h-11 w-full rounded-xl border border-dashed border-white/20 px-4 py-3 text-sm text-white/70 disabled:opacity-50"
      >
        {archetypeImporting ? '导入中…' : '✨ 导入一组原创人设房客（16 位，六维分数已配置）'}
      </button>
      <p className="mb-4 text-xs text-white/40">
        16 位虚构人设房客，覆盖控场型大主持、扮猪吃老虎、戏剧核弹、逻辑流、读心流、反应快、气氛担当、直球派、反差萌、潜伏流、亲和辅助、共情直觉、高战力靶子等常见生存游戏人设原型，姓名、职业均为原创虚构，六维分数与人设描述一次性导入，可以直接编辑调整。
      </p>

      {profiles === null && <LoadingSkeleton lines={3} />}

      {profiles !== null && profiles.length === 0 && (
        <EmptyState
          title="房客库是空的"
          description="先创建几位房客档案，之后可以在任何赛季里直接选用"
          action={{ label: '新建房客', onClick: openCreate }}
        />
      )}

      {profiles !== null && profiles.length > 0 && (
        <div className="flex flex-col gap-3">
          {profiles.map((p) => (
            <div key={p.id} className="flex items-center gap-3 rounded-xl bg-white/5 px-4 py-3">
              <div className="h-12 w-12 shrink-0 overflow-hidden rounded-full bg-white/10">
                {p.avatarDataUrl && <img src={p.avatarDataUrl} alt={p.name} className="h-full w-full object-cover" />}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">
                  {p.name} <span className="text-xs text-white/40">· {p.age} 岁</span>
                </p>
                <p className="truncate text-xs text-white/50">{p.occupation || '职业未填写'}</p>
                <p className="text-xs text-white/40">
                  体{p.physical} 社{p.socialIntelligence} 策{p.strategy} 威{p.threatManagement} 适{p.adaptability} 叙
                  {p.narrativeAwareness} · 参赛 {p.seasonHistory.length} 季
                </p>
                {p.personalityTags?.length > 0 && (
                  <p className="mt-1 flex flex-wrap gap-1">
                    {p.personalityTags.map((tagId) => (
                      <span key={tagId} className="rounded-full bg-brand-accent/20 px-1.5 py-0.5 text-[10px] text-brand-accent">
                        {PERSONALITY_TRAITS.find((t) => t.id === tagId)?.label ?? tagId}
                      </span>
                    ))}
                  </p>
                )}
              </div>
              <button onClick={() => openEdit(p)} className="min-h-11 shrink-0 px-2 text-sm text-brand-accent">
                编辑
              </button>
              <button onClick={() => handleDelete(p.id)} className="min-h-11 shrink-0 px-2 text-sm text-red-400">
                删除
              </button>
            </div>
          ))}
          <button
            onClick={openCreate}
            className="min-h-11 rounded-xl border border-dashed border-white/20 px-4 py-3 text-sm text-white/60"
          >
            + 新建房客
          </button>
        </div>
      )}

      {editingId !== null && (
        <div className="fixed inset-0 z-40 overflow-y-auto bg-black/90 px-4 py-6">
          <div className="mx-auto max-w-md">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold">{editingId === 'new' ? '新建房客档案' : '编辑房客档案'}</h2>
              <button
                onClick={handleRandomize}
                className="min-h-9 rounded-full border border-dashed border-white/20 px-3 text-xs text-white/60"
              >
                🎲 随机生成
              </button>
            </div>

            <div className="mb-4">
              <AvatarCropUpload
                value={draft.avatarDataUrl}
                onChange={(dataUrl) => setDraft((d) => ({ ...d, avatarDataUrl: dataUrl }))}
              />
            </div>

            <label className="mb-1 block text-xs text-white/60">姓名</label>
            <input
              value={draft.name}
              onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
              className="mb-3 w-full rounded-lg bg-white/10 px-3 py-2"
              placeholder="房客姓名"
            />

            <label className="mb-1 block text-xs text-white/60">年龄</label>
            <input
              type="number"
              value={draft.age}
              onChange={(e) => setDraft((d) => ({ ...d, age: Number(e.target.value) }))}
              className="mb-3 w-full rounded-lg bg-white/10 px-3 py-2"
            />

            <label className="mb-1 block text-xs text-white/60">职业</label>
            <input
              value={draft.occupation}
              onChange={(e) => setDraft((d) => ({ ...d, occupation: e.target.value }))}
              className="mb-3 w-full rounded-lg bg-white/10 px-3 py-2"
              placeholder="例如：程序员、健身教练"
            />

            <label className="mb-1 block text-xs text-white/60">性格描述（仅展示，不影响决策）</label>
            <input
              value={draft.personality}
              onChange={(e) => setDraft((d) => ({ ...d, personality: e.target.value }))}
              className="mb-2 w-full rounded-lg bg-white/10 px-3 py-2"
              placeholder="例如：好胜、敏感、重情义"
            />
            <label className="mb-1 block text-xs text-white/60">
              性格标签（最多选 {MAX_PERSONALITY_TAGS} 个，真正影响游戏内决策）
            </label>
            <div className="mb-4 flex flex-wrap gap-2">
              {PERSONALITY_TRAITS.map((trait) => {
                const selected = draft.personalityTags.includes(trait.id);
                return (
                  <button
                    key={trait.id}
                    type="button"
                    onClick={() => toggleTag(trait.id)}
                    title={trait.effect}
                    className={`min-h-9 rounded-full px-3 text-xs ${
                      selected ? 'bg-brand-accent text-black' : 'bg-white/10 text-white/60'
                    }`}
                  >
                    {trait.label}
                  </button>
                );
              })}
            </div>

            <label className="mb-1 block text-xs text-white/60">
              爱好（关键词会影响自由活动日好感度与心情，例如健身/读书/棋牌/烹饪/园艺/音乐/台球/社交）
            </label>
            <input
              value={draft.hobbies}
              onChange={(e) => setDraft((d) => ({ ...d, hobbies: e.target.value }))}
              className="mb-4 w-full rounded-lg bg-white/10 px-3 py-2"
              placeholder="例如：健身、下厨、八卦"
            />

            <p className="mb-2 text-xs text-white/40">
              六维能力值：参考《老大哥》选手需要的六种核心素质，会真实影响竞赛胜率、提名/投票/陪审团决策
            </p>
            <StatSlider label="体能/竞赛能力" value={draft.physical} onChange={(v) => setDraft((d) => ({ ...d, physical: v }))} />
            <StatSlider
              label="社交智力（读人/共情/信息管理）"
              value={draft.socialIntelligence}
              onChange={(v) => setDraft((d) => ({ ...d, socialIntelligence: v }))}
            />
            <StatSlider
              label="策略思维（规划/结盟判断）"
              value={draft.strategy}
              onChange={(v) => setDraft((d) => ({ ...d, strategy: v }))}
            />
            <StatSlider
              label="威胁管理与自我调节（让自己显得没那么有威胁）"
              value={draft.threatManagement}
              onChange={(v) => setDraft((d) => ({ ...d, threatManagement: v }))}
            />
            <StatSlider
              label="适应力与韧性（应对突发赛制/被孤立后恢复）"
              value={draft.adaptability}
              onChange={(v) => setDraft((d) => ({ ...d, adaptability: v }))}
            />
            <StatSlider
              label="叙事意识与人设感知（陪审团是否共情你的游戏线）"
              value={draft.narrativeAwareness}
              onChange={(v) => setDraft((d) => ({ ...d, narrativeAwareness: v }))}
            />

            <div className="mt-4 flex gap-3">
              <button
                onClick={() => setEditingId(null)}
                className="min-h-11 flex-1 rounded-xl bg-white/10 px-4 py-3 font-medium"
              >
                取消
              </button>
              <button
                onClick={handleSave}
                disabled={saving}
                className="min-h-11 flex-1 rounded-xl bg-brand-accent px-4 py-3 font-medium disabled:opacity-50"
              >
                {saving ? '保存中…' : '保存'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

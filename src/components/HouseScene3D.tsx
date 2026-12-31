import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { RoomDef, FloorDef } from '../game/house';
import type { Houseguest } from '../game/types';

interface HouseScene3DProps {
  floorDef: FloorDef;
  rooms: RoomDef[];
  occupantsByRoom: Map<string, Houseguest[]>;
  hohId: string | null;
}

/** 走路动画耗时（毫秒）：换房间时从旧位置走到新位置 */
const WALK_DURATION_MS = 1400;
const ROOM_FLOOR_Y = 0;
const BODY_HEIGHT = 34;
const BODY_RADIUS = 9;

function roomColor(room: RoomDef): number {
  if (room.isHaveNotRoom) return 0x4a2330;
  if (room.name === '走廊') return 0x2a2a38;
  if (room.isFoodRoom) return 0x4a3a2a;
  if (room.isBathRoom) return 0x2a3a46;
  return 0x33344a;
}

/** 把一个字符串稳定地哈希成一个 0-1 的小数，用来给同一个人在同一个房间里分配一个固定的站位偏移 */
function hashToUnit(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash * 31 + input.charCodeAt(i)) | 0;
  }
  return (Math.abs(hash) % 1000) / 1000;
}

/** 房间内的站位：按人数把房间地板分成几行几列的网格，每个人用 id 哈希取一个稳定格子，
 * 同时叠加一点哈希得到的小偏移，避免所有人站成一条死板的线 */
function slotInRoom(room: RoomDef, houseguestId: string, indexInRoom: number, countInRoom: number): { x: number; z: number } {
  const marginFrac = 0.22;
  const usableW = room.rect.w * (1 - marginFrac * 2);
  const usableH = room.rect.h * (1 - marginFrac * 2);
  const cols = Math.max(1, Math.ceil(Math.sqrt(countInRoom)));
  const rows = Math.max(1, Math.ceil(countInRoom / cols));
  const col = indexInRoom % cols;
  const row = Math.floor(indexInRoom / cols);
  const cellW = usableW / cols;
  const cellH = usableH / rows;
  const jitterX = (hashToUnit(houseguestId + 'x') - 0.5) * cellW * 0.5;
  const jitterZ = (hashToUnit(houseguestId + 'z') - 0.5) * cellH * 0.5;
  const x = room.rect.x + room.rect.w * marginFrac + cellW * (col + 0.5) + jitterX;
  const z = room.rect.y + room.rect.h * marginFrac + cellH * (row + 0.5) + jitterZ;
  return { x, z };
}

function makeLabelSprite(text: string, opts?: { bg?: string; fg?: string; fontPx?: number }): THREE.Sprite {
  const fontPx = opts?.fontPx ?? 28;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  ctx.font = `${fontPx}px sans-serif`;
  const paddingX = 14;
  const textWidth = ctx.measureText(text).width;
  canvas.width = Math.ceil(textWidth + paddingX * 2);
  canvas.height = fontPx + 16;
  ctx.font = `${fontPx}px sans-serif`;
  ctx.fillStyle = opts?.bg ?? 'rgba(0,0,0,0.45)';
  ctx.beginPath();
  const r = 8;
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(0, 0, canvas.width, canvas.height, r);
  } else {
    ctx.rect(0, 0, canvas.width, canvas.height);
  }
  ctx.fill();
  ctx.fillStyle = opts?.fg ?? 'rgba(255,255,255,0.85)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 1);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true });
  const sprite = new THREE.Sprite(material);
  const scale = 0.5;
  sprite.scale.set(canvas.width * scale, canvas.height * scale, 1);
  return sprite;
}

/** 房客的"头像头"贴图：有照片就画成圆形裁切，没有就画姓名首字母 */
function makeAvatarTexture(houseguest: Houseguest): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.save();
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  ctx.fillStyle = '#1a1a2e';
  ctx.fillRect(0, 0, size, size);
  if (houseguest.avatarDataUrl) {
    // 图片是异步加载的；先占位，加载完成后把纹理标记为需要刷新
    const img = new Image();
    img.onload = () => {
      ctx.drawImage(img, 0, 0, size, size);
      texture.needsUpdate = true;
    };
    img.src = houseguest.avatarDataUrl;
  } else {
    ctx.fillStyle = '#e94560';
    ctx.font = `bold ${size * 0.45}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(houseguest.name.slice(0, 1), size / 2, size / 2 + 2);
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2);
  ctx.stroke();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

interface FigureEntry {
  group: THREE.Group;
  body: THREE.Mesh;
  statusDisc: THREE.Mesh;
  avatarSprite: THREE.Sprite;
  nameSprite: THREE.Sprite;
  roomId: string;
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
  walkStartTs: number;
}

export function HouseScene3D({ floorDef, rooms, occupantsByRoom, hohId }: HouseScene3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const figuresRef = useRef<Map<string, FigureEntry>>(new Map());
  const floorGroupRef = useRef<THREE.Group | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const currentFloorNumberRef = useRef<number | null>(null);

  // ---- 场景初始化（挂载一次；楼层地板在下面单独的 effect 里重建） ----
  useEffect(() => {
    const maybeContainer = containerRef.current;
    if (!maybeContainer) return;
    const container: HTMLDivElement = maybeContainer;

    const scene = new THREE.Scene();
    scene.background = null;
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(42, 1, 1, 4000);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(renderer.domElement);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';

    const ambient = new THREE.AmbientLight(0xffffff, 0.75);
    const directional = new THREE.DirectionalLight(0xffffff, 0.9);
    directional.position.set(150, 400, 250);
    scene.add(ambient, directional);

    const floorGroup = new THREE.Group();
    floorGroupRef.current = floorGroup;
    scene.add(floorGroup);

    const figuresGroup = new THREE.Group();
    figuresGroup.name = 'figures';
    scene.add(figuresGroup);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 150;
    controls.maxDistance = 900;
    controls.minPolarAngle = Math.PI * 0.08;
    controls.maxPolarAngle = Math.PI * 0.46;

    cameraRef.current = camera;
    controlsRef.current = controls;

    function resize() {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w === 0 || h === 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    }

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);
    resize();

    let raf = 0;
    function animate() {
      raf = requestAnimationFrame(animate);
      const now = Date.now();
      for (const entry of figuresRef.current.values()) {
        const t = Math.min(1, (now - entry.walkStartTs) / WALK_DURATION_MS);
        const eased = t * t * (3 - 2 * t); // smoothstep
        const x = entry.fromX + (entry.toX - entry.fromX) * eased;
        const z = entry.fromZ + (entry.toZ - entry.fromZ) * eased;
        entry.group.position.set(x, ROOM_FLOOR_Y, z);
        // 走动时身体轻轻"摇晃"一下，站定不动时恢复直立
        const bob = t < 1 ? Math.sin(now / 90) * 2 : 0;
        entry.body.position.y = BODY_HEIGHT / 2 + BODY_RADIUS + bob;
      }
      controls.update();
      renderer.render(scene, camera);
    }
    animate();

    return () => {
      cancelAnimationFrame(raf);
      resizeObserver.disconnect();
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
      sceneRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
      currentFloorNumberRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- 楼层地板重建：切换楼层 / 户型数据变化时 ----
  useEffect(() => {
    const scene = sceneRef.current;
    const floorGroup = floorGroupRef.current;
    if (!scene || !floorGroup) return;

    while (floorGroup.children.length > 0) {
      const child = floorGroup.children[0];
      floorGroup.remove(child);
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        (child.material as THREE.Material).dispose();
      }
    }

    for (const room of rooms) {
      const geometry = new THREE.BoxGeometry(room.rect.w - 2, 4, room.rect.h - 2);
      const material = new THREE.MeshStandardMaterial({ color: roomColor(room), roughness: 0.9 });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(room.rect.x + room.rect.w / 2, -2, room.rect.y + room.rect.h / 2);
      floorGroup.add(mesh);

      const edgesGeom = new THREE.EdgesGeometry(geometry);
      const edges = new THREE.LineSegments(edgesGeom, new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35 }));
      edges.position.copy(mesh.position);
      floorGroup.add(edges);

      if (room.name !== '走廊') {
        const label = makeLabelSprite(room.name, { fontPx: 30 });
        label.position.set(room.rect.x + room.rect.w / 2, 2, room.rect.y + room.rect.h / 2);
        label.renderOrder = 1;
        floorGroup.add(label);
      }
    }

    // 相机对准整层楼：从斜上方俯瞰，像模拟人生的"去屋顶"视角。
    // 只有切换楼层（不同户型尺寸）时才重新摆相机，避免每次房客挪动房间都把用户手动转的视角弹回去。
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (camera && controls && currentFloorNumberRef.current !== floorDef.floor) {
      currentFloorNumberRef.current = floorDef.floor;
      const centerX = floorDef.width / 2;
      const centerZ = floorDef.height / 2;
      const maxDim = Math.max(floorDef.width, floorDef.height);
      camera.position.set(centerX, maxDim * 0.85, centerZ + maxDim * 0.75);
      controls.target.set(centerX, 0, centerZ);
      controls.update();
    }
  }, [rooms, floorDef]);

  // ---- 房客小人：新增/移除/移动 ----
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    const figuresGroup = scene.children.find((c) => c.name === 'figures') as THREE.Group | undefined;
    if (!figuresGroup) return;

    const seenIds = new Set<string>();
    const roomById = new Map(rooms.map((r) => [r.id, r]));

    for (const [roomId, occupants] of occupantsByRoom.entries()) {
      const room = roomById.get(roomId);
      if (!room) continue;
      occupants.forEach((h, index) => {
        seenIds.add(h.id);
        const slot = slotInRoom(room, h.id, index, occupants.length);
        let entry = figuresRef.current.get(h.id);

        if (!entry) {
          const group = new THREE.Group();
          const worstStat = Math.min(h.mood, h.satiety);
          const bodyColor = worstStat < 30 ? 0xef4444 : worstStat < 60 ? 0xfacc15 : 0x22c55e;
          const bodyGeom = new THREE.CapsuleGeometry(BODY_RADIUS, BODY_HEIGHT - BODY_RADIUS * 2, 4, 8);
          const bodyMat = new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.6 });
          const body = new THREE.Mesh(bodyGeom, bodyMat);
          body.position.y = BODY_HEIGHT / 2 + BODY_RADIUS;
          group.add(body);

          const discColor = h.isHaveNot ? 0xfb7185 : h.id === hohId ? 0xfbbf24 : 0x64748b;
          const discGeom = new THREE.CylinderGeometry(BODY_RADIUS + 4, BODY_RADIUS + 4, 1.5, 16);
          const discMat = new THREE.MeshStandardMaterial({ color: discColor, roughness: 0.8 });
          const statusDisc = new THREE.Mesh(discGeom, discMat);
          statusDisc.position.y = 1;
          group.add(statusDisc);

          const avatarTexture = makeAvatarTexture(h);
          const avatarMat = new THREE.SpriteMaterial({ map: avatarTexture, depthTest: false });
          const avatarSprite = new THREE.Sprite(avatarMat);
          avatarSprite.scale.set(20, 20, 1);
          avatarSprite.position.y = BODY_HEIGHT + BODY_RADIUS * 2 + 8;
          avatarSprite.renderOrder = 2;
          group.add(avatarSprite);

          const nameSprite = makeLabelSprite(h.name, { fontPx: 24 });
          nameSprite.position.y = BODY_HEIGHT + BODY_RADIUS * 2 - 6;
          nameSprite.renderOrder = 1;
          group.add(nameSprite);

          group.position.set(slot.x, ROOM_FLOOR_Y, slot.z);
          figuresGroup.add(group);

          entry = {
            group,
            body,
            statusDisc,
            avatarSprite,
            nameSprite,
            roomId,
            fromX: slot.x,
            fromZ: slot.z,
            toX: slot.x,
            toZ: slot.z,
            walkStartTs: Date.now() - WALK_DURATION_MS,
          };
          figuresRef.current.set(h.id, entry);
        } else {
          // 已有这个人的小人：如果房间变了（或房间内站位因人数变化而调整），就让它"走"过去
          if (entry.roomId !== roomId || entry.toX !== slot.x || entry.toZ !== slot.z) {
            entry.fromX = entry.group.position.x;
            entry.fromZ = entry.group.position.z;
            entry.toX = slot.x;
            entry.toZ = slot.z;
            entry.walkStartTs = Date.now();
            entry.roomId = roomId;
          }
          // 心情/饱腹/HOH 状态可能变化，颜色跟着刷新
          const worstStat = Math.min(h.mood, h.satiety);
          const bodyColor = worstStat < 30 ? 0xef4444 : worstStat < 60 ? 0xfacc15 : 0x22c55e;
          (entry.body.material as THREE.MeshStandardMaterial).color.setHex(bodyColor);
          const discColor = h.isHaveNot ? 0xfb7185 : h.id === hohId ? 0xfbbf24 : 0x64748b;
          (entry.statusDisc.material as THREE.MeshStandardMaterial).color.setHex(discColor);
        }
      });
    }

    // 移除不再在住/不在当前楼层的小人
    for (const [id, entry] of figuresRef.current.entries()) {
      if (!seenIds.has(id)) {
        figuresGroup.remove(entry.group);
        entry.body.geometry.dispose();
        (entry.body.material as THREE.Material).dispose();
        entry.statusDisc.geometry.dispose();
        (entry.statusDisc.material as THREE.Material).dispose();
        (entry.avatarSprite.material as THREE.SpriteMaterial).map?.dispose();
        entry.avatarSprite.material.dispose();
        (entry.nameSprite.material as THREE.SpriteMaterial).map?.dispose();
        entry.nameSprite.material.dispose();
        figuresRef.current.delete(id);
      }
    }
  }, [occupantsByRoom, rooms, hohId]);

  return <div ref={containerRef} className="h-full w-full" />;
}

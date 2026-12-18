import * as THREE from 'three';
import { CONFIG } from '../app/config';
import { clamp } from '../core/math';
import type { AppearanceDefinition } from '../gameplay/appearanceCatalog';
import { BlobShadow } from './BlobShadow';

export interface PlayerViewState {
  readonly x: number;
  /** 脚底高度（m） */
  readonly y: number;
  readonly z: number;
  /** 当前碰撞高度（站立 1.8 / 滑铲 0.9） */
  readonly height: number;
  /** 脚下地面高度；null 表示断崖（隐藏 blob 阴影） */
  readonly groundY: number | null;
  /** 受击闪红剩余时间（s）；仅表现，不是无敌 */
  readonly hurtFlashRemaining: number;
}

interface TrackedMaterial {
  readonly material: THREE.MeshStandardMaterial;
  readonly baseEmissive: THREE.Color;
  readonly baseIntensity: number;
}

/** 柔和光晕贴图（径向平方衰减）：64×64 RGBA，中心亮、边缘透明 */
function createGlowTexture(): THREE.DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = ((x + 0.5) / size) * 2 - 1;
      const dy = ((y + 0.5) / size) * 2 - 1;
      const d = Math.min(1, Math.hypot(dx, dy));
      const a = Math.pow(1 - d, 2.4);
      const index = (y * size + x) * 4;
      data[index] = 255;
      data[index + 1] = 255;
      data[index + 2] = 255;
      data[index + 3] = Math.round(a * 255);
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** 浮游棱晶：绕身旋转的三枚小八面体（半径 m 与轨道相位） */
const SHARD_COUNT = 3;
const SHARD_RADIUS = 0.085;
const SHARD_ORBIT_RADIUS = 0.62;
const SHARD_HEIGHT = 0.95;

/** 落地压缩的回弹时长（s）与强度 */
const LAND_SQUASH_TIME = 0.2;
const LAND_SQUASH_AMOUNT = 0.16;
/** 跑动起伏：频率（rad/s）与幅度（m） */
const RUN_CADENCE = 15;
const RUN_BOB = 0.055;
/** 滑铲前倾角（rad）与变道侧倾上限（rad） */
const SLIDE_LEAN = 0.34;
const TURN_LEAN_MAX = 0.22;

/**
 * 角色视图（P7 改为按外观装配；画质升级加入程序化动画与实时阴影）：
 * - `setCharacter(root)` 接收 AssetLoader 加载的 GLB 或 ProceduralCharacter 程序化模型；
 * - 碰撞始终是代码里的胶囊（参见 FILE_STRUCTURE 硬规则 7），外观只影响表现（当前只保留棱镜）；
 * - 程序化动画（仅表现，不参与判定）：跑动起伏、跳跃拉伸、落地压缩、滑铲前倾、变道侧倾；
 * - 受击 0.25s 闪红保留；glb / 程序化网格都投射并接收实时阴影。
 */
export class PlayerView {
  public readonly group: THREE.Group;
  public readonly shadow: BlobShadow;
  private readonly standHeight: number;
  private readonly hurtColor = new THREE.Color(0xff3b30);
  /** 角色光环（不随身体压缩变形）：光晕精灵 + 浮游棱晶 */
  private readonly aura = new THREE.Group();
  private readonly halo: THREE.Sprite;
  private readonly haloMaterial: THREE.SpriteMaterial;
  private readonly shardMaterial: THREE.MeshStandardMaterial;
  private readonly shards: THREE.Mesh[] = [];
  private tracked: TrackedMaterial[] = [];
  private elapsed = 0;
  private character: THREE.Object3D | null = null;
  private appearanceId: string | null = null;
  private source: 'procedural' | 'glb' = 'procedural';
  /** 跑动相位（累积） */
  private runPhase = 0;
  /** 落地压缩计时（0 = 无；> 0 = 剩余时间） */
  private landTimer = 0;
  private wasGrounded = true;
  /** 平滑后的侧倾 / 前倾 / 缩放 */
  private leanZ = 0;
  private leanX = 0;
  private stretchY = 1;
  private squashXZ = 1;
  private previousX: number | null = null;

  constructor(scene: THREE.Scene) {
    this.standHeight = CONFIG.player.standHeight;
    this.group = new THREE.Group();
    this.group.name = 'player';
    scene.add(this.group);
    this.shadow = new BlobShadow(CONFIG.player.radius * 1.5);
    scene.add(this.shadow.mesh);

    // 棱镜光环：柔光精灵（加色混合、随身体被遮挡形成轮廓光）+ 三枚绕身浮游晶片
    this.haloMaterial = new THREE.SpriteMaterial({
      map: createGlowTexture(),
      color: 0x37f5d4,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.28,
    });
    this.halo = new THREE.Sprite(this.haloMaterial);
    this.halo.scale.setScalar(2.1);
    this.halo.position.y = SHARD_HEIGHT;
    this.halo.renderOrder = 2;
    this.aura.add(this.halo);

    this.shardMaterial = new THREE.MeshStandardMaterial({
      color: 0xe8fffb,
      emissive: 0x37f5d4,
      emissiveIntensity: 1.25,
      roughness: 0.25,
      metalness: 0.35,
    });
    const shardGeometry = new THREE.OctahedronGeometry(SHARD_RADIUS, 0);
    for (let i = 0; i < SHARD_COUNT; i += 1) {
      const shard = new THREE.Mesh(shardGeometry, this.shardMaterial);
      const scale = 0.8 + (i % 2) * 0.35;
      shard.scale.setScalar(scale);
      this.shards.push(shard);
      this.aura.add(shard);
    }
    this.aura.position.set(0, 0, 0);
    scene.add(this.aura);
  }

  /** 切换 / 装配外观模型（可反复调用；旧模型会被移除） */
  setCharacter(
    root: THREE.Object3D,
    appearance: AppearanceDefinition,
    source: 'procedural' | 'glb' = 'procedural',
  ): void {
    if (this.character !== null) {
      this.group.remove(this.character);
    }
    this.appearanceId = appearance.id;
    this.source = source;
    this.character = root;
    this.group.add(root);
    this.tracked = [];
    root.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      // 实时阴影（P7 画质升级）：角色投射并接收阴影
      object.castShadow = true;
      object.receiveShadow = true;
      const rawMaterial: unknown = object.material;
      const material = Array.isArray(rawMaterial) ? (rawMaterial[0] as unknown) : rawMaterial;
      if (material instanceof THREE.MeshStandardMaterial) {
        this.tracked.push({
          material,
          baseEmissive: material.emissive.clone(),
          baseIntensity: material.emissiveIntensity,
        });
      }
    });
    // 阴影色调跟随外观（贴合地面、只作氛围提示）；光环配色同样跟随外观
    this.shadow.setTone(appearance.palette.shadow);
    this.haloMaterial.color.set(appearance.palette.primary);
    this.shardMaterial.color.set(appearance.palette.accent);
    this.shardMaterial.emissive.set(appearance.palette.primary);
  }

  /** 当前显示的外观 id（调试面板与冒烟用） */
  get currentAppearance(): string {
    return this.appearanceId ?? 'none';
  }

  /** 当前模型来源：glb / procedural（加载失败自动兜底） */
  get currentSource(): string {
    return this.source;
  }

  update(state: PlayerViewState, frameDelta: number): void {
    const dt = Math.max(frameDelta, 0);
    this.elapsed += dt;

    const grounded = state.groundY !== null && state.y - state.groundY < 0.04;
    // 落地瞬间触发压缩回弹
    if (grounded && !this.wasGrounded) {
      this.landTimer = LAND_SQUASH_TIME;
    }
    this.wasGrounded = grounded;

    // 跑动相位：只在地面奔跑时推进
    const sliding = state.height < this.standHeight * 0.85;
    if (grounded && !sliding) this.runPhase += dt * RUN_CADENCE;

    // 横向移动速度（用于变道侧倾）
    const dx = this.previousX === null ? 0 : state.x - this.previousX;
    this.previousX = state.x;
    const targetLeanZ = clamp(-dx * 2.2, -TURN_LEAN_MAX, TURN_LEAN_MAX);
    const targetLeanX = sliding ? SLIDE_LEAN : 0;
    const smooth = 1 - Math.exp(-12 * dt);
    this.leanZ += (targetLeanZ - this.leanZ) * smooth;
    this.leanX += (targetLeanX - this.leanX) * smooth;

    // 落地压缩 → 回弹；空中轻微拉伸
    this.landTimer = Math.max(0, this.landTimer - dt);
    const landFactor = this.landTimer > 0 ? Math.sin((this.landTimer / LAND_SQUASH_TIME) * Math.PI) : 0;
    const airHeight = state.groundY === null ? 0 : Math.max(0, state.y - state.groundY);
    const targetStretch = grounded ? 1 : 1 + clamp(airHeight * 0.02, 0, 0.07);
    const targetSquash = 1 + landFactor * LAND_SQUASH_AMOUNT;
    this.stretchY += (targetStretch - this.stretchY) * (1 - Math.exp(-10 * dt));
    this.squashXZ += (targetSquash - this.squashXZ) * (1 - Math.exp(-16 * dt));

    // 滑铲时按碰撞高度纵向压缩；底部始终贴合脚底 y
    const slideCompress = clamp(state.height / this.standHeight, 0.1, 1.2);
    const bob = grounded && !sliding ? Math.abs(Math.sin(this.runPhase)) * RUN_BOB : 0;
    this.group.scale.set(
      this.squashXZ * (2 - this.stretchY),
      slideCompress * this.stretchY * (2 - this.squashXZ),
      this.squashXZ * (2 - this.stretchY),
    );
    this.group.position.set(state.x, state.y + bob, state.z);
    this.group.rotation.set(this.leanX, 0, this.leanZ);

    // 棱镜光环：光晕随呼吸脉动，晶片绕身浮动（跟脚底位置、不随身体压缩）
    this.aura.position.set(state.x, state.y, state.z);
    this.haloMaterial.opacity = 0.22 + 0.1 * (0.5 + 0.5 * Math.sin(this.elapsed * 3.4));
    this.halo.scale.setScalar(1.95 + 0.18 * Math.sin(this.elapsed * 2.6));
    const orbit = this.elapsed * 2.3;
    for (let i = 0; i < this.shards.length; i += 1) {
      const shard = this.shards[i];
      if (shard === undefined) continue;
      const angle = orbit + (i * Math.PI * 2) / SHARD_COUNT;
      const radius = SHARD_ORBIT_RADIUS + 0.07 * Math.sin(this.elapsed * 1.8 + i * 1.3);
      const height = SHARD_HEIGHT + 0.3 * Math.sin(this.elapsed * 2.2 + i * 1.9);
      shard.position.set(Math.cos(angle) * radius, height, Math.sin(angle) * radius);
      shard.rotation.set(this.elapsed * 1.9 + i * 0.7, this.elapsed * 2.8 + i, this.elapsed * 1.3);
    }

    if (state.groundY === null) {
      this.shadow.mesh.visible = false;
    } else {
      this.shadow.mesh.visible = true;
      this.shadow.mesh.position.y = state.groundY + 0.02;
      this.shadow.setPosition(state.x, state.z);
      const heightAboveGround = Math.max(0, state.y - state.groundY);
      this.shadow.setOpacity(clamp(0.3 - heightAboveGround * 0.1, 0.06, 0.3));
    }

    // 受击反馈：命中后 0.25s 闪红（完整闪白 / 轮廓 / 镜头震动在 P8）
    const flashing = state.hurtFlashRemaining > 0;
    const pulse = flashing ? (Math.sin(this.elapsed * 45) * 0.5 + 0.5) * 0.7 : 0;
    for (const entry of this.tracked) {
      if (flashing) {
        entry.material.emissive.copy(this.hurtColor);
        entry.material.emissiveIntensity = pulse;
      } else {
        entry.material.emissive.copy(entry.baseEmissive);
        entry.material.emissiveIntensity = entry.baseIntensity;
      }
    }
  }
}

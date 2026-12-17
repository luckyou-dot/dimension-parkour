import * as THREE from 'three';
import { CONFIG } from '../app/config';
import { missileBand } from '../gameplay/projectiles/Missile';
import type { Projectile } from '../gameplay/projectiles/ProjectileSpawner';
import { warningProgress } from '../gameplay/projectiles/Warning';
import { obstaclePaletteFor } from './themes/obstaclePalette';

/** 2D 代理所在的切片内侧面：朝 −X 的平面，位于中央切片内（与 ObstacleView 一致） */
const PROXY_X = CONFIG.world.sliceHalfWidth - 0.05;
/** 轨迹带沿 z 的分段数：按中心线采样，弯道上贴着车道走 */
const STRIP_SEGMENTS = 16;
/** 导弹预警射线越过会合点多画一小段（m）：让玩家看得出「就是这里」 */
const STRIP_OVERRUN = 1.5;
/** 2D 轨迹带的厚度（m）：侧视下太细会看不见 */
const PROXY_BAND_HEIGHT = 0.18;
/** 预警闪烁频率（Hz）：刚生成时慢闪，越临近命中闪得越快 */
const WARN_FLASH_MIN_HZ = 6;
const WARN_FLASH_MAX_HZ = 18;
/** 预警透明度的基础 / 闪烁幅度 / 随进度追加的亮度（0–1） */
const WARN_BASE_OPACITY = 0.55;
const WARN_FLASH_AMPLITUDE = 0.3;
const WARN_PROGRESS_OPACITY = 0.35;
/** 激光射线（中心线 / 亮芯）的半宽（m）与从带面抬起的离地量（m）：高于带面避免深度冲突 */
const STRIP_LINE_WIDTH = 0.08;
const RAY_LIFT = 0.02;
/** 射线亮芯的最低不透明度：即使带面暗下去，红线也始终清晰可见 */
const RAY_BASE_OPACITY = 0.55;
const RAY_PROGRESS_OPACITY = 0.45;
/** 2D 代理里的红线亮芯宽度（相对带面半高 PROXY_BAND_HEIGHT 的比例） */
const PROXY_RAY_HEIGHT_RATIO = 0.34;
/** 2D 独立红线的粗细（m）：侧视里像一条真正的激光 */
const PROXY_RAY_WIDTH = 0.16;

export interface ProjectileViewContext {
  /** 当前是否为 2D 切片视图：飞行物收拢到中道，预警改用切片内侧面的扁平代理 */
  readonly view2d: boolean;
  /** 中心线在世界 x 上的位置 */
  readonly centerline: (z: number) => number;
  /** 中心线斜率 dx/dz */
  readonly slopeAt: (z: number) => number;
  /** 表现用时间（s）：预警闪烁 / 陨石自转 */
  readonly time: number;
  /**
   * 角色当前 z：2D 侧视的预警射线一直射到角色身上（而不是止于会合点——
   * 会合点在玩家前方约 15m，正在 2D 画面右边界之外，看不到）。
   * 缺省 0（单测不传时射线射到 z = 0）。
   */
  readonly playerZ?: number;
}

interface Slot {
  /** 弹体 / 陨石（真实几何）：原点在飞行物中心 */
  readonly group: THREE.Group;
  readonly missile: THREE.Group;
  /** 竖直尾翼：高度按低空 / 高空导弹的判定盒缩放，「画出来的就是判定的」 */
  readonly fin: THREE.Mesh;
  readonly meteor: THREE.Mesh;
  /** 冲击波体积（陨石落地后）：与判定盒同尺寸 */
  readonly shock: THREE.Mesh;
  /** 3D 轨迹带（导弹）：带面 + 中心线 + 细线射线（子节点为 ray / rayBand） */
  readonly strip: THREE.Mesh;
  readonly ray: THREE.Line;
  readonly rayBand: THREE.Mesh;
  /** 3D 会合点的红点（挂在 strip 下，用世界坐标摆放） */
  readonly dot: THREE.Mesh;
  readonly stripPositions: THREE.BufferAttribute;
  readonly rayPositions: THREE.BufferAttribute;
  readonly rayBandPositions: THREE.BufferAttribute;
  /** 3D 落点圈（陨石） */
  readonly ring: THREE.Group;
  /** 2D 轨迹带（导弹）：切片内侧面的红色条带 */
  readonly proxyBand: THREE.Mesh;
  readonly proxyBandRay: THREE.Mesh;
  /** 2D 独立红线（导弹）：与本体同高、从弹体射到会合点的细长条（侧视下就是一条激光） */
  readonly proxyRay: THREE.Mesh;
  readonly proxyRayCore: THREE.Mesh;
  /** 2D 会合点的红点（圆盘，落在射线末端） */
  readonly proxyDot: THREE.Mesh;
  /** 2D 落点 / 冲击波（陨石）：切片内侧面的红色方块 */
  readonly proxyLanding: THREE.Mesh;
}

/**
 * 飞行物外观：对象池里每个槽位一套网格，按生成器的槽位一一对应，不在运行期分配。
 *
 * - 导弹：弹体 + 弹头 + 尾翼，尾翼高度 = 判定盒高度（低空 0.6m / 高空 1.3m）；
 * - 陨石：多面体岩块，落地后显示与判定盒同尺寸的半透明冲击波；
 * - 预警：3D 下导弹是**与弹体同高**的红色激光射线（带面 + 红色中心线 + 金色亮芯），
 *   沿所在车道从弹体延伸到角色会合点（红点落在角色身上），陨石是落点圈；
 *   2D 下导弹是切片内侧面（x = PROXY_X）上**与弹体同高**的红色条带 + 亮芯，
 *   水平射向角色（站立胸口高度）。
 *
 * 2D 下飞行物收拢到中道显示：碰撞盒投影到中道，画在原车道会「看不见却会受击」。
 */
export class ProjectileView {
  private readonly root = new THREE.Group();
  private readonly slots: Slot[] = [];
  private readonly outline: THREE.LineBasicMaterial;

  constructor(scene: THREE.Scene, clipPlanes: THREE.Plane[]) {
    // 飞行物不随主题换色：预警与弹体用霓虹主题的致命色（红色系），在三个主题里都最醒目
    const palette = obstaclePaletteFor('3d', 'neon');
    const { length, radius } = CONFIG.projectiles.missile;
    const { radius: meteorRadius, shockHeight } = CONFIG.projectiles.meteor;

    const clipped = <T extends THREE.Material>(material: T): T => {
      material.clippingPlanes = clipPlanes;
      return material;
    };
    const body = clipped(
      new THREE.MeshStandardMaterial({
        color: palette.slow,
        emissive: palette.slow,
        emissiveIntensity: 0.45,
        roughness: 0.4,
        metalness: 0.2,
      }),
    );
    const danger = clipped(
      new THREE.MeshStandardMaterial({
        color: palette.gapEdge,
        emissive: palette.gapEdge,
        emissiveIntensity: 0.5,
        roughness: 0.5,
        metalness: 0.1,
      }),
    );
    const rock = clipped(
      new THREE.MeshStandardMaterial({
        color: palette.frame,
        emissive: palette.gapEdge,
        emissiveIntensity: 0.25,
        roughness: 0.9,
        metalness: 0,
        flatShading: true,
      }),
    );
    const warn = clipped(
      new THREE.MeshBasicMaterial({
        color: palette.gapEdge,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    const shockMaterial = clipped(
      new THREE.MeshBasicMaterial({
        color: palette.gapEdge,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
      }),
    );
    this.outline = new THREE.LineBasicMaterial({ color: 0xffffff });

    const box = new THREE.BoxGeometry(1, 1, 1);
    const boxEdges = new THREE.EdgesGeometry(box);
    const plane = new THREE.PlaneGeometry(1, 1);
    const planeEdges = new THREE.EdgesGeometry(plane);
    const bodyGeometry = new THREE.CylinderGeometry(radius, radius, length - 0.4, 12).rotateX(
      Math.PI / 2,
    );
    const noseGeometry = new THREE.ConeGeometry(radius, 0.4, 12).rotateX(-Math.PI / 2);
    const meteorGeometry = new THREE.IcosahedronGeometry(0.5, 0);
    const ringGeometry = new THREE.RingGeometry(meteorRadius * 0.78, meteorRadius, 40).rotateX(
      -Math.PI / 2,
    );
    const discGeometry = new THREE.CircleGeometry(meteorRadius, 40).rotateX(-Math.PI / 2);

    const real = (mesh: THREE.Mesh): THREE.Mesh => {
      mesh.userData.part = 'real';
      return mesh;
    };
    const outlined = (mesh: THREE.Mesh, edges: THREE.BufferGeometry): void => {
      mesh.add(new THREE.LineSegments(edges, this.outline));
    };
    /** 切片内侧面 x = PROXY_X 上朝 −X 的扁平代理，一律带白色描边 */
    const proxy = (material: THREE.Material): THREE.Mesh => {
      const mesh = new THREE.Mesh(plane, material);
      mesh.rotation.y = -Math.PI / 2;
      mesh.userData.part = 'proxy';
      const edge = new THREE.LineSegments(planeEdges, this.outline);
      edge.position.z = 0.02;
      mesh.add(edge);
      return mesh;
    };

    for (let i = 0; i < CONFIG.projectiles.poolSize; i += 1) {
      const group = new THREE.Group();

      const missile = new THREE.Group();
      const bodyMesh = real(new THREE.Mesh(bodyGeometry, body));
      const nose = real(new THREE.Mesh(noseGeometry, danger));
      nose.position.z = -(length / 2 - 0.2);
      const fin = real(new THREE.Mesh(box, danger));
      fin.scale.set(0.06, 1, 0.5);
      fin.position.z = length / 2 - 0.25;
      const wing = real(new THREE.Mesh(box, danger));
      wing.scale.set(radius * 2, 0.06, 0.5);
      wing.position.z = length / 2 - 0.25;
      outlined(bodyMesh, new THREE.EdgesGeometry(bodyGeometry, 30));
      outlined(nose, new THREE.EdgesGeometry(noseGeometry, 30));
      outlined(fin, boxEdges);
      outlined(wing, boxEdges);
      missile.add(bodyMesh, nose, fin, wing);

      const meteor = real(new THREE.Mesh(meteorGeometry, rock));
      outlined(meteor, new THREE.EdgesGeometry(meteorGeometry, 1));

      group.add(missile, meteor);

      const shock = new THREE.Mesh(box, shockMaterial);
      shock.scale.set(meteorRadius * 2, shockHeight, meteorRadius * 2);
      shock.userData.part = 'real';

      const stripPositions = new THREE.BufferAttribute(
        new Float32Array((STRIP_SEGMENTS + 1) * 2 * 3),
        3,
      );
      const stripGeometry = new THREE.BufferGeometry();
      stripGeometry.setAttribute('position', stripPositions);
      const indices: number[] = [];
      for (let s = 0; s < STRIP_SEGMENTS; s += 1) {
        const a = s * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      stripGeometry.setIndex(indices);
      const strip = new THREE.Mesh(stripGeometry, warn);
      strip.frustumCulled = false;
      strip.userData.part = 'real';
      // 激光射线中心线：比带面更亮、更实，让轨迹看起来就是一条指向会合点的红线
      const rayPositions = new THREE.BufferAttribute(
        new Float32Array((STRIP_SEGMENTS + 1) * 3),
        3,
      );
      const rayGeometry = new THREE.BufferGeometry();
      rayGeometry.setAttribute('position', rayPositions);
      const ray = new THREE.Line(
        rayGeometry,
        clipped(
          new THREE.LineBasicMaterial({
            color: palette.gapEdge,
            transparent: true,
            opacity: 1,
            depthWrite: false,
          }),
        ),
      );
      ray.frustumCulled = false;
      ray.userData.part = 'ray';
      strip.add(ray);
      // 细线射线本体：线的像素宽度在 Windows 下恒为 1px，叠一条几何细带保证远处也看得见
      const rayBandGeometry = new THREE.BufferGeometry();
      const rayBandPositions = new THREE.BufferAttribute(
        new Float32Array((STRIP_SEGMENTS + 1) * 2 * 3),
        3,
      );
      rayBandGeometry.setAttribute('position', rayBandPositions);
      rayBandGeometry.setIndex(indices);
      const rayBand = new THREE.Mesh(
        rayBandGeometry,
        clipped(
          new THREE.MeshBasicMaterial({
            color: 0xfff1c0,
            transparent: true,
            opacity: 0.95,
            depthWrite: false,
            side: THREE.DoubleSide,
          }),
        ),
      );
      rayBand.frustumCulled = false;
      rayBand.userData.part = 'ray';
      strip.add(rayBand);

      const ring = new THREE.Group();
      const ringMesh = new THREE.Mesh(ringGeometry, warn);
      const disc = new THREE.Mesh(discGeometry, warn);
      disc.position.y = -0.005;
      ring.add(ringMesh, disc);
      ring.position.y = 0.04;
      ring.userData.part = 'real';

      const proxyBand = proxy(warn);
      // 代理里的亮芯：普通子 Mesh（不带旋转——父 proxyBand 已转到 ZY 平面；原先用 proxy()
      // 会再转一次 −π/2，两次叠加成朝 Z 的薄片，侧视几乎看不见）
      const proxyBandRay = new THREE.Mesh(
        plane,
        clipped(
          new THREE.MeshBasicMaterial({
            color: 0xfff1c0,
            transparent: true,
            opacity: 0.9,
            depthWrite: false,
            side: THREE.DoubleSide,
          }),
        ),
      );
      proxyBandRay.userData.part = 'proxyRay';
      proxyBandRay.position.set(0, 0, 0.02);
      proxyBand.add(proxyBandRay);
      const proxyLanding = proxy(warn);

      // 2D 独立红线：与本体同高、从弹体射到会合点（切片内侧面的细长条 + 亮芯）
      const proxyRay = proxy(
        clipped(
          new THREE.MeshBasicMaterial({
            color: palette.gapEdge,
            transparent: true,
            opacity: 0.95,
            depthWrite: false,
            side: THREE.DoubleSide,
          }),
        ),
      );
      proxyRay.userData.part = 'proxyRay';
      // 亮芯：普通子 Mesh（不要用 proxy()——父 proxyRay 已旋转 −π/2，再用会双重旋转）
      const proxyRayCore = new THREE.Mesh(
        plane,
        clipped(
          new THREE.MeshBasicMaterial({
            color: 0xfff1c0,
            transparent: true,
            opacity: 1,
            depthWrite: false,
            side: THREE.DoubleSide,
          }),
        ),
      );
      proxyRayCore.userData.part = 'proxyRayCore';
      proxyRayCore.position.set(0, 0, 0.02);
      proxyRay.add(proxyRayCore);

      // 2D 会合点的「红点」：一个红色圆盘（同高、切片内侧面更靠相机 0.04m），落在射线末端
      const proxyDot = proxy(
        clipped(
          new THREE.MeshBasicMaterial({
            color: palette.gapEdge,
            transparent: true,
            opacity: 1,
            depthWrite: false,
            side: THREE.DoubleSide,
          }),
        ),
      );
      proxyDot.userData.part = 'proxyDot';

      // 3D 会合点的「红点」：小圆盘朝向相机（挂在 strip 下，用世界坐标直接摆）
      const dot = new THREE.Mesh(
        new THREE.CircleGeometry(0.18, 16),
        clipped(
          new THREE.MeshBasicMaterial({
            color: 0xff2a2a,
            transparent: true,
            opacity: 1,
            depthWrite: false,
            side: THREE.DoubleSide,
          }),
        ),
      );
      dot.userData.part = 'dot';

      this.root.add(group, shock, strip, ring, proxyBand, proxyRay, proxyDot, proxyLanding);
      this.slots.push({
        group,
        missile,
        fin,
        meteor,
        shock,
        strip,
        ray,
        rayBand,
        dot,
        stripPositions,
        rayPositions,
        rayBandPositions,
        ring,
        proxyBand,
        proxyBandRay,
        proxyRay,
        proxyRayCore,
        proxyDot,
        proxyLanding,
      });
    }

    this.hideAll();
    scene.add(this.root);
  }

  /** 每帧同步：projectiles 是生成器的槽位数组（与本视图的槽位一一对应） */
  update(projectiles: readonly Projectile[], context: ProjectileViewContext): void {
    const { view2d, centerline, slopeAt, time } = context;
    const playerZ = context.playerZ ?? 0;
    const { radius } = CONFIG.projectiles.missile;
    const { radius: meteorRadius, shockHeight } = CONFIG.projectiles.meteor;
    const stripHalf = radius + CONFIG.player.radius;
    // 共享预警材质每帧只由「进度最大的那枚」驱动：多枚同时在场时，最接近命中一定最亮
    let driverProgress = -1;
    let driverPulse = 0;

    for (let i = 0; i < this.slots.length; i += 1) {
      const slot = this.slots[i];
      const projectile = projectiles[i];
      if (slot === undefined) continue;
      if (projectile === undefined || !projectile.active) {
        this.hide(slot);
        continue;
      }

      const isMeteor = projectile.kind === 'meteor';
      const impacting = projectile.phase === 'impact';
      const laneX = view2d ? 0 : projectile.x;
      const z = projectile.z;
      const progress = warningProgress(projectile.warning);
      // 预警闪烁频率（Hz）：预警进度 0→1 时从 6Hz 提到 18Hz（越临近命中闪得越快）
      const flashHz = WARN_FLASH_MIN_HZ + (WARN_FLASH_MAX_HZ - WARN_FLASH_MIN_HZ) * progress;
      const pulse =
        WARN_BASE_OPACITY + WARN_FLASH_AMPLITUDE * (0.5 + 0.5 * Math.sin(time * Math.PI * 2 * flashHz));
      if (progress > driverProgress) {
        driverProgress = progress;
        driverPulse = pulse;
      }

      // 弹体 / 陨石
      slot.group.visible = !impacting;
      slot.group.position.set(centerline(z) + laneX, projectile.y, z);
      slot.group.rotation.y = Math.atan(slopeAt(z));
      slot.missile.visible = !isMeteor;
      slot.meteor.visible = isMeteor;
      if (!isMeteor) {
        const band = missileBand(
          projectile.kind === 'missile_low' ? 'missile_low' : 'missile_high',
        );
        slot.fin.scale.y = band.height;
      } else {
        slot.meteor.rotation.set(time * 2.6, time * 1.7, 0);
      }

      // 冲击波体积：落地后显示到结束
      const meetX = centerline(projectile.meetZ) + laneX;
      slot.shock.visible = isMeteor && impacting;
      slot.shock.position.set(meetX, CONFIG.world.groundY + shockHeight / 2, projectile.meetZ);

      // 导弹预警射线：与弹体中心同高（y = projectile.y），沿导弹所在车道固定射到会合点（不追踪角色左右）
      const stripEnd = projectile.meetZ + STRIP_OVERRUN;
      const stripVisible = !isMeteor && !view2d && z > stripEnd;
      slot.strip.visible = stripVisible;
      slot.dot.visible = stripVisible;
      if (stripVisible) {
        this.updateStrip(slot, z, stripEnd, laneX, stripHalf, projectile.y, centerline, slopeAt);
        // 红点落在会合点（导弹车道上：玩家正好在该车道时它就在角色身上）
        slot.dot.position.set(centerline(projectile.meetZ) + laneX, projectile.y, projectile.meetZ);
      }

      // 2D 侧视：红色条带 + 同高独立红线，一直射到角色身上（playerZ），不是止于会合点
      // —— 会合点在玩家前方约 15m，正在 2D 画面右边界之外，玩家根本看不到射线
      const rayEnd = view2d ? playerZ : stripEnd;
      slot.proxyBand.visible = !isMeteor && view2d && z > playerZ;
      if (slot.proxyBand.visible) {
        slot.proxyBand.scale.set(rayEnd - z, PROXY_BAND_HEIGHT, 1);
        slot.proxyBand.position.set(PROXY_X, projectile.y, (z + rayEnd) / 2);
        // 代理里的亮芯：保留但缩细（主视觉交给独立红线）
        slot.proxyBandRay.scale.set(1, PROXY_RAY_HEIGHT_RATIO, 1);
        // 独立红线：从弹体中心水平射到角色（切片内侧面再外 0.03m，压住代理和白描边）
        slot.proxyRay.visible = true;
        slot.proxyRay.scale.set(rayEnd - z, PROXY_RAY_WIDTH, 1);
        slot.proxyRay.position.set(PROXY_X - 0.03, projectile.y, (z + rayEnd) / 2);
        slot.proxyRayCore.scale.set(1, 0.3, 1);
        // 2D 红点：落在角色身上（射线末端）
        slot.proxyDot.visible = true;
        slot.proxyDot.scale.set(0.45, 0.45, 1);
        slot.proxyDot.position.set(PROXY_X - 0.04, projectile.y, rayEnd);
      } else {
        slot.proxyRay.visible = false;
        slot.proxyDot.visible = false;
      }

      // 陨石预警：落点圈（3D）/ 落点方块（2D）
      slot.ring.visible = isMeteor && !view2d;
      if (slot.ring.visible) {
        slot.ring.position.set(meetX, 0.04, projectile.meetZ);
        // 越接近落地越收缩：外圈固定，内圈按进度放大到与外圈重合
        const inner = Math.max(0.05, progress);
        slot.ring.children[1]?.scale.setScalar(inner);
      }
      slot.proxyLanding.visible = isMeteor && view2d;
      if (slot.proxyLanding.visible) {
        slot.proxyLanding.scale.set(meteorRadius * 2, shockHeight, 1);
        slot.proxyLanding.position.set(
          PROXY_X,
          CONFIG.world.groundY + shockHeight / 2,
          projectile.meetZ,
        );
      }

      // 预警：共享材质（所有槽位共用一套红色带面 / 射线材质）。只由进度最大的那枚驱动，
      // 多枚同时在场时，最接近命中的那枚一定最亮、不被别的槽位压暗（下面循环结束后统一写材质）
    }
    if (driverProgress >= 0) {
      this.setWarnOpacity(driverPulse + driverProgress * WARN_PROGRESS_OPACITY);
      this.setRayOpacity(RAY_BASE_OPACITY + driverProgress * RAY_PROGRESS_OPACITY);
    }
  }

  private setRayOpacity(opacity: number): void {
    const rayMaterial = this.slots[0]?.ray.material;
    if (rayMaterial instanceof THREE.LineBasicMaterial && rayMaterial.opacity !== opacity) {
      rayMaterial.opacity = opacity;
    }
    const bandMaterial = this.slots[0]?.rayBand.material;
    if (bandMaterial instanceof THREE.MeshBasicMaterial && bandMaterial.opacity !== opacity) {
      bandMaterial.opacity = opacity;
    }
    const proxyRayMaterial = this.slots[0]?.proxyRay.material;
    if (proxyRayMaterial instanceof THREE.MeshBasicMaterial && proxyRayMaterial.opacity !== opacity) {
      proxyRayMaterial.opacity = opacity;
    }
    const proxyCoreMaterial = this.slots[0]?.proxyRayCore.material;
    if (
      proxyCoreMaterial instanceof THREE.MeshBasicMaterial &&
      proxyCoreMaterial.opacity !== opacity
    ) {
      proxyCoreMaterial.opacity = opacity;
    }
  }

  private setWarnOpacity(opacity: number): void {
    const material = this.slots[0]?.strip.material;
    if (material instanceof THREE.MeshBasicMaterial && material.opacity !== opacity) {
      material.opacity = opacity;
    }
  }

  /** 3D 轨迹带：高度恒为弹体中心（与本体同高），沿导弹所在车道从弹体射到会合点 */
  private updateStrip(
    slot: Slot,
    fromZ: number,
    toZ: number,
    laneX: number,
    half: number,
    centerY: number,
    centerline: (z: number) => number,
    slopeAt: (z: number) => number,
  ): void {
    const positions = slot.stripPositions.array as Float32Array;
    const rayPositions = slot.rayPositions.array as Float32Array;
    const rayBandPositions = slot.rayBandPositions.array as Float32Array;
    const bandY = centerY;
    const rayY = centerY + RAY_LIFT;
    const spanned = toZ - fromZ;
    for (let row = 0; row <= STRIP_SEGMENTS; row += 1) {
      const t = row / STRIP_SEGMENTS;
      const z = fromZ + spanned * t;
      const slope = slopeAt(z);
      const inv = 1 / Math.sqrt(1 + slope * slope);
      const center = centerline(z);
      const base = row * 6;
      // 横向恒为导弹所在车道（不追踪角色左右晃动），高度恒为弹体中心
      for (let side = 0; side < 2; side += 1) {
        const offset = laneX + (side === 0 ? -half : half);
        positions[base + side * 3] = center + offset * inv;
        positions[base + side * 3 + 1] = bandY;
        positions[base + side * 3 + 2] = z - offset * slope * inv;
      }
      rayPositions[row * 3] = center + laneX * inv;
      rayPositions[row * 3 + 1] = rayY;
      rayPositions[row * 3 + 2] = z - laneX * slope * inv;
      for (let side = 0; side < 2; side += 1) {
        const offset = laneX + (side === 0 ? -STRIP_LINE_WIDTH : STRIP_LINE_WIDTH);
        rayBandPositions[base + side * 3] = center + offset * inv;
        rayBandPositions[base + side * 3 + 1] = rayY;
        rayBandPositions[base + side * 3 + 2] = z - offset * slope * inv;
      }
    }
    slot.stripPositions.needsUpdate = true;
    slot.rayPositions.needsUpdate = true;
    slot.rayBandPositions.needsUpdate = true;
  }

  private hide(slot: Slot): void {
    slot.group.visible = false;
    slot.shock.visible = false;
    slot.strip.visible = false;
    slot.dot.visible = false;
    slot.ring.visible = false;
    slot.proxyBand.visible = false;
    slot.proxyRay.visible = false;
    slot.proxyDot.visible = false;
    slot.proxyLanding.visible = false;
  }

  private hideAll(): void {
    for (const slot of this.slots) this.hide(slot);
  }
}

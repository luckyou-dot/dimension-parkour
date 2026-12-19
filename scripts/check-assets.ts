/**
 * 资产校验（P7）：校验 public/assets/models/*.glb 是否符合入包规范。
 * 纯 Node（零依赖）：直接解析 GLB 二进制 → accessor 里的 POSITION 顶点 → 算包围盒。
 *
 * 规范（docs/ASSET_PIPELINE.md）：
 *   1) 1 unit = 1 m：站立高度应在 1.4–2.3m 之间（角色约定 1.8m）；
 *   2) 原点在脚底：最低点 y ≈ 0（±0.05m），且 x 方向左右对称（|min.x + max.x| 很小）；
 *   3) 面朝 +Z（glTF）：游戏里角色朝跑动方向 +Z 前进，追尾相机在身后（z − 10）朝 +Z 看，
 *      所以「脸部 / 胸甲」朝 glTF 的 +Z（相机看到角色背面）。校验方式见 analyzeFacing：
 *      前侧材质（*_front_* / eye / face / visor / chest / core / nose / shard）的平均 z > 0，
 *      后侧材质（*_back_* / tail / trail / ring）的平均 z < 0。
 *   4) 无 root motion：不包含 animations / skins 字段（动画在游戏里程序化生成）。
 *   5) 贴图（2026-12-19 v6 起，v7 起 7 个材质）：所有 primitive 带 TEXCOORD_0；全部材质都带内嵌贴图
 *      （baseColorTexture / emissiveTexture / metallicRoughnessTexture / normalTexture），
 *      且图片全部打包在 GLB 的 BIN 里（image.bufferView，无外部 uri —— 运行时零外链）。
 *
 * 用法：node scripts/check-assets.ts
 * 退出码：全部通过为 0，有问题为 1。
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const GLB_MAGIC = 0x46546c67; // "glTF"
const GLB_VERSION = 2;
const CHUNK_JSON = 0x4e4f534a; // "JSON"
const CHUNK_BIN = 0x004e4942; // "BIN\0"

const MODELS_DIR = join(process.cwd(), 'public', 'assets', 'models');
const EXPECTED = ['prism'];

const HEIGHT_MIN = 1.4;
const HEIGHT_MAX = 2.3;
const GROUND_EPS = 0.05;

interface GltfJson {
  asset?: { version?: string };
  scenes?: Array<{ nodes?: number[] }>;
  nodes?: Array<{ mesh?: number; translation?: number[]; rotation?: number[]; scale?: number[] }>;
  meshes?: Array<{
    primitives: Array<{ attributes: Record<string, number>; material?: number; mode?: number }>;
  }>;
  materials?: Array<{
    name?: string;
    pbrMetallicRoughness?: {
      baseColorTexture?: { index: number };
      metallicRoughnessTexture?: { index: number };
    };
    emissiveTexture?: { index: number };
    normalTexture?: { index: number };
  }>;
  textures?: Array<{ source?: number }>;
  images?: Array<{ bufferView?: number; mimeType?: string; uri?: string }>;
  accessors?: Array<{
    componentType: number;
    count: number;
    type: string;
    min?: number[];
    max?: number[];
    bufferView?: number;
    byteOffset?: number;
  }>;
  bufferViews?: Array<{
    buffer: number;
    byteOffset?: number;
    byteLength: number;
    byteStride?: number;
  }>;
  animations?: unknown[];
  skins?: unknown[];
}

interface Glb {
  json: GltfJson;
  bin: Uint8Array;
}

function parseGlb(buf: Uint8Array): Glb {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const magic = view.getUint32(0, true);
  const version = view.getUint32(4, true);
  const length = view.getUint32(8, true);
  if (magic !== GLB_MAGIC) throw new Error('不是 GLB 文件（magic 不匹配）');
  if (version !== GLB_VERSION) throw new Error(`GLB 版本 ${version} 不受支持`);
  if (length > buf.byteLength) throw new Error('GLB 长度字段越界');

  let offset = 12;
  let json: GltfJson | null = null;
  let bin: Uint8Array = new Uint8Array(0);
  while (offset + 8 <= length) {
    const chunkLength = view.getUint32(offset, true);
    const chunkType = view.getUint32(offset + 4, true);
    const data = buf.subarray(offset + 8, offset + 8 + chunkLength);
    if (chunkType === CHUNK_JSON) {
      json = JSON.parse(new TextDecoder().decode(data)) as GltfJson;
    } else if (chunkType === CHUNK_BIN) {
      bin = data;
    }
    offset += 8 + chunkLength + ((4 - (chunkLength % 4)) % 4) * 0;
    offset = offset + ((4 - (offset % 4)) % 4);
  }
  if (json === null) throw new Error('缺少 JSON chunk');
  return { json, bin };
}

const COMPONENT_TYPES: Record<number, { size: number; get: (v: DataView, o: number) => number }> = {
  5120: { size: 1, get: (v, o) => v.getInt8(o) },
  5121: { size: 1, get: (v, o) => v.getUint8(o) },
  5122: { size: 2, get: (v, o) => v.getInt16(o, true) },
  5123: { size: 2, get: (v, o) => v.getUint16(o, true) },
  5125: { size: 4, get: (v, o) => v.getUint32(o, true) },
  5126: { size: 4, get: (v, o) => v.getFloat32(o, true) },
};

/** 读出所有 POSITION 顶点（只处理 mesh 直接挂在节点、节点无旋转这一常见导出；位置带节点平移） */
function readPositions(glb: Glb): Array<[number, number, number]> {
  const { json, bin } = glb;
  const out: Array<[number, number, number]> = [];
  const nodeMesh = new Map<number, { mesh: number; translation: [number, number, number] }>();
  (json.nodes ?? []).forEach((node, index) => {
    if (node.mesh !== undefined) {
      const t = node.translation ?? [0, 0, 0];
      nodeMesh.set(index, { mesh: node.mesh, translation: [t[0] ?? 0, t[1] ?? 0, t[2] ?? 0] });
    }
  });
  const seen = new Set<number>();
  const visit = (meshIndex: number, translation: [number, number, number]): void => {
    const mesh = json.meshes?.[meshIndex];
    if (mesh === undefined) return;
    for (const primitive of mesh.primitives) {
      const accessorIndex = primitive.attributes.POSITION;
      if (accessorIndex === undefined) continue;
      const accessor = json.accessors?.[accessorIndex];
      if (accessor === undefined) continue;
      const bufferView = json.bufferViews?.[accessor.bufferView ?? -1];
      if (bufferView === undefined) continue;
      const comp = COMPONENT_TYPES[accessor.componentType];
      if (comp === undefined || accessor.type !== 'VEC3') continue;
      const base = (bufferView.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
      const stride = bufferView.byteStride ?? comp.size * 3;
      const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
      for (let i = 0; i < accessor.count; i += 1) {
        const o = base + i * stride;
        out.push([
          comp.get(view, o) + translation[0],
          comp.get(view, o + comp.size) + translation[1],
          comp.get(view, o + comp.size * 2) + translation[2],
        ]);
      }
    }
    seen.add(meshIndex);
  };
  for (const node of json.scenes?.[0]?.nodes ?? []) {
    const entry = nodeMesh.get(node);
    if (entry !== undefined) visit(entry.mesh, entry.translation);
    else {
      const nodeData = json.nodes?.[node];
      if (nodeData?.mesh !== undefined) visit(nodeData.mesh, [0, 0, 0]);
    }
  }
  // 场景没写 nodes 时兜底：把所有 mesh 都读出来
  if (out.length === 0) {
    (json.meshes ?? []).forEach((_, index) => visit(index, [0, 0, 0]));
  }
  return out;
}

interface AssetReport {
  file: string;
  ok: boolean;
  height: number;
  minY: number;
  symmetricX: number;
  /** 前侧几何（面部 / 胸甲）的平均 z：应按约定 > 0（面朝 +Z） */
  frontBiasZ: number;
  /** 后侧几何（尾焰 / 锚环）的平均 z：应 < 0 */
  backBiasZ: number;
  triangles: number;
  checks: Record<string, boolean>;
  errors: string[];
  zByMaterial: Record<string, number>;
}

/** 贴图校验：所有 primitive 带 UV；材质四类贴图齐全；图片全部内嵌（无外部 uri） */
function analyzeTextures(glb: Glb): { allPrimitivesHaveUv: boolean; allMaterialsTextured: boolean; imagesEmbedded: boolean; imageCount: number } {
  const { json } = glb;
  let primitives = 0;
  let withUv = 0;
  for (const mesh of json.meshes ?? []) {
    for (const primitive of mesh.primitives) {
      primitives += 1;
      if (primitive.attributes.TEXCOORD_0 !== undefined) withUv += 1;
    }
  }
  const materials = json.materials ?? [];
  const textures = json.textures ?? [];
  const images = json.images ?? [];
  const allMaterialsTextured =
    materials.length > 0 &&
    materials.every((m) => {
      const pbr = m.pbrMetallicRoughness;
      const slots = [pbr?.baseColorTexture, pbr?.metallicRoughnessTexture, m.emissiveTexture, m.normalTexture];
      return slots.every((slot) => {
        if (slot === undefined) return false;
        const tex = textures[slot.index];
        return tex !== undefined && tex.source !== undefined && images[tex.source] !== undefined;
      });
    });
  const imagesEmbedded = images.length > 0 && images.every((img) => img.bufferView !== undefined && img.uri === undefined);
  return {
    allPrimitivesHaveUv: primitives > 0 && withUv === primitives,
    allMaterialsTextured,
    imagesEmbedded,
    imageCount: images.length,
  };
}

function checkGlb(file: string): AssetReport {
  const path = join(MODELS_DIR, file);
  const errors: string[] = [];
  const buf = readFileSync(path);
  const glb = parseGlb(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength));
  const positions = readPositions(glb);
  if (positions.length === 0) errors.push('没有顶点数据');

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, y, z] of positions) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  }
  if (minY === Infinity) {
    minY = 0;
    maxY = 0;
    minX = 0;
    maxX = 0;
    minZ = 0;
    maxZ = 0;
  }
  // ---- 朝向：按材质区分前后 ----
  // 约定：游戏里角色朝跑动方向 +Z 前进，追尾相机在身后（z − 10）朝 +Z 看、看到的是角色「背面」；
  // 所以模型的脸部 / 胸甲 / 眼睛应朝 glTF 的 +Z（Blender -Y）→ 相机看到背面。
  // 由于导出时对整体做了水平居中，不能再用包围盒判朝向：改为按材质查前 / 后侧几何的相对位置。
  const { zByMaterial, frontZ, backZ } = analyzeFacing(glb);

  const height = maxY - minY;
  const symmetricX = Math.abs(minX + maxX);
  const zSpan = maxZ - minZ;

  let triangles = 0;
  for (const mesh of glb.json.meshes ?? []) {
    for (const primitive of mesh.primitives) {
      const accessorIndex = primitive.attributes.POSITION;
      if (accessorIndex === undefined) continue;
      const accessor = glb.json.accessors?.[accessorIndex];
      if (accessor !== undefined) triangles += Math.floor(accessor.count / 3);
    }
  }

  const tex = analyzeTextures(glb);
  const checks: Record<string, boolean> = {
    unitMeter: height >= HEIGHT_MIN && height <= HEIGHT_MAX,
    originAtFeet: Math.abs(minY) <= GROUND_EPS && Math.abs(minZ + maxZ) <= 0.05,
    // 面朝 +Z：前侧几何（眼睛 / 折片 / 胸甲 / 面罩 / 熔核 / 鼻尖）的平均 z > 0
    facingPlusZ: frontZ !== null && frontZ > 0.05 && zSpan > 0.1 && symmetricX <= 0.08,
    // 后侧几何（尾焰 / 锚环）在 −Z 一侧；若模型没有后侧几何则不适用
    backGeometryOnMinusZ: backZ === null || backZ < -0.05,
    noRootMotion: (glb.json.animations ?? []).length === 0 && (glb.json.skins ?? []).length === 0,
    hasMesh: positions.length > 0 && triangles > 0,
    // v6/v7 贴图：全部 primitive 带 UV、全部材质四类贴图齐全（v7 共 7 材质 × 4 = 28 张）、图片内嵌无外链
    uvOnAllPrimitives: tex.allPrimitivesHaveUv,
    texturedMaterials: tex.allMaterialsTextured && tex.imageCount >= 28,
    texturesEmbedded: tex.imagesEmbedded,
  };
  if (process.env.CHECK_ASSETS_VERBOSE === '1') {
    console.log(`    textures: images=${tex.imageCount} embedded=${tex.imagesEmbedded} primitivesUV=${tex.allPrimitivesHaveUv}`);
  }
  const ok = Object.values(checks).every(Boolean);
  for (const [name, pass] of Object.entries(checks)) {
    if (!pass) errors.push(`校验失败：${name}`);
  }
  return { file, ok, height, minY, symmetricX, frontBiasZ: frontZ ?? 0, backBiasZ: backZ ?? 0, triangles, checks, errors, zByMaterial };
}

/**
 * 按材质识别前侧 / 后侧几何的平均 z（glTF 坐标，角色面朝 +Z）：
 * - 前侧材质：名称含 `_front_`（或 eye / face / visor / chest / core / nose / shard）
 * - 后侧材质：名称含 `_back_`（或 tail / trail / ring）
 * 用该材质所有顶点的 z 平均值（比 min/max 中点更能反映实际朝向）。
 */
function analyzeFacing(glb: Glb): {
  zByMaterial: Record<string, number>;
  frontZ: number | null;
  backZ: number | null;
} {
  const zByMaterial: Record<string, number> = {};
  const sumZ = new Map<string, { total: number; count: number }>();
  const { json, bin } = glb;
  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  const comp = { 5126: 4, 5123: 2, 5125: 4, 5121: 1, 5122: 2, 5120: 1 } as Record<number, number>;
  const read = (type: number, offset: number): number => {
    switch (type) {
      case 5126:
        return view.getFloat32(offset, true);
      case 5123:
        return view.getUint16(offset, true);
      case 5125:
        return view.getUint32(offset, true);
      case 5121:
        return view.getUint8(offset);
      case 5122:
        return view.getInt16(offset, true);
      default:
        return view.getInt8(offset);
    }
  };
  for (const mesh of json.meshes ?? []) {
    for (const primitive of mesh.primitives) {
      const accessorIndex = primitive.attributes.POSITION;
      const materialIndex = primitive.material;
      if (accessorIndex === undefined || materialIndex === undefined) continue;
      const accessor = json.accessors?.[accessorIndex];
      const bufferView = json.bufferViews?.[accessor?.bufferView ?? -1];
      if (accessor === undefined || bufferView === undefined) continue;
      const material = json.materials?.[materialIndex];
      const name = material?.name ?? '';
      const size = comp[accessor.componentType];
      if (size === undefined) continue;
      const stride = bufferView.byteStride ?? size * 3;
      const base = (bufferView.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
      let entry = sumZ.get(name);
      if (entry === undefined) {
        entry = { total: 0, count: 0 };
        sumZ.set(name, entry);
      }
      for (let i = 0; i < accessor.count; i += 1) {
        entry.total += read(accessor.componentType, base + i * stride + size * 2);
        entry.count += 1;
      }
    }
  }
  for (const [name, entry] of sumZ) {
    if (entry.count > 0) zByMaterial[name] = entry.total / entry.count;
  }
  const front: number[] = [];
  const back: number[] = [];
  for (const [name, z] of Object.entries(zByMaterial)) {
    // 命名约定（docs/ASSET_PIPELINE.md）：*_front_* = 面部 / 胸甲 / 眼睛 / 面罩 / 熔核 / 鼻尖（+Z 侧）；
    // *_back_* = 尾焰 / 锚环 / 背饰（−Z 侧）。也兼容旧的零件名（eye / face / visor / chest / core / nose）。
    if (/_front_|(eye|face|visor|chest|core|nose|shard)/i.test(name)) front.push(z);
    if (/_back_|(tail|trail|ring)/i.test(name)) back.push(z);
  }
  const mean = (list: number[]): number | null =>
    list.length === 0 ? null : list.reduce((a, b) => a + b, 0) / list.length;
  return { zByMaterial, frontZ: mean(front), backZ: mean(back) };
}

function main(): void {
  const reports: AssetReport[] = [];
  let missing = 0;
  for (const id of EXPECTED) {
    const file = `${id}.glb`;
    if (!existsSync(join(MODELS_DIR, file))) {
      missing += 1;
      console.log(`✗ ${file}：文件不存在（先运行 art-source/blender/build_characters.py 或补上资产）`);
      continue;
    }
    try {
      const report = checkGlb(file);
      reports.push(report);
      const mark = report.ok ? '✓' : '✗';
      console.log(
        `${mark} ${file}：高 ${report.height.toFixed(2)}m | 脚底 y ${report.minY.toFixed(3)}m | x 对称误差 ${report.symmetricX.toFixed(3)} | 前侧 z ${report.frontBiasZ.toFixed(3)} | 后侧 z ${report.backBiasZ.toFixed(3)} | 三角面 ${report.triangles} | UV + 28 贴图内嵌`,
      );
      if (!report.ok || process.env.CHECK_ASSETS_VERBOSE === '1') {
        console.log(`    zByMaterial: ${JSON.stringify(report.zByMaterial)}`);
      }
      for (const error of report.errors) console.log(`    ${error}`);
    } catch (error) {
      missing += 1;
      console.log(`✗ ${file}：解析失败 —— ${(error as Error).message}`);
    }
  }

  const failed = reports.filter((r) => !r.ok).length + missing;
  if (failed > 0) {
    console.log(`\n资产校验未通过：${failed} 项有问题`);
    process.exit(1);
  }
  console.log(`\n资产校验通过：${reports.length} 个 GLB 全部符合规范`);
}

main();

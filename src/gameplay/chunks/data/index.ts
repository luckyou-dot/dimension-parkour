import type { ChunkManifest, RawChunk } from '../ChunkTypes';
import arcLeft from './3d/arc-left.json';
import arcRight from './3d/arc-right.json';
import driftLeft from './3d/drift-left.json';
import driftRight from './3d/drift-right.json';
import sBendLeft from './3d/s-bend-left.json';
import sBendRight from './3d/s-bend-right.json';
import straightGap from './3d/straight-gap.json';
import straightSlide from './3d/straight-slide.json';
import straightWeave from './3d/straight-weave.json';
import hop from './2d/hop.json';
import longJump from './2d/long-jump.json';
import mix from './2d/mix.json';
import pillar from './2d/pillar.json';
import slide from './2d/slide.json';

const raw = (source: string, data: unknown): RawChunk => ({ source, data });

/**
 * P5 第一段的占位 chunk 清单（JSON 打包进产物）：
 * - 3d：直线 / S 弯 / 弧（出口带斜率）/ 斜率进出，弯道按文档上限做温和缓弯；
 * - 2d：全部直线，障碍投影到中道。
 * 正式内容在 P6 扩充；这里只验证管线、衔接与换维安全窗。
 */
export const CHUNK_MANIFEST: ChunkManifest = {
  '3d': [
    raw('3d/straight-weave.json', straightWeave),
    raw('3d/straight-slide.json', straightSlide),
    raw('3d/straight-gap.json', straightGap),
    raw('3d/s-bend-right.json', sBendRight),
    raw('3d/s-bend-left.json', sBendLeft),
    raw('3d/arc-right.json', arcRight),
    raw('3d/arc-left.json', arcLeft),
    raw('3d/drift-right.json', driftRight),
    raw('3d/drift-left.json', driftLeft),
  ],
  '2d': [
    raw('2d/hop.json', hop),
    raw('2d/slide.json', slide),
    raw('2d/mix.json', mix),
    raw('2d/pillar.json', pillar),
    raw('2d/long-jump.json', longJump),
  ],
};

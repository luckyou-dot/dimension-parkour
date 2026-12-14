import type { ChunkManifest, RawChunk } from '../ChunkTypes';
import arcLeft from './3d/arc-left.json';
import arcRight from './3d/arc-right.json';
import driftLeft from './3d/drift-left.json';
import driftRight from './3d/drift-right.json';
import sBendLeft from './3d/s-bend-left.json';
import sBendRight from './3d/s-bend-right.json';
import straightCrumble from './3d/straight-crumble.json';
import straightGap from './3d/straight-gap.json';
import straightLaser from './3d/straight-laser.json';
import straightMoving from './3d/straight-moving.json';
import straightPad from './3d/straight-pad.json';
import straightPhase from './3d/straight-phase.json';
import straightSaw from './3d/straight-saw.json';
import straightSlide from './3d/straight-slide.json';
import straightWeave from './3d/straight-weave.json';
import crumble from './2d/crumble.json';
import hop from './2d/hop.json';
import mix from './2d/mix.json';
import moving from './2d/moving.json';
import pad from './2d/pad.json';
import phase from './2d/phase.json';
import saw from './2d/saw.json';
import slide from './2d/slide.json';

const raw = (source: string, data: unknown): RawChunk => ({ source, data });

/**
 * chunk 清单（JSON 打包进产物）：
 * - 3d（15 个）：直线 / S 弯 / 弧（出口带斜率）/ 斜率进出，弯道按文档上限做温和缓弯；
 *   障碍用车道错位排布，每条车道仍满足反应净距。
 * - 2d（8 个）：全部直线，所有车道的障碍投影到中道，按净距规则排布。
 * 两个池覆盖全部 12 类障碍（高柱只在 3D）。
 */
export const CHUNK_MANIFEST: ChunkManifest = {
  '3d': [
    raw('3d/straight-weave.json', straightWeave),
    raw('3d/straight-slide.json', straightSlide),
    raw('3d/straight-gap.json', straightGap),
    raw('3d/straight-laser.json', straightLaser),
    raw('3d/straight-saw.json', straightSaw),
    raw('3d/straight-crumble.json', straightCrumble),
    raw('3d/straight-phase.json', straightPhase),
    raw('3d/straight-moving.json', straightMoving),
    raw('3d/straight-pad.json', straightPad),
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
    raw('2d/saw.json', saw),
    raw('2d/crumble.json', crumble),
    raw('2d/phase.json', phase),
    raw('2d/pad.json', pad),
    raw('2d/moving.json', moving),
  ],
};

/**
 * P8 headless 整局模拟（命令行入口，与 tests/sim/run3000m.test.ts 共用 tests/sim/simulateRun.ts）：
 * 零渲染、固定 60Hz 逻辑步，真实玩法系统 + Autopilot 连续跑 ≥3000m。
 *
 * 用法：
 *   node scripts/sim-run.ts [--seed 20261228] [--distance 3000]
 *
 * 说明：scripts/ 禁止新增依赖；这里复用仓库已安装的 vite（devDependency）的 SSR 模块加载器
 * 来加载 TypeScript 玩法模块（Node 原生 type stripping 不支持参数属性与无扩展名相对导入）。
 * 退出码：到达目标距离且无失败 / 无规划失败 / 无受击为 0，否则 1。
 */
import { createServer } from 'vite';

interface SimulateRunOptions {
  readonly seed: number;
  readonly targetDistance?: number;
}

interface SimulateRunResult {
  readonly seed: number;
  readonly distance: number;
  readonly timeSeconds: number;
  readonly steps: number;
  readonly dead: boolean;
  readonly deathReason: string | null;
  readonly stumbles: number;
  readonly score: number;
  readonly coins: number;
  readonly stars: number;
  readonly gems: number;
  readonly planCount: number;
  readonly planFailures: number;
  readonly dimensionSwitches: number;
  readonly chunksSpawned: number;
  readonly maxActiveChunks: number;
  readonly maxPickups: number;
  readonly maxProjectiles: number;
  readonly reachedTarget: boolean;
}

function readArgs(argv: string[]): { seed: number; distance: number } {
  let seed = Number(process.env.SIM_SEED ?? '20261228');
  let distance = Number(process.env.SIM_DISTANCE ?? '3000');
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    const value = argv[i + 1];
    if (value === undefined) continue;
    if (key === '--seed') seed = Number(value);
    if (key === '--distance') distance = Number(value);
  }
  if (!Number.isFinite(seed) || seed <= 0) seed = 20261228;
  if (!Number.isFinite(distance) || distance <= 0) distance = 3000;
  return { seed, distance };
}

async function main(): Promise<void> {
  const { seed, distance } = readArgs(process.argv.slice(2));
  const server = await createServer({
    root: process.cwd(),
    appType: 'custom',
    server: { middlewareMode: true },
    logLevel: 'error',
  });
  try {
    const mod = (await server.ssrLoadModule('/tests/sim/simulateRun.ts')) as {
      simulateRun: (options: SimulateRunOptions) => SimulateRunResult;
    };
    const before = process.memoryUsage().heapUsed;
    const result = mod.simulateRun({ seed, targetDistance: distance });
    const after = process.memoryUsage().heapUsed;
    const ok =
      result.reachedTarget &&
      !result.dead &&
      result.stumbles === 0 &&
      result.planFailures === 0;
    console.log(
      JSON.stringify(
        {
          ...result,
          heapBeforeMB: Number((before / 1024 / 1024).toFixed(2)),
          heapAfterMB: Number((after / 1024 / 1024).toFixed(2)),
          heapDeltaMB: Number(((after - before) / 1024 / 1024).toFixed(2)),
          ok,
        },
        null,
        2,
      ),
    );
    if (!ok) process.exitCode = 1;
  } finally {
    await server.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});

/**
 * 浏览器冒烟测试：无头 Chrome/Edge + DevTools 协议（Node 内置 WebSocket，无额外依赖）。
 * 仅用于开发期验收，不参与构建。
 *
 * 用法：
 *   node scripts/smoke-browser.ts [--url http://127.0.0.1:5173/] [--out <目录>] [--wait 3000]
 *                                 [--scenario basic|p4|p5|p5-theme|p6|p6b|p6c]
 *
 * - basic（默认）：打开页面 → 收集控制台消息与异常 → 读取页面状态 → F1 调试面板 → 截图。
 * - p4：从 240m 起跑（dev-only ?startDistance，?god=1 不判定障碍），在正式 chunk 轨道上等下一次
 *   3D→2D→3D 自动切换，验证 1.5s 预警、两段式换维（转镜 + 登场）与过渡保护、3D→2D 登场起点 /
 *   稳定屏位、2D→3D 切点（屏位 --）/ 稳定屏位、2D 锁中道 / A/D 无效、之后切回 3D 后 A/D 恢复与速度连续。
 * - p5：默认 chunk 轨道（占位外观）：验证 chunk 标识随前进变化、碰撞体存在、弯道让 3D 相机 yaw 摆动、
 *   能触发 3D→2D 切换、无控制台异常；角色撞障碍失败后按 R 继续采样。验收命令：
 * - p5-theme（P5 第二段主题）：`?god=1&startDistance=700`（默认 700，可用 `--startDistance` 覆盖，如 1500）
 *   从主题边界前起跑，验证主题标签切换、0.5s 过渡的中间进度、过渡完成后稳定在新主题、
 *   三角面数高于下限（路侧 / 远景已绘制）、无控制台异常。验收命令：
 * - p6（P6 第一段 12 类障碍）：`?god=1`，每进入一个新 chunk 截图，核对各类障碍的外观。
 * - p6b（P6 第二段）：`?god=1`，计分 / 金币 / HUD 文本，飞行物在场时按 Esc 定格截图。
 * - p6c（P6 第三段难度导演）：`?god=1&startDistance=440`，验证难度阶段在 500m 处切换、密度上限随之变化、
 *   出现喘息段 chunk、无控制台异常。
 *
 *     pnpm dev
 *     node scripts/smoke-browser.ts --scenario p4 --wait 500 --out .screenshots/p4
 *     node scripts/smoke-browser.ts --scenario p5 --wait 500 --out .screenshots/p5
 *     node scripts/smoke-browser.ts --scenario p5-theme --wait 500 --out .screenshots/p5-theme
 *     node scripts/smoke-browser.ts --scenario p5-theme --startDistance 1500 --wait 500 --out .screenshots/p5-theme-ink
 *
 * 输出：JSON（state / debugText / consoleMessages / exceptions / screenshots / p4 / p5 / p5Theme / p6 / p6b / p6c）。
 * 说明：无头环境是软件渲染，FPS 不具参考性；本脚本只验证行为与状态。
 * 环境变量：CHROME_PATH 可指定浏览器路径；SMOKE_PORT 可指定调试端口（默认 9333）。
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

interface CdpTarget {
  type: string;
  webSocketDebuggerUrl: string;
}

interface CdpMessage {
  id?: number;
  method?: string;
  params?: {
    type?: string;
    args?: Array<{ value?: unknown; description?: string }>;
    entry?: { level?: string; text?: string };
    exceptionDetails?: { text?: string; exception?: { description?: string } };
  };
  result?: {
    /** Page.captureScreenshot 的 PNG base64 */
    data?: string;
    /** Runtime.evaluate 的返回值 */
    result?: { value?: unknown };
  };
}

interface PageState {
  title: string;
  hasCanvas: boolean;
  canvasSize: [number, number] | null;
  loadingHidden: boolean | null;
  unsupportedShown: boolean;
  unsupportedText: string | null;
  debugExists: boolean;
  debugHidden: boolean | null;
}

type Scenario = 'basic' | 'p4' | 'p5' | 'p5-theme' | 'p6' | 'p6b' | 'p6c' | 'p7';

interface P7Result {
  /** 冒烟过程中依次经过的界面状态 */
  states: string[];
  /** 依次读取到的 F1 调试面板文本 */
  debug: Record<string, string>;
  /** 存档 JSON（刷新前 / 刷新后） */
  saveBefore: string | null;
  saveAfter: string | null;
  /** 各界面截图 */
  checks: Record<string, boolean>;
  screenshots: string[];
}

interface P4Result {
  start: string | null;
  warning: string | null;
  transition: string | null;
  mode2d: string | null;
  afterLaneKeyA: string | null;
  afterLaneKeyD: string | null;
  mode3d: string | null;
  afterBackKeyA: string | null;
  /** 是否观察到两段式换维（转镜 / 登场） */
  transitionSeen: boolean;
  /** 过渡期间是否观察到「保护 是」 */
  protectionSeen: boolean;
  /** 3D→2D 登场阶段观察到的最小屏位（0..1） */
  entranceStartScreenX: number | null;
  /** 稳定 2D 的屏位（0..1） */
  stable2dScreenX: number | null;
  /** 2D→3D 是否观察到「换维 登场」切点 */
  cutSeen: boolean;
  /** 2D→3D 切点的屏位：角色在相机后方应为 null（「屏位 --」） */
  cutScreenX: number | null;
  /** 稳定 3D 的屏位（0..1） */
  stable3dScreenX: number | null;
  /** 屏位百分比摘要，便于人工核对 */
  screenPercents: Record<string, string>;
  checks: Record<string, boolean>;
  screenshots: string[];
}

interface P5Result {
  start: string | null;
  /** 采样到的 chunk 标识（去重，按首次出现顺序） */
  chunkIds: string[];
  /** 3D 下观察到的相机 yaw 范围（度）：弯道会让它偏离 0 */
  yawRange: { min: number; max: number } | null;
  /** 采样期间最大碰撞体数量 */
  maxColliders: number;
  /** 是否观察到稳定 2D */
  mode2d: string | null;
  /** 采样期间失败并重开的次数 */
  restarts: number;
  checks: Record<string, boolean>;
  screenshots: string[];
}

interface P5ThemeResult {
  start: string | null;
  /** 采样到的主题标签（去重，按首次出现顺序） */
  themes: string[];
  /** 过渡期间采样到的中间进度（0 < 过渡 < 1） */
  midBlends: number[];
  /** 过渡完成后的调试面板文本 */
  settled: string | null;
  /** 采样期间最大三角面数 */
  maxTriangles: number;
  checks: Record<string, boolean>;
  screenshots: string[];
}

interface P6Result {
  /** 采样到的 chunk 标识（去重，按首次出现顺序） */
  chunkIds: string[];
  /** 采样期间观察到的维度（去重） */
  modes: string[];
  /** 采样期间最大碰撞体数量 */
  maxColliders: number;
  checks: Record<string, boolean>;
  screenshots: string[];
}

interface P6bResult {
  /** 采样结束时的计分状态（F1 面板） */
  score: number;
  coins: number;
  stars: number;
  multiplier: number;
  /** 飞行物在场时定格截到的图数（3D / 2D） */
  projectileShots3d: number;
  projectileShots2d: number;
  /** HUD 上的文本 */
  hudScore: string | null;
  hudMultiplier: string | null;
  hudCoins: string | null;
  hudStars: string | null;
  /** 每次定格截图时的 F1 面板文本（核对飞行物类型 / 距离 / 会合点） */
  shotDebug: string[];
  checks: Record<string, boolean>;
  screenshots: string[];
}

interface P6cResult {
  /** 采样到的难度阶段与密度上限（去重，按首次出现顺序） */
  stages: string[];
  /** 采样到的 chunk 标识（去重） */
  chunkIds: string[];
  /** 进入喘息段时的 F1 面板文本 */
  breatherDebug: string | null;
  /** 采样结束时的 F1 面板文本 */
  finalDebug: string | null;
  checks: Record<string, boolean>;
  screenshots: string[];
}

/** 三角面数下限：路侧元素 + 远景剪影 + 路面细节叠加后应明显高于只有赛道与障碍的基线 */
const MIN_THEME_TRIANGLES = 2000;

const DEFAULT_URL = 'http://127.0.0.1:5173/';
const PORT = Number(process.env.SMOKE_PORT ?? '9333');

const INSPECT_EXPRESSION = `(() => {
  const canvas = document.querySelector('#app canvas');
  const loading = document.querySelector('.loading-screen');
  const unsupported = document.querySelector('.unsupported-screen');
  const debug = document.querySelector('.debug-panel');
  return {
    title: document.title,
    hasCanvas: !!canvas,
    canvasSize: canvas ? [canvas.width, canvas.height] : null,
    loadingHidden: loading ? loading.hidden : null,
    unsupportedShown: !!unsupported,
    unsupportedText: unsupported ? unsupported.textContent : null,
    debugExists: !!debug,
    debugHidden: debug ? debug.hidden : null,
  };
})()`;

function resolveBrowserPath(): string {
  const fromEnv = process.env.CHROME_PATH;
  if (fromEnv !== undefined && fromEnv.length > 0) return fromEnv;
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error('找不到 Chrome / Edge，请设置环境变量 CHROME_PATH');
}

function readArgs(argv: string[]): {
  url: string;
  outDir: string;
  waitMs: number;
  scenario: Scenario;
  startDistance: number;
} {
  let url = DEFAULT_URL;
  let outDir = tmpdir();
  let waitMs = 3000;
  let scenario: Scenario = 'basic';
  let startDistance = 700;
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    const value = argv[i + 1];
    if (value === undefined) continue;
    if (key === '--url') url = value;
    if (key === '--out') outDir = value;
    if (key === '--wait') waitMs = Number(value);
    if (key === '--startDistance') startDistance = Number(value);
    if (key === '--scenario') {
      scenario =
        value === 'p4' ||
        value === 'p5' ||
        value === 'p5-theme' ||
        value === 'p6' ||
        value === 'p6b' ||
        value === 'p6c' ||
        value === 'p7'
          ? value
          : 'basic';
    }
  }
  return { url, outDir, waitMs, scenario, startDistance };
}

function formatConsoleArg(arg: { value?: unknown; description?: string }): string {
  const value = arg.value ?? arg.description;
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value);
  }
  return JSON.stringify(value) ?? '';
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchJson<T>(path: string): Promise<T> {
  const res = await fetch(`http://127.0.0.1:${PORT}${path}`);
  return (await res.json()) as T;
}

/** 从 F1 调试面板文本中提取距离 */
function distanceOf(text: string): number {
  const match = /距离 (\d+(?:\.\d+)?)m/.exec(text);
  return match ? Number(match[1]) : Number.NaN;
}

/** 从 F1 调试面板中提取换维阶段（'无' | '转镜' | '登场'） */
function transitionPhaseOf(text: string): string {
  return /换维 (\S+)/.exec(text)?.[1] ?? '';
}

/** 从 F1 调试面板中提取角色屏幕横向比例（0..1）；角色在相机后方（「屏位 --」）返回 null */
function screenXOf(text: string): number | null {
  const match = /屏位 (--|\d+)%?/.exec(text);
  if (match === null) return Number.NaN;
  if (match[1] === '--') return null;
  return Number(match[1]) / 100;
}

/** 屏位比例转百分比文本，便于打印核对 */
function screenPercent(value: number | null): string {
  return value === null || !Number.isFinite(value) ? '--' : `${(value * 100).toFixed(0)}%`;
}

/** 从 F1 调试面板中提取当前车道序号 */
function laneOf(text: string): number {
  const match = /车道 (\d+)/.exec(text);
  return match ? Number(match[1]) : Number.NaN;
}

/** 从 F1 调试面板中提取玩家 x */
function xOf(text: string): number {
  const match = /x (-?\d+\.\d+)/.exec(text);
  return match ? Number(match[1]) : Number.NaN;
}

/** 从 F1 调试面板中提取前进速度 */
function forwardSpeedOf(text: string): number {
  const match = /距离 [\d.]+m \| 速度 ([\d.]+) m\/s/.exec(text);
  return match ? Number(match[1]) : Number.NaN;
}

/** 从 F1 调试面板中提取当前 chunk 标识 */
function chunkIdOf(text: string): string {
  return /chunk (\S+)/.exec(text)?.[1] ?? '';
}

/** 从 F1 调试面板中提取场上碰撞体数量 */
function collidersOf(text: string): number {
  const match = /碰撞体 (\d+)/.exec(text);
  return match ? Number(match[1]) : 0;
}

/** 从 F1 调试面板中提取相机 yaw（度） */
function yawOf(text: string): number {
  const match = /yaw (-?\d+(?:\.\d+)?)°/.exec(text);
  return match ? Number(match[1]) : Number.NaN;
}

/** 从 F1 调试面板中提取当前主题标签 */
function themeOf(text: string): string {
  return /主题 (\S+)/.exec(text)?.[1] ?? '';
}

/** 从 F1 调试面板中提取主题过渡进度（0..1） */
function themeBlendOf(text: string): number {
  const match = /过渡 (\d+(?:\.\d+)?)/.exec(text);
  return match ? Number(match[1]) : Number.NaN;
}

/** 从 F1 调试面板中提取三角面数 */
function trianglesOf(text: string): number {
  const match = /三角面 (\d+)/.exec(text);
  return match ? Number(match[1]) : 0;
}

/** 从 F1 调试面板中提取数值标签（如 `得分 123`、`飞行物 1`）；没有则 NaN */
function numberOf(text: string, label: string): number {
  const match = new RegExp(`${label} (-?\\d+(?:\\.\\d+)?)`).exec(text);
  return match ? Number(match[1]) : Number.NaN;
}

/** 从 F1 调试面板中提取难度行：`难度 阶段 1 | 上限 9 组/100m | 喘息 750m` */
function difficultyOf(text: string): string {
  return /难度 阶段 (\d+) \| 上限 (\d+) 组/.exec(text)?.[0] ?? '';
}

async function main(): Promise<void> {
  const args = readArgs(process.argv.slice(2));
  const { outDir, waitMs, scenario, startDistance } = args;
  let { url } = args;

  // P4 验证从 240m 起跑（dev-only），等下一次 60–90m 排期的真实切换
  if (scenario === 'p4' && !url.includes('startDistance')) {
    url = `${url}${url.includes('?') ? '&' : '?'}startDistance=240`;
  }
  // P6 第三段难度导演：从 500m 阶段边界前起跑，观察阶段切换与喘息段
  if (scenario === 'p6c' && !url.includes('startDistance')) {
    url = `${url}${url.includes('?') ? '&' : '?'}startDistance=440`;
  }
  // 除 basic / p7 外都不操作角色：dev-only ?god=1 关闭障碍判定
  if (scenario !== 'basic' && scenario !== 'p7' && !url.includes('god=')) {
    url = `${url}${url.includes('?') ? '&' : '?'}god=1`;
  }
  // P7 之外的所有旧场景仍按 P4/P6 的路径直接从开局起跑（跳过主菜单）；
  // p7 需要走完整流程（加载 → 主菜单 → 外观 / 设置 / 说明 → 开始 → 暂停 → 结算 → 重试 → 主菜单）
  if (scenario !== 'basic' && scenario !== 'p7' && !url.includes('skipMenu=')) {
    url = `${url}${url.includes('?') ? '&' : '?'}skipMenu=1`;
  }
  // P5 第二段主题：从主题边界前起跑（默认 700m：霓虹折纸 → 纸雕白昼）
  if (scenario === 'p5-theme' && !url.includes('startDistance')) {
    url = `${url}${url.includes('?') ? '&' : '?'}startDistance=${startDistance}`;
  }

  mkdirSync(outDir, { recursive: true });
  const browserPath = resolveBrowserPath();
  const userDataDir = mkdtempSync(join(tmpdir(), 'smoke-profile-'));

  const browser = spawn(
    browserPath,
    [
      '--headless=new',
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${userDataDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--window-size=1280,720',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  let targets: CdpTarget[] | undefined;
  for (let i = 0; i < 60; i += 1) {
    try {
      const list = await fetchJson<CdpTarget[]>('/json/list');
      if (list.some((t) => t.type === 'page')) {
        targets = list;
        break;
      }
    } catch {
      // 浏览器还没起来
    }
    await sleep(250);
  }

  const page = targets?.find((t) => t.type === 'page');
  if (page === undefined) {
    browser.kill();
    throw new Error('无法连接 Chrome DevTools');
  }

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let nextId = 0;
  const pending = new Map<number, (message: CdpMessage) => void>();
  const consoleMessages: Array<{ kind: string; text: string }> = [];
  const exceptions: string[] = [];

  ws.addEventListener('message', (event: MessageEvent) => {
    const message = JSON.parse(String(event.data)) as CdpMessage;
    if (message.id !== undefined) {
      const resolve = pending.get(message.id);
      if (resolve !== undefined) {
        pending.delete(message.id);
        resolve(message);
      }
      return;
    }
    if (message.method === 'Runtime.consoleAPICalled') {
      const args = message.params?.args ?? [];
      const text = args.map(formatConsoleArg).join(' ');
      consoleMessages.push({ kind: `console.${message.params?.type ?? 'log'}`, text });
    }
    if (message.method === 'Runtime.exceptionThrown') {
      const details = message.params?.exceptionDetails;
      exceptions.push(details?.exception?.description ?? details?.text ?? 'unknown exception');
    }
    if (message.method === 'Log.entryAdded') {
      const entry = message.params?.entry;
      consoleMessages.push({ kind: `log.${entry?.level ?? 'info'}`, text: entry?.text ?? '' });
    }
  });

  function send(method: string, params: Record<string, unknown> = {}): Promise<CdpMessage> {
    const id = ++nextId;
    ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve) => {
      pending.set(id, resolve);
    });
  }

  async function evaluate(expression: string): Promise<unknown> {
    const res = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    return res.result?.result?.value ?? null;
  }

  async function screenshot(fileName: string): Promise<string> {
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    const filePath = join(outDir, fileName);
    const data = shot.result?.data;
    if (typeof data === 'string') {
      writeFileSync(filePath, Buffer.from(data, 'base64'));
    }
    return filePath;
  }

  async function readDebug(): Promise<string> {
    const text = (await evaluate(
      `document.querySelector('.debug-panel')?.textContent ?? ''`,
    )) as string;
    return text;
  }

  async function resultsVisible(): Promise<boolean> {
    return (await evaluate(
      `(() => { const el = document.querySelector('.results-screen'); return el ? !el.hidden : false; })()`,
    )) as boolean;
  }

  async function pressKey(code: string, key: string): Promise<void> {
    await evaluate(
      `window.dispatchEvent(new KeyboardEvent('keydown', { code: ${JSON.stringify(code)}, key: ${JSON.stringify(key)}, bubbles: true }))`,
    );
  }

  async function releaseKey(code: string, key: string): Promise<void> {
    await evaluate(
      `window.dispatchEvent(new KeyboardEvent('keyup', { code: ${JSON.stringify(code)}, key: ${JSON.stringify(key)}, bubbles: true }))`,
    );
  }

  async function waitForDebug(
    predicate: (text: string) => boolean,
    timeoutMs: number,
    pollMs = 120,
  ): Promise<string | null> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const text = await readDebug();
      if (predicate(text)) return text;
      await sleep(pollMs);
    }
    return null;
  }

  async function waitForGameReady(timeoutMs: number): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const ready = await evaluate(`(() => {
        const loading = document.querySelector('.loading-screen');
        const canvas = document.querySelector('#app canvas');
        return !!canvas && !!loading && loading.hidden;
      })()`);
      if (ready === true) return true;
      await sleep(120);
    }
    return false;
  }

  async function runP4Scenario(): Promise<P4Result> {
    const shots: Record<string, string> = {};
    const start = await readDebug();
    shots.mode3d = await screenshot('p4-01-3d.png');

    // 1) 提前 1.5s 预警：只读文本，不截图（截图在软件渲染下会阻塞 ~1s）
    const warning = await waitForDebug((text) => /预警 是/.test(text), 40000);

    // 2) 3D→2D 两段式换维：35ms 轮询 F1（面板 10Hz），累积转镜 / 登场 / 保护 / 屏位观测。
    //    不在轮询窗口内截图，避免软件渲染阻塞 ~1s 漏掉 0.40s 的登场段。
    let transition: string | null = null;
    let transitionSeen = false;
    let protectionSeen = false;
    let entranceStartScreenX: number | null = null;
    let mode2d: string | null = null;
    const to2dDeadline = Date.now() + 40000;
    while (Date.now() < to2dDeadline) {
      const text = await readDebug();
      const phase = transitionPhaseOf(text);
      if (phase === '转镜' || phase === '登场') {
        transitionSeen = true;
        if (transition === null) transition = text;
        if (/保护 是/.test(text)) protectionSeen = true;
        if (phase === '登场') {
          // 3D→2D 登场：角色从左边缘滑到左侧 1/3，取观察到的最小屏位作为登场起点
          const screenX = screenXOf(text);
          if (screenX !== null && Number.isFinite(screenX)) {
            entranceStartScreenX =
              entranceStartScreenX === null ? screenX : Math.min(entranceStartScreenX, screenX);
          }
        }
      }
      if (transitionSeen && /维度 2D/.test(text) && phase === '无') {
        mode2d = text;
        break;
      }
      await sleep(35);
    }
    if (mode2d !== null) shots.mode2d = await screenshot('p4-04-2d.png');
    const stable2dScreenX = mode2d === null ? null : screenXOf(mode2d);

    // 3) 2D 下 A / D 无效：x 与车道都不应变化
    await pressKey('KeyA', 'a');
    await releaseKey('KeyA', 'a');
    await sleep(700);
    const afterLaneKeyA = await readDebug();
    await pressKey('KeyD', 'd');
    await releaseKey('KeyD', 'd');
    await sleep(700);
    const afterLaneKeyD = await readDebug();
    shots.mode2dInput = await screenshot('p4-05-2d-input.png');

    // 4) 2D 阶段的 1.5s 预警（切换回 3D）与截图
    const warning3d = await waitForDebug((text) => /预警 是/.test(text), 90000);
    if (warning3d !== null) shots.warning = await screenshot('p4-02-warning.png');

    // 5) 2D→3D：累积转镜 / 登场观测，切点（约 40ms）角色在相机前方，屏位应为「--」
    let transitionSeen3d = false;
    let protectionSeen3d = false;
    let cutSeen = false;
    let cutScreenX: number | null = null;
    let mode3d: string | null = null;
    const to3dDeadline = Date.now() + 180000;
    while (Date.now() < to3dDeadline) {
      const text = await readDebug();
      const phase = transitionPhaseOf(text);
      if (phase === '转镜' || phase === '登场') {
        transitionSeen3d = true;
        if (/保护 是/.test(text)) protectionSeen3d = true;
        if (phase === '登场' && !cutSeen) {
          cutSeen = true;
          cutScreenX = screenXOf(text);
        }
      }
      if (transitionSeen3d && /维度 3D/.test(text) && phase === '无') {
        mode3d = text;
        break;
      }
      await sleep(35);
    }
    if (mode3d !== null) shots.mode3dBack = await screenshot('p4-06-3d-back.png');
    const stable3dScreenX = mode3d === null ? null : screenXOf(mode3d);

    // 6) 3D 下 A/D 恢复：按 A 应切到屏幕左道（车道 0、x ≈ +2.5）
    await pressKey('KeyA', 'a');
    await releaseKey('KeyA', 'a');
    await sleep(700);
    const afterBackKeyA = await readDebug();
    shots.mode3dInput = await screenshot('p4-07-3d-input.png');

    const speedIn2d = mode2d === null ? Number.NaN : forwardSpeedOf(mode2d);
    const speedAfterBack3d =
      afterBackKeyA === null ? Number.NaN : forwardSpeedOf(afterBackKeyA);
    const screenPercents: Record<string, string> = {
      登场起点: screenPercent(entranceStartScreenX),
      '稳定 2D': screenPercent(stable2dScreenX),
      '3D 切点': cutSeen ? screenPercent(cutScreenX) : '未观察',
      '稳定 3D': screenPercent(stable3dScreenX),
    };

    const checks: Record<string, boolean> = {
      warningSeen: warning !== null,
      transitionSeen,
      protectionSeen,
      transitionSeenBack: transitionSeen3d,
      protectionSeenBack: protectionSeen3d,
      // 3D→2D 登场起点：目标 6%（0.06），10Hz 采样允许 0.5% 容差，上限取 10.5%
      entranceStartNearLeftEdge: entranceStartScreenX !== null && entranceStartScreenX <= 0.105,
      // 稳定 2D 角色在左侧 1/3：32% ± 3%
      stable2dScreenThird:
        stable2dScreenX !== null && stable2dScreenX >= 0.29 && stable2dScreenX <= 0.33,
      // 2D→3D 切点：登场阶段角色尚未落到中央（纵向出画「屏位 --」，或软件渲染丢帧时仍在边缘 <30%）
      cutSeen,
      cutScreenXHidden: cutSeen && (cutScreenX === null || cutScreenX <= 0.3),
      // 稳定 3D 角色居中：50% ± 3%
      stable3dScreenCenter:
        stable3dScreenX !== null && stable3dScreenX >= 0.47 && stable3dScreenX <= 0.53,
      switchedTo2d: mode2d !== null,
      xLockedIn2d: mode2d !== null && Math.abs(xOf(mode2d)) < 0.01,
      laneInputDisabledIn2d:
        Math.abs(xOf(afterLaneKeyA)) < 0.01 &&
        laneOf(afterLaneKeyA) === 1 &&
        Math.abs(xOf(afterLaneKeyD)) < 0.01 &&
        laneOf(afterLaneKeyD) === 1,
      warningBeforeSwitchBack: warning3d !== null,
      switchedBackTo3d: mode3d !== null,
      laneInputWorksIn3d: laneOf(afterBackKeyA) === 0 && xOf(afterBackKeyA) > 1,
      // 恒定速度：稳定 2D 与稳定 3D 的前进速度应一致（±0.05 m/s），跨维度不掉速
      speedContinuous:
        Number.isFinite(speedIn2d) &&
        Number.isFinite(speedAfterBack3d) &&
        Math.abs(speedIn2d - speedAfterBack3d) <= 0.05,
    };

    return {
      start,
      warning,
      transition,
      mode2d,
      afterLaneKeyA,
      afterLaneKeyD,
      mode3d,
      afterBackKeyA,
      transitionSeen,
      protectionSeen,
      entranceStartScreenX,
      stable2dScreenX,
      cutSeen,
      cutScreenX,
      stable3dScreenX,
      screenPercents,
      checks,
      screenshots: Object.values(shots),
    };
  }

  /**
   * P5：默认 chunk 轨道（占位外观），dev-only `?god=1` 不判定障碍，只观察生成与换维：
   * chunk 标识随前进变化、碰撞体存在、弯道让 3D 相机 yaw 摆动、能切到 2D。
   */
  async function runP5Scenario(): Promise<P5Result> {
    const screenshots: string[] = [];
    const chunkIds: string[] = [];
    let yawMin = Infinity;
    let yawMax = -Infinity;
    let maxColliders = 0;
    let mode2d: string | null = null;
    let restarts = 0;
    let curveShot = false;
    let shot2d = false;

    const start = await readDebug();
    screenshots.push(await screenshot('p5-01-start.png'));

    // 软件渲染下游戏时间约为实时的 0.4–0.7 倍；首个弯道 chunk 在 600m 之后，留足时间
    const deadline = Date.now() + 200000;
    while (Date.now() < deadline) {
      const text = await readDebug();
      const id = chunkIdOf(text);
      if (id !== '' && !chunkIds.includes(id)) chunkIds.push(id);
      maxColliders = Math.max(maxColliders, collidersOf(text));

      const stable = transitionPhaseOf(text) === '无';
      if (stable && /维度 2D/.test(text)) {
        if (mode2d === null) mode2d = text;
        if (!shot2d) {
          shot2d = true;
          screenshots.push(await screenshot('p5-02-2d.png'));
        }
      } else if (stable) {
        const yaw = yawOf(text);
        if (Number.isFinite(yaw)) {
          yawMin = Math.min(yawMin, yaw);
          yawMax = Math.max(yawMax, yaw);
          if (!curveShot && Math.abs(yaw) > 1) {
            curveShot = true;
            screenshots.push(await screenshot('p5-03-curve.png'));
          }
        }
      }

      if (await resultsVisible()) {
        restarts += 1;
        await pressKey('KeyR', 'r');
        await releaseKey('KeyR', 'r');
        await sleep(600);
        continue;
      }

      if (shot2d && curveShot && chunkIds.length >= 3) break;
      await sleep(120);
    }

    const yawRange = Number.isFinite(yawMin) && Number.isFinite(yawMax) ? { min: yawMin, max: yawMax } : null;
    return {
      start,
      chunkIds,
      yawRange,
      maxColliders,
      mode2d,
      restarts,
      checks: {
        chunkIdsChange: chunkIds.length >= 2,
        collidersPresent: maxColliders > 0,
        curveYawSeen: yawRange !== null && yawRange.max - yawRange.min > 1,
        switchedTo2d: mode2d !== null,
        noExceptions: exceptions.length === 0,
      },
      screenshots,
    };
  }

  /**
   * P5 第二段（主题）：dev-only `?god=1&startDistance=N` 从主题边界前起跑，
   * 观察主题标签切换、0.5s 过渡的中间进度、过渡完成后稳定在新主题，以及三角面数（路侧 / 远景是否绘制）。
   * 过渡窗口只有 0.5s，轮询期间不截图（软件渲染下截图会阻塞约 1s，漏掉中间值）。
   */
  async function runP5ThemeScenario(): Promise<P5ThemeResult> {
    const screenshots: string[] = [];
    const themes: string[] = [];
    const midBlends: number[] = [];
    let maxTriangles = 0;
    let settled: string | null = null;

    const start = await readDebug();
    const startTheme = themeOf(start);
    if (startTheme !== '') themes.push(startTheme);
    maxTriangles = Math.max(maxTriangles, trianglesOf(start));
    screenshots.push(await screenshot('p5-theme-01-start.png'));

    const deadline = Date.now() + 90000;
    while (Date.now() < deadline) {
      const text = await readDebug();
      maxTriangles = Math.max(maxTriangles, trianglesOf(text));
      const theme = themeOf(text);
      if (theme !== '' && !themes.includes(theme)) themes.push(theme);
      const blend = themeBlendOf(text);
      if (blend > 0 && blend < 1) midBlends.push(blend);
      if (themes.length >= 2 && blend >= 1) {
        settled = text;
        break;
      }
      await sleep(60);
    }

    if (settled !== null) {
      await sleep(400);
      screenshots.push(await screenshot('p5-theme-02-settled.png'));
    }

    return {
      start,
      themes,
      midBlends,
      settled,
      maxTriangles,
      checks: {
        startThemeSeen: startTheme !== '',
        themeSwitched: themes.length >= 2,
        transitionMidSeen: midBlends.length > 0,
        transitionCompleted: settled !== null,
        trianglesAboveFloor: maxTriangles >= MIN_THEME_TRIANGLES,
        noExceptions: exceptions.length === 0,
      },
      screenshots,
    };
  }

  /**
   * P6 第一段（12 类障碍）：dev-only `?god=1` 不判定障碍，每进入一个新 chunk 截一张图，
   * 用来人工核对各类障碍在 3D / 2D 下的外观与可读性；并确认控制台无异常。
   */
  async function runP6Scenario(): Promise<P6Result> {
    const screenshots: string[] = [];
    const chunkIds: string[] = [];
    const modes: string[] = [];
    let maxColliders = 0;

    const deadline = Date.now() + 120000;
    while (Date.now() < deadline) {
      const text = await readDebug();
      const id = chunkIdOf(text);
      maxColliders = Math.max(maxColliders, collidersOf(text));
      const mode = /维度 (2D|3D)/.exec(text)?.[1] ?? '';
      if (mode !== '' && !modes.includes(mode)) modes.push(mode);
      if (id !== '' && !chunkIds.includes(id)) {
        chunkIds.push(id);
        screenshots.push(await screenshot(`p6-${String(chunkIds.length).padStart(2, '0')}-${id}.png`));
      }
      if (chunkIds.length >= 12) break;
      await sleep(80);
    }

    return {
      chunkIds,
      modes,
      maxColliders,
      checks: {
        chunkIdsChange: chunkIds.length >= 6,
        collidersPresent: maxColliders > 0,
        bothDimensionsSeen: modes.includes('2D') && modes.includes('3D'),
        noExceptions: exceptions.length === 0,
      },
      screenshots,
    };
  }

  /**
   * P6 第二段（飞行物 + 金币 / 星星 + 计分 + HUD）：dev-only `?god=1` 不判定障碍，角色直行收集拾取物。
   * 飞行物在场时按 Esc 定格再截图（软件渲染下截图约 1s，而飞行物 1.4s 就到）；同时读 HUD 的总分 / 倍率 / 计数。
   */
  async function runP6bScenario(): Promise<P6bResult> {
    const screenshots: string[] = [];
    const shotDebug: string[] = [];
    let shots3d = 0;
    let shots2d = 0;
    let coinShot = false;
    let lastShotAt = 0;

    const freezeShot = async (name: string): Promise<string> => {
      await pressKey('Escape', 'Escape');
      await releaseKey('Escape', 'Escape');
      await sleep(120);
      // 截图时临时藏起「已暂停」遮罩（它会压暗整个画面），再按 Esc 继续
      await evaluate(`(() => { const el = document.querySelector('.pause-screen'); if (el) el.hidden = true; })()`);
      shotDebug.push(await readDebug());
      const path = await screenshot(name);
      await pressKey('Escape', 'Escape');
      await releaseKey('Escape', 'Escape');
      lastShotAt = Date.now();
      return path;
    };

    const deadline = Date.now() + 150000;
    while (Date.now() < deadline) {
      const text = await readDebug();
      const stable = transitionPhaseOf(text) === '无';
      const mode = /维度 (2D|3D)/.exec(text)?.[1] ?? '';
      // 同一个飞行物只截一次：两次截图至少隔 3s
      const canShoot = Date.now() - lastShotAt > 3000;
      if (stable && canShoot && numberOf(text, '飞行物') > 0) {
        const want3d = mode === '3D' && shots3d < 3;
        const want2d = mode === '2D' && shots2d < 2;
        if (want3d || want2d) {
          // 等它飞近一点再定格（生成后 1.4s 会合；等 0.55s 时大约还有 0.85s、24–31m）
          await sleep(550);
          if (want3d) {
            shots3d += 1;
            screenshots.push(await freezeShot(`p6b-3d-projectile-${shots3d}.png`));
          } else {
            shots2d += 1;
            screenshots.push(await freezeShot(`p6b-2d-projectile-${shots2d}.png`));
          }
        }
      } else if (!coinShot && stable && distanceOf(text) > 30) {
        coinShot = true;
        screenshots.push(await freezeShot('p6b-coins.png'));
      }
      if (shots3d >= 3 && shots2d >= 1 && coinShot) break;
      await sleep(50);
    }

    const final = await readDebug();
    const hud = (await evaluate(`(() => {
      const text = (selector) => document.querySelector(selector)?.textContent ?? null;
      const pickups = [...document.querySelectorAll('.hud-pickup-value')].map((el) => el.textContent ?? null);
      return {
        score: text('.hud-score .hud-number'),
        multiplier: text('.hud-multiplier .hud-number'),
        coins: pickups[0] ?? null,
        stars: pickups[1] ?? null,
      };
    })()`)) as {
      score: string | null;
      multiplier: string | null;
      coins: string | null;
      stars: string | null;
    };

    const score = numberOf(final, '得分');
    const coins = numberOf(final, '金币');
    const stars = numberOf(final, '星星');
    const multiplier = numberOf(final, '倍率');

    return {
      score,
      coins,
      stars,
      multiplier,
      projectileShots3d: shots3d,
      projectileShots2d: shots2d,
      hudScore: hud.score,
      hudMultiplier: hud.multiplier,
      hudCoins: hud.coins,
      hudStars: hud.stars,
      shotDebug,
      checks: {
        scoreIncreased: score > 0,
        coinsCollected: coins > 0,
        // HUD 每 0.1s 刷新一次，与面板读数允许一个刷新周期的差
        hudScoreMatches: hud.score !== null && Math.abs(Number(hud.score) - score) < 40,
        hudMultiplierShown: hud.multiplier !== null && Number(hud.multiplier) >= 1,
        hudPickupCountsShown: hud.coins !== null && hud.stars !== null,
        projectileSeen3d: shots3d > 0,
        noExceptions: exceptions.length === 0,
      },
      screenshots,
    };
  }

  /**
   * P6 第三段（难度导演）：dev-only `?god=1&startDistance=440`，验证 500m 处难度阶段与密度上限切换、
   * 750m 排期点之后出现喘息段 chunk，并确认控制台无异常。
   */
  async function runP6cScenario(): Promise<P6cResult> {
    const screenshots: string[] = [];
    const stages: string[] = [];
    const chunkIds: string[] = [];
    let breatherDebug: string | null = null;

    const start = await readDebug();
    screenshots.push(await screenshot('p6c-01-start.png'));

    const deadline = Date.now() + 150000;
    let finalDebug: string | null = start;
    while (Date.now() < deadline) {
      const text = await readDebug();
      finalDebug = text;
      const stage = difficultyOf(text);
      if (stage !== '' && !stages.includes(stage)) {
        stages.push(stage);
        if (stages.length === 2) screenshots.push(await screenshot('p6c-02-stage1.png'));
      }
      const id = chunkIdOf(text);
      if (id !== '' && !chunkIds.includes(id)) chunkIds.push(id);
      if (id === 'breather' && breatherDebug === null) {
        breatherDebug = text;
        screenshots.push(await screenshot('p6c-03-breather.png'));
      }
      if (breatherDebug !== null && distanceOf(text) > 800) break;
      await sleep(100);
    }

    return {
      stages,
      chunkIds,
      breatherDebug,
      finalDebug,
      checks: {
        stage0AtStart: stages[0] === '难度 阶段 0 | 上限 6 组',
        stage1After500m: stages.includes('难度 阶段 1 | 上限 9 组'),
        breatherSeen: breatherDebug !== null,
        noExceptions: exceptions.length === 0,
      },
      screenshots,
    };
  }

  /**
   * P7（完整界面流程）：不跳过主菜单、不开放 god，从加载页走到主菜单：
   * 读状态与存档 → 外观选择（切换外观并刷新验证）→ 设置（改音量 / 开关）→ 操作说明 → 开始 →
   * Esc 暂停（等 0.5s 确认距离冻结）→ 继续 → 触发结算（dev-only 直接失败）→ 结果字段 → 按 R 重试 →
   * Esc 暂停 → 返回主菜单 → 刷新确认存档（历史最高分 / 最远距离 / 累计金币 / 外观 / 设置）恢复。
   */
  async function runP7Scenario(): Promise<P7Result> {
    const screenshots: string[] = [];
    const states: string[] = [];
    const debug: Record<string, string> = {};

    const state = async (): Promise<string> =>
      ((await evaluate(`window.__app?.uiState?.state ?? ''`)) as string) || '';
    const record = async (label: string): Promise<void> => {
      const s = await state();
      if (s !== '' && !states.includes(s)) states.push(s);
      debug[label] = await readDebug();
    };
    const waitState = async (target: string, timeoutMs = 15000): Promise<boolean> => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if ((await state()) === target) return true;
        await sleep(120);
      }
      return false;
    };
    const clickButton = async (text: string): Promise<boolean> => {
      const ok = await evaluate(`(() => {
        const buttons = [...document.querySelectorAll('#ui-root button')].filter((b) => {
          const screen = b.closest('.screen');
          if (screen && screen.hidden) return false;
          const rect = b.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0;
        });
        const hit = buttons.find((b) => (b.textContent ?? '').trim().includes(${JSON.stringify(text)}));
        window.__smokeLastClick = (hit?.textContent ?? '').trim();
        if (!hit || hit.disabled) return false;
        hit.click();
        return true;
      })()`);
      return ok === true;
    };
    const saveJson = async (): Promise<string | null> =>
      (await evaluate(
        `(() => { try { return localStorage.getItem('dimension-parkour.save.v1'); } catch { return null; } })()`,
      )) as string | null;

    // 1. 加载页 → 主菜单
    await waitState('menu', 10000);
    await record('menu');
    screenshots.push(await screenshot('p7-01-menu.png'));
    const menuVisible = (await evaluate(
      `(() => { const el = document.querySelector('.menu-screen'); return el ? !el.hidden : false; })()`,
    )) === true;

    // 2. 外观选择：切到重锚并等存档写入
    await clickButton('外观选择');
    await waitState('appearance');
    await record('appearance');
    screenshots.push(await screenshot('p7-02-appearance.png'));
    // 点「重锚」卡片的「选择」按钮（卡片顺序按 appearances.json：棱镜 / 重锚 / 幽狐）
    await evaluate(`(() => {
      const card = document.querySelector('.appearance-card[data-id="anchor"]');
      const button = card?.querySelector('button');
      if (button && !button.disabled) button.click();
    })()`);
    await sleep(200);
    const afterPick = (await evaluate(`window.__app.uiState.appearanceId`)) as string;
    await clickButton('返回主菜单');
    await waitState('menu');

    // 3. 设置：主音量设 42%，关掉屏幕震动、打开减少动态效果
    await clickButton('设置');
    await waitState('settings');
    await record('settings');
    screenshots.push(await screenshot('p7-03-settings.png'));
    await evaluate(`(() => {
      const slider = document.querySelector('.settings-slider');
      if (slider) { slider.value = '42'; slider.dispatchEvent(new Event('input', { bubbles: true })); }
      const toggles = [...document.querySelectorAll('.settings-toggle')].sort((a, b) => (a.textContent === '开' ? -1 : 1));
      const shake = document.querySelectorAll('.settings-toggle')[0];
      const motion = document.querySelectorAll('.settings-toggle')[1];
      if (shake && shake.textContent === '开') shake.click();
      if (motion && motion.textContent === '关') motion.click();
      void toggles;
    })()`);
    await sleep(120);
    // 读回设置（供人工核对；断言在刷新后的存档里做）；防止未使用告警
    void (await evaluate(`window.__app.uiState.settings`));
    await clickButton('返回主菜单');
    await waitState('menu');

    // 4. 操作说明
    await clickButton('操作说明');
    await waitState('howto');
    await record('howto');
    screenshots.push(await screenshot('p7-04-howto.png'));
    await clickButton('返回');
    await waitState('menu');

    // 5. 开始：进入 playing；HUD 可见，读一轮 F1 与 HUD 文本
    await clickButton('开始跑酷');
    await waitState('playing');
    await sleep(500);
    await record('playing');
    screenshots.push(await screenshot('p7-05-playing.png'));
    const hudVisible = (await evaluate(
      `(() => { const el = document.querySelector('.hud'); return el ? !el.hidden : false; })()`,
    )) === true;
    const hudText = (await evaluate(`document.querySelector('.hud')?.textContent ?? ''`)) as string;

    // 6. Esc 暂停：再等 0.5s，验证距离冻结
    await pressKey('Escape', 'Escape');
    await sleep(120);
    await releaseKey('Escape', 'Escape');
    await waitState('paused');
    const distanceAtPause = distanceOf(await readDebug());
    await sleep(500);
    const distanceAfterWait = distanceOf(await readDebug());
    await record('paused');
    screenshots.push(await screenshot('p7-06-pause.png'));
    const pauseVisible = (await evaluate(
      `(() => { const el = document.querySelector('.pause-screen'); return el ? !el.hidden : false; })()`,
    )) === true;
    // 暂停菜单里的设置能打开再返回暂停
    await clickButton('设置');
    await waitState('settings');
    const pauseSettingsBack = (await evaluate(
      `[...document.querySelectorAll('#ui-root button')].some((b) => (b.textContent ?? '').includes('返回暂停菜单'))`,
    )) === true;
    await pressKey('Escape', 'Escape');
    await releaseKey('Escape', 'Escape');
    await waitState('paused');

    // 7. Esc 继续
    await pressKey('Escape', 'Escape');
    await releaseKey('Escape', 'Escape');
    await waitState('playing');
    await sleep(300);

    // 8. 触发本轮结束（dev-only：直接让玩家按正常失败路径结算）；等 Results 界面
    await waitForResults();
    const resultsVisibleNow = await resultsVisible();
    await record('results');
    screenshots.push(await screenshot('p7-07-results.png'));
    const resultsUi = (await evaluate(`window.__app.uiState.results`)) as {
      distance: number;
      coins: number;
      stars: number;
      maxMultiplier: number;
      score: number;
    } | null;
    const resultsFields = (await evaluate(
      `[...document.querySelectorAll('.results-field-label')].map((el) => el.textContent)`,
    )) as string[];

    // 9. 按 R 重试 → 回到 playing
    await pressKey('KeyR', 'r');
    await releaseKey('KeyR', 'r');
    await waitState('playing');
    await sleep(300);
    const retriedDistance = distanceOf(await readDebug());

    // 10. Esc 暂停 → 返回主菜单
    await pressKey('Escape', 'Escape');
    await sleep(120);
    await releaseKey('Escape', 'Escape');
    await waitState('paused');
    await clickButton('返回主菜单');
    await waitState('menu');
    const menuAfter = (await evaluate(`document.querySelector('.menu-screen')?.textContent ?? ''`)) as string;

    // 11. 存档（刷新前），然后刷新页面验证恢复
    const saveBefore = await saveJson();
    const parsedBefore = saveBefore === null ? null : (JSON.parse(saveBefore) as {
      bestScore?: number;
      bestDistance?: number;
      totalCoins?: number;
      appearance?: string;
      settings?: { masterVolume?: number; screenShake?: boolean; reduceMotion?: boolean };
    });
    await evaluate(`location.reload()`);
    await sleep(1200);
    await waitState('menu', 12000);
    const saveAfter = await saveJson();
    const parsedAfter =
      saveAfter === null
        ? null
        : (JSON.parse(saveAfter) as { appearance?: string; bestScore?: number; totalCoins?: number });
    const stateAfterReload = await state();
    const appearanceAfterReload = (await evaluate(`window.__app?.uiState?.appearanceId ?? ''`)) as string;
    await record('menuAfterReload');

    return {
      states,
      debug,
      saveBefore,
      saveAfter,
      checks: {
        menuVisible,
        appearancePickPersisted: afterPick === 'anchor',
        stateCoverage: ['menu', 'appearance', 'settings', 'howto', 'playing', 'paused', 'results'].every((s) =>
          states.includes(s),
        ),
        hudVisible,
        hudHasNewFields:
          hudText.includes('下次切换') && hudText.includes('总分') && hudText.includes('倍率'),
        pauseVisible,
        pauseFreezesWorld:
          Number.isFinite(distanceAtPause) &&
          Number.isFinite(distanceAfterWait) &&
          Math.abs(distanceAfterWait - distanceAtPause) < 0.05,
        pauseSettingsBack,
        resultsVisible: resultsVisibleNow,
        resultsFieldsComplete:
          resultsFields.includes('本轮距离') &&
          resultsFields.includes('金币') &&
          resultsFields.includes('星星') &&
          resultsFields.includes('最高倍率') &&
          resultsFields.includes('总分') &&
          resultsFields.includes('历史最高分') &&
          resultsFields.includes('历史最远距离'),
        resultsRecorded: resultsUi !== null,
        retryResetsDistance: Number.isFinite(retriedDistance) && retriedDistance < 30,
        menuAfterShowsStats: menuAfter.includes('历史最高分') && menuAfter.includes('累计金币'),
        saveHasAllKeys:
          parsedBefore !== null &&
          typeof parsedBefore.bestScore === 'number' &&
          typeof parsedBefore.bestDistance === 'number' &&
          typeof parsedBefore.totalCoins === 'number' &&
          parsedBefore.appearance === 'anchor' &&
          parsedBefore.settings?.masterVolume === 0.42 &&
          parsedBefore.settings?.screenShake === false &&
          parsedBefore.settings?.reduceMotion === true,
        reloadRestores:
          stateAfterReload === 'menu' &&
          appearanceAfterReload === 'anchor' &&
          saveAfter !== null &&
          parsedAfter !== null &&
          parsedAfter.appearance === 'anchor',
        noExceptions: exceptions.length === 0,
      },
      screenshots,
    };
  }

  /** 等 Results 界面出现（最多 8s）：dev-only 直接触发一次坠落失败，走完整结算流程 */
  async function waitForResults(): Promise<void> {
    await evaluate(`window.__app?.forceFailForSmoke?.()`);
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      if (await resultsVisible()) return;
      await sleep(150);
    }
  }

  await new Promise<void>((resolve) => {
    ws.addEventListener('open', () => {
      resolve();
    });
  });
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  // 固定 16:9 视口：无头窗口内容高度会随系统差异变化，屏位断言依赖 16:9
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 720,
    deviceScaleFactor: 1,
    mobile: false,
  });

  await send('Page.navigate', { url });
  await sleep(waitMs);

  if (scenario !== 'basic') {
    await waitForGameReady(10000);
  }

  const state = (await evaluate(INSPECT_EXPRESSION)) as PageState;
  await evaluate(
    `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F1', bubbles: true }))`,
  );

  // 场景脚本先执行：各场景自己轮询 F1 面板，软件渲染下截图会阻塞约 1s
  const p4 = scenario === 'p4' ? await runP4Scenario() : null;
  const p5 = scenario === 'p5' ? await runP5Scenario() : null;
  const p5Theme = scenario === 'p5-theme' ? await runP5ThemeScenario() : null;
  const p6 = scenario === 'p6' ? await runP6Scenario() : null;
  const p6b = scenario === 'p6b' ? await runP6bScenario() : null;
  const p6c = scenario === 'p6c' ? await runP6cScenario() : null;
  const p7 = scenario === 'p7' ? await runP7Scenario() : null;
  const scenarioShots =
    p4?.screenshots ??
    p5?.screenshots ??
    p5Theme?.screenshots ??
    p6?.screenshots ??
    p6b?.screenshots ??
    p6c?.screenshots ??
    p7?.screenshots ??
    [];

  if (scenario === 'basic') await sleep(500);
  const debugText = (await evaluate(
    `document.querySelector('.debug-panel')?.textContent ?? null`,
  )) as string | null;
  const sceneShot = await screenshot('smoke-scene.png');

  console.log(
    JSON.stringify(
      {
        url,
        scenario,
        state,
        debugText,
        consoleMessages,
        exceptions,
        screenshots: [sceneShot, ...scenarioShots],
        p4,
        p5,
        p5Theme,
        p6,
        p6b,
        p6c,
        p7,
      },
      null,
      2,
    ),
  );

  ws.close();
  browser.kill();
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});

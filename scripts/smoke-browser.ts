/**
 * 浏览器冒烟测试：无头 Chrome/Edge + DevTools 协议（Node 内置 WebSocket，无额外依赖）。
 * 仅用于开发期验收，不参与构建。
 *
 * 用法：
 *   node scripts/smoke-browser.ts [--url http://127.0.0.1:5173/] [--out <目录>] [--wait 3000]
 *                                 [--scenario basic|p3|p3-pillar]
 *
 * - basic（默认）：打开页面 → 收集控制台消息与异常 → 读取页面状态 → F1 调试面板 → 截图。
 * - p3：按 W / S 采样跳跃与一次性滑铲，然后站立撞上 25m 三车道低梁，验证「撞上障碍」失败、
 *   失败后镜头继续前移（落后 7.50m）与 R 重开。
 * - p3-pillar：滑铲过 25m 低梁 → 跳过 35m 护栏杆 → 直撞 45m 中道立柱，验证撞上立柱即失败 /
 *   失败慢镜头（cameraLead 增长）/ 「被甩出画面」结算。验收命令：
 *
 *     pnpm dev
 *     node scripts/smoke-browser.ts --scenario p3 --wait 500 --out .screenshots/p3
 *     node scripts/smoke-browser.ts --scenario p3-pillar --wait 500 --out .screenshots/p3-pillar
 *
 * 输出：JSON（state / debugText / consoleMessages / exceptions / screenshots / p3 / p3Pillar）。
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

type Scenario = 'basic' | 'p3' | 'p3-pillar';

interface P3Result {
  initial: string | null;
  jump: string | null;
  landing: string | null;
  slide: string | null;
  resultsText: string | null;
  resultsDebug: string | null;
  restart: string | null;
  checks: Record<string, boolean>;
  screenshots: string[];
}

interface P3PillarResult {
  slide: string | null;
  jump: string | null;
  blocked: string | null;
  blockSample: string | null;
  resultsText: string | null;
  checks: Record<string, boolean>;
  screenshots: string[];
}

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
} {
  let url = DEFAULT_URL;
  let outDir = tmpdir();
  let waitMs = 3000;
  let scenario: Scenario = 'basic';
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    const value = argv[i + 1];
    if (value === undefined) continue;
    if (key === '--url') url = value;
    if (key === '--out') outDir = value;
    if (key === '--wait') waitMs = Number(value);
    if (key === '--scenario') {
      scenario = value === 'p3' || value === 'p3-pillar' ? value : 'basic';
    }
  }
  return { url, outDir, waitMs, scenario };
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

/** 从 F1 调试面板文本中提取状态标签 */
function stateOf(text: string): string {
  return /状态 (\S+)/.exec(text)?.[1] ?? '';
}

/** 从 F1 调试面板文本中提取脚底高度 */
function footYOf(text: string): number {
  const match = /脚底 (-?\d+(?:\.\d+)?)m/.exec(text);
  return match ? Number(match[1]) : Number.NaN;
}

/** 从 F1 调试面板文本中提取当前碰撞高度 */
function bodyHeightOf(text: string): number {
  const match = /碰撞高 (-?\d+(?:\.\d+)?)m/.exec(text);
  return match ? Number(match[1]) : Number.NaN;
}

/** 从 F1 调试面板文本中提取距离 */
function distanceOf(text: string): number {
  const match = /距离 (\d+(?:\.\d+)?)m/.exec(text);
  return match ? Number(match[1]) : Number.NaN;
}

function groundedOf(text: string): boolean {
  return /地面 是/.test(text);
}

async function main(): Promise<void> {
  const { url, outDir, waitMs, scenario } = readArgs(process.argv.slice(2));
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

  async function readResultsText(): Promise<string | null> {
    return (await evaluate(`document.querySelector('.results-screen')?.textContent ?? null`)) as
      string | null;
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
  ): Promise<string | null> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const text = await readDebug();
      if (predicate(text)) return text;
      await sleep(120);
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

  async function runP3Scenario(): Promise<P3Result> {
    const screenshots: string[] = [];
    const shots: Record<string, string> = {};

    const initial = await readDebug();

    // 跳跃：按下 W，轮询到离地 / Jump 状态
    await pressKey('KeyW', 'w');
    await releaseKey('KeyW', 'w');
    const jump = await waitForDebug(
      (text) => stateOf(text).includes('Jump') || footYOf(text) > 0.5,
      2000,
    );
    shots.jump = await screenshot('p3-01-jump.png');

    // 落地：脚底回到 0 且重新站在地面
    const landing = await waitForDebug(
      (text) => groundedOf(text) && Math.abs(footYOf(text)) < 0.05,
      3000,
    );

    // 滑铲：按下 S，轮询到碰撞高度 0.9m 的 Slide
    await pressKey('KeyS', 's');
    const slide = await waitForDebug(
      (text) => stateOf(text).includes('Slide') && Math.abs(bodyHeightOf(text) - 0.9) < 0.05,
      2000,
    );
    shots.slide = await screenshot('p3-02-slide.png');
    await releaseKey('KeyS', 's');

    // 一站式滑铲的自动站起由 playerController 单测锁定；这里只验证滑铲姿态与后续低梁致命。

    // 三车道低梁是致命障碍：站立撞上直接失败；失败后镜头继续前移
    let resultsText: string | null = null;
    let resultsDebug: string | null = null;
    let resultsSeen = false;
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      if (await resultsVisible()) {
        resultsSeen = true;
        resultsText = await readResultsText();
        resultsDebug = await readDebug();
        shots.results = await screenshot('p3-03-results.png');
        break;
      }
      await sleep(150);
    }

    // 结算界面按 R 重开
    await pressKey('KeyR', 'r');
    await releaseKey('KeyR', 'r');
    await sleep(700);
    const restart = await readDebug();
    const resultsAfterRestart = await resultsVisible();
    shots.restart = await screenshot('p3-04-restart.png');

    screenshots.push(...Object.values(shots));

    const checks: Record<string, boolean> = {
      jumpSeen: jump !== null,
      landingSeen: landing !== null,
      slideSeen: slide !== null,
      resultsSeen,
      resultsReasonHitObstacle: resultsText !== null && resultsText.includes('撞上障碍'),
      resultsTextShowsDistance: resultsText !== null && /距离\s*\d+/.test(resultsText),
      // 撞上致命横梁后镜头继续前移：结算出现时 lead 已走满 maxLead
      hitObstacleCameraPassed: resultsDebug !== null && /落后 7\.50m/.test(resultsDebug),
      restartWorks: distanceOf(restart) >= 0 && distanceOf(restart) < 10 && !resultsAfterRestart,
    };

    return {
      initial,
      jump,
      landing,
      slide,
      resultsText,
      resultsDebug,
      restart,
      checks,
      screenshots,
    };
  }

  async function runP3PillarScenario(): Promise<P3PillarResult> {
    const shots: Record<string, string> = {};

    // 1) 25m 三车道低梁：滑铲通过
    await waitForDebug((text) => distanceOf(text) > 19.5, 8000);
    await pressKey('KeyS', 's');
    await releaseKey('KeyS', 's');
    const slide = await waitForDebug((text) => stateOf(text).includes('Slide'), 2000);

    // 2) 35m 车道护栏杆：跳跃通过
    await waitForDebug((text) => distanceOf(text) > 30.5, 6000);
    await pressKey('KeyW', 'w');
    await releaseKey('KeyW', 'w');
    const jump = await waitForDebug((text) => stateOf(text).includes('Jump'), 2000);

    // 3) 45m 中道立柱：不闪避，验证撞上即失败 + 失败慢镜头（cameraLead）+ 被甩出画面
    const blocked = await waitForDebug((text) => /拦截 是/.test(text), 8000);
    const blockSample = await readDebug();
    shots.block = await screenshot('p3-pillar-block.png');

    let resultsText: string | null = null;
    let resultsSeen = false;
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      if (await resultsVisible()) {
        resultsSeen = true;
        resultsText = await readResultsText();
        shots.results = await screenshot('p3-pillar-results.png');
        break;
      }
      await sleep(150);
    }

    const leadMatch = blockSample === null ? null : /落后 (\d+(?:\.\d+)?)m/.exec(blockSample);
    const lead = leadMatch ? Number(leadMatch[1]) : 0;

    const checks: Record<string, boolean> = {
      slidUnderLowBar: slide !== null,
      jumpedOverGuardrail: jump !== null,
      pillarBlocked: blocked !== null,
      speedZeroWhileBlocked: blockSample !== null && /速度 0\.00/.test(blockSample),
      cameraLeadGrew: lead > 0.1,
      leftBehindResults: resultsSeen && resultsText !== null && resultsText.includes('被甩出画面'),
    };

    return {
      slide,
      jump,
      blocked,
      blockSample,
      resultsText,
      checks,
      screenshots: Object.values(shots),
    };
  }

  await new Promise<void>((resolve) => {
    ws.addEventListener('open', () => {
      resolve();
    });
  });
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');

  await send('Page.navigate', { url });
  await sleep(waitMs);

  if (scenario === 'p3' || scenario === 'p3-pillar') {
    await waitForGameReady(10000);
  }

  const state = (await evaluate(INSPECT_EXPRESSION)) as PageState;
  await evaluate(
    `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F1', bubbles: true }))`,
  );
  await sleep(500);
  const debugText = (await evaluate(
    `document.querySelector('.debug-panel')?.textContent ?? null`,
  )) as string | null;
  const sceneShot = await screenshot('smoke-scene.png');

  const p3 = scenario === 'p3' ? await runP3Scenario() : null;
  const p3Pillar = scenario === 'p3-pillar' ? await runP3PillarScenario() : null;
  const scenarioShots = p3?.screenshots ?? p3Pillar?.screenshots ?? [];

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
        p3,
        p3Pillar,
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

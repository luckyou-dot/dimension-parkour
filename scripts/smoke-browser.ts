/**
 * 浏览器冒烟测试：无头 Chrome/Edge + DevTools 协议（Node 内置 WebSocket，无额外依赖）。
 * 仅用于开发期验收，不参与构建。
 *
 * 用法：
 *   node scripts/smoke-browser.ts [--url http://127.0.0.1:5173/] [--out <目录>] [--wait 3000]
 *
 * 行为：打开页面 → 收集控制台消息与异常 → 读取页面状态 → 按 F1 读取调试面板 → 截图。
 * 输出：JSON（state / debugText / consoleMessages / exceptions / screenshots）。
 * 环境变量：CHROME_PATH 可指定浏览器路径；SMOKE_PORT 可指定调试端口（默认 9333）。
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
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

function readArgs(argv: string[]): { url: string; outDir: string; waitMs: number } {
  let url = DEFAULT_URL;
  let outDir = tmpdir();
  let waitMs = 3000;
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    const value = argv[i + 1];
    if (value === undefined) continue;
    if (key === '--url') url = value;
    if (key === '--out') outDir = value;
    if (key === '--wait') waitMs = Number(value);
  }
  return { url, outDir, waitMs };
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

async function main(): Promise<void> {
  const { url, outDir, waitMs } = readArgs(process.argv.slice(2));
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

  const state = (await evaluate(INSPECT_EXPRESSION)) as PageState;
  await evaluate(
    `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F1', bubbles: true }))`,
  );
  await sleep(800);
  const debugText = (await evaluate(
    `document.querySelector('.debug-panel')?.textContent ?? null`,
  )) as string | null;
  const sceneShot = await screenshot('smoke-scene.png');

  console.log(
    JSON.stringify(
      { url, state, debugText, consoleMessages, exceptions, screenshots: [sceneShot] },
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

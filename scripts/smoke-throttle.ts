/**
 * CPU 降速验收：无头 Chrome + DevTools 协议，验证单帧逻辑步数被 delta 上限钳制。
 * 仅用于开发期验收，不参与构建。
 *
 * 用法：
 *   node scripts/smoke-throttle.ts [--url http://127.0.0.1:5173/] [--rate 6] [--wait 4000]
 *
 * 判定：降速期间从 dev-only 快照 `window.__app.devSnapshot().frame.logicSteps` 采样每帧逻辑步数，
 * 最大值应 <= 0.1s / (1/60s) = 6（P8 起 F1 调试面板已删除，改用只读快照）。
 * 环境变量：CHROME_PATH 可指定浏览器路径；SMOKE_PORT 可指定调试端口（默认 9334）。
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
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
    exceptionDetails?: { text?: string; exception?: { description?: string } };
  };
  result?: { result?: { value?: unknown } };
}

const DEFAULT_URL = 'http://127.0.0.1:5173/';
const PORT = Number(process.env.SMOKE_PORT ?? '9334');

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

function readArgs(argv: string[]): { url: string; rate: number; waitMs: number } {
  let url = DEFAULT_URL;
  let rate = 6;
  let waitMs = 4000;
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    const value = argv[i + 1];
    if (value === undefined) continue;
    if (key === '--url') url = value;
    if (key === '--rate') rate = Number(value);
    if (key === '--wait') waitMs = Number(value);
  }
  return { url, rate, waitMs };
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchJson<T>(path: string): Promise<T> {
  const res = await fetch(`http://127.0.0.1:${PORT}${path}`);
  return (await res.json()) as T;
}

async function main(): Promise<void> {
  const { url, rate, waitMs } = readArgs(process.argv.slice(2));
  const browserPath = resolveBrowserPath();
  const userDataDir = mkdtempSync(join(tmpdir(), 'throttle-profile-'));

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
    if (message.method === 'Runtime.exceptionThrown') {
      const details = message.params?.exceptionDetails;
      exceptions.push(details?.exception?.description ?? details?.text ?? 'unknown exception');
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

  await new Promise<void>((resolve) => {
    ws.addEventListener('open', () => {
      resolve();
    });
  });
  await send('Page.enable');
  await send('Runtime.enable');

  await send('Page.navigate', { url });
  await sleep(2000);
  for (let i = 0; i < 60; i += 1) {
    const ready = await evaluate(
      `(() => { const el = document.querySelector('.loading-screen'); return !!el && el.hidden && !!window.__app?.devSnapshot; })()`,
    );
    if (ready === true) break;
    await sleep(200);
  }

  // 采样降速期间每一帧的逻辑步数
  await evaluate(`
    window.__maxSteps = 0;
    window.__samples = 0;
    (function sample() {
      const steps = window.__app?.devSnapshot?.()?.frame?.logicSteps;
      if (typeof steps === 'number') {
        window.__maxSteps = Math.max(window.__maxSteps, steps);
        window.__samples += 1;
      }
      requestAnimationFrame(sample);
    })();
  `);

  await send('Emulation.setCPUThrottlingRate', { rate });
  await sleep(waitMs);
  const throttled = (await evaluate(
    `({ maxSteps: window.__maxSteps, samples: window.__samples, snapshot: window.__app?.devSnapshot?.() ?? null })`,
  )) as { maxSteps: number; samples: number; snapshot: unknown };

  await send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await sleep(1500);
  const recovered = await evaluate(`window.__app?.devSnapshot?.() ?? null`);

  console.log(JSON.stringify({ url, rate, throttled, recovered, exceptions }, null, 2));

  ws.close();
  browser.kill();
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});

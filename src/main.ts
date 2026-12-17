import './ui/styles/base.css';
import './ui/styles/hud.css';
import './ui/styles/screens.css';
import { App } from './app/App';
import { TEXTS } from './ui/texts';

function isWebGL2Supported(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return canvas.getContext('webgl2') !== null;
  } catch {
    return false;
  }
}

/** WebGL2 不可用时的提示页（失败兜底） */
function showUnsupported(uiRoot: HTMLElement): void {
  const box = document.createElement('div');
  box.className = 'screen unsupported-screen';

  const title = document.createElement('h1');
  title.textContent = TEXTS.unsupported.title;

  const body = document.createElement('p');
  body.textContent = TEXTS.unsupported.body;

  box.append(title, body);
  uiRoot.appendChild(box);
}

function bootstrap(): void {
  const appRoot = document.getElementById('app');
  const uiRoot = document.getElementById('ui-root');
  if (appRoot === null || uiRoot === null) {
    throw new Error('缺少 #app 或 #ui-root 容器');
  }

  // 开发期可用 ?forceNoWebGL2=1 验证兜底提示页
  const params = new URLSearchParams(window.location.search);
  const forceNoWebGL2 = import.meta.env.DEV && params.get('forceNoWebGL2') === '1';

  if (forceNoWebGL2 || !isWebGL2Supported()) {
    showUnsupported(uiRoot);
    return;
  }

  try {
    new App(appRoot, uiRoot).start();
  } catch (error) {
    // WebGL2 探测通过但上下文创建失败（GPU 黑名单、上下文耗尽等）：复用兜底提示页
    console.error('渲染器初始化失败', error);
    showUnsupported(uiRoot);
  }
}

bootstrap();

import { Hud } from './Hud';
import { LoadingScreen } from './screens/Loading';
import { PauseScreen } from './screens/Pause';
import { ResultsScreen, type ResultsReason } from './screens/Results';

/**
 * DOM 覆盖层根节点：管理各界面（加载 / 主菜单 / 外观 / 设置 / 暂停 / 结算）与 HUD。
 * P1 只有加载页；P2 加入最小版 HUD 与 Esc 暂停提示；P3 加入临时结算；其余界面在 P7 接入。
 */
export class UIRoot {
  public readonly hud: Hud;
  private readonly loading: LoadingScreen;
  private readonly pause: PauseScreen;
  private readonly results: ResultsScreen;

  constructor(private readonly root: HTMLElement) {
    // 挂载顺序即层叠顺序：HUD → 暂停 → 结算 → 加载页；加载期间加载页遮住下面三层
    this.hud = new Hud(root);
    this.pause = new PauseScreen(root);
    this.results = new ResultsScreen(root);
    this.loading = new LoadingScreen(root);
  }

  get element(): HTMLElement {
    return this.root;
  }

  showLoading(): void {
    this.loading.show();
  }

  hideLoading(): void {
    this.loading.hide();
  }

  showPause(): void {
    this.pause.show();
  }

  hidePause(): void {
    this.pause.hide();
  }

  showResults(distance: number, reason: ResultsReason): void {
    this.results.show(distance, reason);
  }

  hideResults(): void {
    this.results.hide();
  }
}

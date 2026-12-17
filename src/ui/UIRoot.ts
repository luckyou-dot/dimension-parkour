import { Hud } from './Hud';
import { AppearanceScreen, type AppearanceSnapshot } from './screens/Appearance';
import { HowtoScreen } from './screens/HowTo';
import { LoadingScreen } from './screens/Loading';
import { MenuScreen, type MenuSnapshot } from './screens/Menu';
import { PauseScreen } from './screens/Pause';
import { ResultsScreen, type ResultsSnapshot } from './screens/Results';
import { SettingsScreen, type SettingsSnapshot } from './screens/Settings';
import type { UIActions } from './uiKit';

/**
 * DOM 覆盖层根节点：管理各界面（加载 / 主菜单 / 外观 / 说明 / 设置 / 暂停 / 结算）与 HUD。
 * 挂载顺序即层叠顺序：HUD 在最底，覆盖页（设置 / 说明）在最上。
 * 显隐由 App 按 StateMachine 的状态驱动（show* / hide*）。
 */
export class UIRoot {
  public readonly hud: Hud;
  private readonly menu: MenuScreen;
  private readonly appearance: AppearanceScreen;
  private readonly howto: HowtoScreen;
  private readonly settings: SettingsScreen;
  private readonly pause: PauseScreen;
  private readonly results: ResultsScreen;
  private readonly loading: LoadingScreen;

  constructor(root: HTMLElement, actions: UIActions) {
    this.hud = new Hud(root);
    this.menu = new MenuScreen(root, actions);
    this.pause = new PauseScreen(root, actions);
    this.results = new ResultsScreen(root, actions);
    this.appearance = new AppearanceScreen(root, actions);
    this.howto = new HowtoScreen(root, actions);
    this.settings = new SettingsScreen(root, actions);
    this.loading = new LoadingScreen(root);
  }

  // ---------- 加载页 ----------
  showLoading(): void {
    this.loading.show();
  }
  hideLoading(): void {
    this.loading.hide();
  }

  // ---------- 主菜单 ----------
  showMenu(snapshot: MenuSnapshot): void {
    this.menu.update(snapshot);
    this.menu.show();
  }
  hideMenu(): void {
    this.menu.hide();
  }

  // ---------- 外观选择 ----------
  showAppearance(snapshot: AppearanceSnapshot): void {
    this.appearance.update(snapshot);
    this.appearance.show();
  }
  updateAppearance(snapshot: AppearanceSnapshot): void {
    this.appearance.update(snapshot);
  }
  hideAppearance(): void {
    this.appearance.hide();
  }

  // ---------- 操作说明 ----------
  showHowto(): void {
    this.howto.show();
  }
  hideHowto(): void {
    this.howto.hide();
  }

  // ---------- 设置 ----------
  showSettings(snapshot: SettingsSnapshot): void {
    this.settings.update(snapshot);
    this.settings.show();
  }
  hideSettings(): void {
    this.settings.hide();
  }

  // ---------- 暂停 ----------
  showPause(): void {
    this.pause.show();
  }
  hidePause(): void {
    this.pause.hide();
  }

  // ---------- 结算 ----------
  showResults(snapshot: ResultsSnapshot): void {
    this.results.show(snapshot);
  }
  hideResults(): void {
    this.results.hide();
  }

  /** 隐藏全部界面（进入游戏时，加载页除外） */
  hideOverlays(): void {
    this.menu.hide();
    this.appearance.hide();
    this.howto.hide();
    this.settings.hide();
    this.pause.hide();
    this.results.hide();
  }
}

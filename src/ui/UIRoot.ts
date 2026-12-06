import { LoadingScreen } from './screens/Loading';

/**
 * DOM 覆盖层根节点：管理各界面（加载 / 主菜单 / 外观 / 设置 / 暂停 / 结算）与 HUD。
 * P1 只有加载页；其余界面在 P7 接入。
 */
export class UIRoot {
  private readonly loading: LoadingScreen;

  constructor(private readonly root: HTMLElement) {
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
}

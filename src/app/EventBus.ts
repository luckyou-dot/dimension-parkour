/**
 * 类型化事件总线：玩法层只发事件，表现层（render / ui / audio）订阅。
 * 事件名与载荷在 GameEventMap 中集中声明，后续阶段在此追加。
 */
import type { PlayerDeathReason } from '../gameplay/PlayerController';
import type { ProjectileKind } from '../gameplay/projectiles/ProjectileSpawner';

export interface GameEventMap {
  'app:ready': { readonly timestampMs: number };
  /** 受击：速度已降到 Stumble 的保持值 */
  'player.stumble': { readonly speed: number };
  /** 失败：距离已冻结，App 在 resultsDelay 后显示结算 */
  'player.death': { readonly distance: number; readonly reason: PlayerDeathReason };
  /** 维度切换预警（提前 1.5s）：mode 为即将切换到的模式 */
  'dimension.warn': { readonly mode: '2d' | '3d' };
  /** 维度过渡开始（两段式：转镜 + 登场） */
  'dimension.switch': { readonly mode: '2d' | '3d' };
  /** 拾取金币 / 星星 / 宝石 / 护盾 / 磁铁：score 为拾取后的总分，multiplier 为拾取后的倍率 */
  'pickup.collected': {
    readonly kind: 'coin' | 'star' | 'gem' | 'shield' | 'magnet';
    readonly score: number;
    readonly multiplier: number;
  };
  /** 护盾挡下致命一击并破碎（第二十四批） */
  'player.shieldBreak': { readonly distance: number };
  /** 飞行物生成（预警开始）：lane 为生成车道（2D 下恒为中道） */
  'projectile.spawned': { readonly kind: ProjectileKind; readonly lane: number };
}

type Handler<TPayload> = (payload: TPayload) => void;
/** 存储用的擦除类型：任何 Handler<T> 都可赋值给它 */
type AnyHandler = (...args: never[]) => void;

export class EventBus<TEventMap extends object> {
  private readonly handlers = new Map<keyof TEventMap, Set<AnyHandler>>();

  /** 订阅事件，返回取消订阅函数 */
  on<TKey extends keyof TEventMap>(type: TKey, handler: Handler<TEventMap[TKey]>): () => void {
    const existing = this.handlers.get(type);
    const set = existing ?? new Set<AnyHandler>();
    if (existing === undefined) {
      this.handlers.set(type, set);
    }
    set.add(handler);
    return () => {
      set.delete(handler);
    };
  }

  emit<TKey extends keyof TEventMap>(type: TKey, payload: TEventMap[TKey]): void {
    const set = this.handlers.get(type);
    if (set === undefined) return;
    for (const handler of set) {
      (handler as Handler<TEventMap[TKey]>)(payload);
    }
  }

  clear(): void {
    this.handlers.clear();
  }
}

export type GameEventBus = EventBus<GameEventMap>;

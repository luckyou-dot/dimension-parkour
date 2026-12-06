/**
 * 类型化事件总线：玩法层只发事件，表现层（render / ui / audio）订阅。
 * 事件名与载荷在 GameEventMap 中集中声明，后续阶段在此追加。
 */
export interface GameEventMap {
  'app:ready': { readonly timestampMs: number };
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

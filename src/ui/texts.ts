/** 全部界面文案（中文）。代码标识符保持英文。 */
export const TEXTS = {
  app: {
    title: '折界跑酷',
    subtitle: 'Dimension Dash',
  },
  loading: {
    hint: '加载中…',
  },
  hud: {
    distance: '距离',
    speed: '速度',
    lane: '车道',
    lanes: ['左', '中', '右'],
    units: {
      meter: 'm',
      speed: 'm/s',
    },
    hint: 'W 跳跃 · S 滑铲 · A / D 变道',
  },
  pause: {
    title: '已暂停',
    hint: '按 Esc 继续',
  },
  results: {
    title: '本轮失败',
    reasons: {
      fall: '坠入虚空',
      leftBehind: '被甩出画面',
      hitObstacle: '撞上障碍',
      secondHit: '连续受击',
    },
    distanceLabel: '距离 ',
    hint: '按 R 重新开始',
  },
  unsupported: {
    title: '无法启动',
    body: '当前浏览器不支持 WebGL2，请使用最新版 Chrome 或 Edge，并确认已开启硬件加速。',
  },
} as const;

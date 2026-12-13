# chunk 数据格式（CHUNK_FORMAT）

> 《折界跑酷 / Dimension Dash》的 chunk JSON 格式、校验规则与当前清单。
> P5 第一段初稿：格式已落码并由 `validateChunk` 强制执行；正式内容在 P6 扩充。
> 管线与设计取舍见 `docs/TECH_DESIGN.md` §5.1 / §6，数值依据见 `docs/BALANCE.md`。

---

## 1. 文件位置与打包

```text
src/gameplay/chunks/data/
├─ index.ts          # 清单 CHUNK_MANIFEST（按维度分池；JSON 打包进产物）
├─ 3d/*.json         # 3D 池（可带弯道）
└─ 2d/*.json         # 2D 池（必须直线）
```

- 新增 chunk = 加一个 JSON + 在 `data/index.ts` 里 `import` 并登记到对应池。
- 文件名不参与校验（`id` 才是标识），但约定与 `id` 对应，便于定位。
- 清单在 `ChunkSpawner` 构造时校验一次：不通过的 chunk 记 `console.error` 并**跳过**，不会让整条轨道失败。
  池里没有任何 chunk 通过时，生成器回退到内置安全 chunk。

---

## 2. 字段

```json
{
  "id": "3d-s-bend-left",
  "dimension": "3d",
  "length": 36,
  "curve": { "dx": -4, "entrySlope": 0, "exitSlope": 0 },
  "obstacles": [
    { "type": "iron_frame", "lane": 1, "z": 14 },
    { "type": "guardrail", "lane": 0, "z": 24 }
  ]
}
```

| 字段        | 类型                                   | 必填 | 说明                                                                    |
| ----------- | -------------------------------------- | ---- | ----------------------------------------------------------------------- |
| `id`        | 非空字符串                             | ✓    | 唯一标识；生成器不连续重复同一个 id（池里只剩一个时才会重复）            |
| `dimension` | `"3d"` / `"2d"` / `"safe"`             | ✓    | `"safe"` 只给内置兜底 chunk 用，不进随机池                              |
| `length`    | 数值，`20–40`                          | ✓    | chunk 沿前进轴的长度（m），见 `CONFIG.chunk.minLength / maxLength`       |
| `curve`     | 对象或 `null`                          | —    | 中心线；直线段写 `null`（缺省按 `null`）                                |
| `obstacles` | 数组                                   | —    | 缺省按空数组                                                            |

### 2.1 `curve`：三次 Hermite 中心线

局部坐标 `z ∈ [0, length]`，`t = z / length`，横向偏移（相对 chunk 起点）：

```text
x(t) = dx · (3t² − 2t³) + length · (entrySlope · (t³ − 2t² + t) + exitSlope · (t³ − t²))
```

| 字段         | 含义                                            | 约束                              |
| ------------ | ----------------------------------------------- | --------------------------------- |
| `dx`         | 整段横移（m）；`x(1) = dx`                      | `|dx| ≤ 6`（`chunk.maxShift`）   |
| `entrySlope` | 入口斜率 `dx/dz`（`x'(0)`）                     | `|entrySlope| ≤ 0.2`             |
| `exitSlope`  | 出口斜率 `dx/dz`（`x'(1)`）                     | `|exitSlope| ≤ 0.2`              |

- 段内最大斜率按 `chunk.sampleStep = 2m` 采样校验，同样不得超过 `0.2`（约 11.3°）。
- **衔接**：生成器只挑 `entrySlope` 等于上一段 `exitSlope` 的 chunk，保证边界处 C1 连续。
  池里没有匹配项时插入内置衔接 chunk 回到直线。
- **`2d` / `safe` chunk 必须直线**（`curve` 为 `null`，或 `dx / entrySlope / exitSlope` 全为 0）。
- **换维切点必须落在出口斜率为 0 的边界**；候选边界出口带斜率时，生成器先补一段衔接 chunk。

### 2.2 `obstacles[]`

| 字段    | 类型                             | 必填 | 说明                                                       |
| ------- | -------------------------------- | ---- | ---------------------------------------------------------- |
| `type`  | 障碍类型（见下表）               | ✓    | 未知类型直接报错                                           |
| `lane`  | `0–2` 的整数或 `null`            | —    | `0 / 1 / 2` 对应 `laneCenters = [+2.5, 0, −2.5]`；`null` = 横跨整条赛道 |
| `z`     | 数值                             | ✓    | 障碍**中心**相对 chunk 起点的距离（m）                     |
| `depth` | 正数，≤ `chunk.maxObstacleDepth`(12) | —    | 沿 z 的厚度；缺省取 `CONFIG.obstacle.depth[type]`          |

| `type`        | 默认 `depth` | `lane`     | 碰撞语义（`obstacleGeometry`）                                     |
| ------------- | ------------ | ---------- | ------------------------------------------------------------------ |
| `low_bar`     | 0.8          | 必须 `null` | `world` 实体 + `lethal`：撞上即失败，只能滑铲通过                 |
| `pillar`      | 1            | 0–2        | `world` 实体 + `hazard`：接触即失败（「被甩出画面」）              |
| `iron_frame`  | 0.18         | 0–2        | `hazard`：接触触发 Stumble，不阻挡                                 |
| `guardrail`   | 0.14         | 0–2        | `hazard`：接触触发 Stumble，不阻挡                                 |
| `gap`         | 3            | 必须 `null` | 没有碰撞盒，表现为 `groundHeightAt` 的地面缺口：掉下去即失败       |

2D 下所有车道障碍在 x 上投影到中央车道宽（`projectBox2d`），碰撞与显示共用同一份投影；
全宽障碍保持原样。

---

## 3. 校验规则（`validateChunk`）

失败时返回带来源与字段路径的错误列表（如 `3d/foo.json: obstacles[2].type 未知障碍类型 "saw"`）。

1. **结构**：根节点、每个障碍必须是对象；`obstacles` 必须是数组。
2. **取值范围**：`id` 非空；`dimension ∈ {3d, 2d, safe}`；`length ∈ [20, 40]`；
   `lane ∈ {null, 0, 1, 2}`；`depth ∈ (0, 12]`；`z` 为有限数值。
3. **类型组合**：`low_bar` / `gap` 的 `lane` 必须为 `null`；`safe` 不能带障碍。
4. **中心线**：三个字段必须是有限数值；`|dx| ≤ 6`；入口 / 出口斜率与段内采样斜率 `≤ 0.2`；
   非 `3d` chunk 必须直线。
5. **出入口净空**：障碍近端 `z − depth/2 ≥ 3`（`entryClearance`），
   远端 `z + depth/2 ≤ length − 1.5`（`exitClearance`）。衔接处不放障碍，保证地面连续与换 chunk 后的反应时间。
6. **路线可通行**（相邻障碍之间的净距 = 后一个近端 − 前一个远端）：
   - 通过动作为「跳」的障碍（`pillar / iron_frame / guardrail / gap`）之后需要 `clearanceAfterJump = 8m`；
   - 通过动作为「滑」的障碍（`low_bar`）之后需要 `clearanceAfterSlide = 6.5m`；
   - `3d`：三条车道中**至少一条**的路线可通行（可借变道换道）；
   - `2d`：投影后的中道路线必须可通行（跳 / 滑组合不能必死）。

---

## 4. 内置 chunk（`SafeChunks.ts`，不进随机池）

| 函数                              | 用途                                                                                 |
| --------------------------------- | ------------------------------------------------------------------------------------ |
| `safeChunkDefinition(id, length)` | 直线、无障碍。起点（`start`，40m）、清单全部校验失败时的回退、`?track=debug` 空轨（20m） |
| `connectorDefinition(entrySlope)` | 回到直线的衔接段：入口斜率 = 上一段出口斜率、出口斜率 0、`dx = entrySlope × length / 2`、无障碍 |

衔接段的斜率从入口线性降到 0，全程不超过入口斜率，因此不会超上限，且与上一段在边界处 C1 连续。

---

## 5. 当前占位清单（P5 第一段，14 个）

**3d（9）**：`straight-weave` / `straight-slide` / `straight-gap` / `s-bend-right` / `s-bend-left` /
`arc-right` / `arc-left` / `drift-right` / `drift-left`
（直线、S 弯、出口带斜率的弧、斜率进出；弯道按文档上限做温和缓弯）

**2d（5）**：`hop` / `slide` / `mix` / `pillar` / `long-jump`（全部直线，障碍投影到中道）

障碍数（2026-12-13 密度提高后）：3d 每 chunk **5** 个（车道错位，chunk 内相邻障碍间距约 7m），
2d 每 chunk **4–5** 个（所有障碍投影到中道、无法错位，按 §3.6 的净距规则排到间距约 8–9m）；chunk 长度 36–40m。

这批数据只用于验证管线、C1 衔接与换维安全窗；正式内容（主题化障碍组合、拾取物、路侧元素）在 P6 扩充。

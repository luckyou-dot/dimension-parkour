# chunk 数据格式（CHUNK_FORMAT）

> 《折界跑酷 / Dimension Dash》的 chunk JSON 格式、校验规则与当前清单。
> P6 第一段：12 类障碍 + 第二十三批新增可选高台 `high_platform`（共 13 类）的字段、判定语义与 2D / 3D 解法定稿；格式由 `validateChunk` 强制执行，
> 「有没有无伤路线」由 `ChunkSolver` 的无头求解验证（单测对清单逐个求解）。
> P6 第三段：JSON 是创作内容（authored）；生成器在创建运行时实例前会按主题改写两个参数、按难度阶段取变体并用滑窗兜底（§7），不改判定类型。
> 管线与设计取舍见 `docs/TECH_DESIGN.md` §4 / §5，数值依据见 `docs/BALANCE.md`。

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
- 清单在 `ChunkSpawner` 构造时做**规则校验**：不通过的 chunk 记 `console.error` 并**跳过**，不会让整条轨道失败。
  池里没有任何 chunk 通过时，生成器回退到内置安全 chunk。
- 无头求解（`verifyChunk`）不在运行时做（23 个 chunk 约 1.5s），由 `tests/unit/gameplay/chunkSolver.test.ts`
  与 `tests/unit/gameplay/obstacles.test.ts` 对清单逐个验证。

---

## 2. 字段

```json
{
  "id": "3d-s-bend-left",
  "dimension": "3d",
  "length": 36,
  "curve": { "dx": -4, "entrySlope": 0, "exitSlope": 0 },
  "obstacles": [
    { "type": "pillar", "lane": 2, "z": 5 },
    { "type": "laser_gate", "lane": 0, "z": 19, "period": 2.4 }
  ]
}
```

| 字段        | 类型                                   | 必填 | 说明                                                                    |
| ----------- | -------------------------------------- | ---- | ----------------------------------------------------------------------- |
| `id`        | 非空字符串                             | ✓    | 唯一标识；生成器不连续重复同一个 id（池里只剩一个时才会重复）            |
| `dimension` | `"3d"` / `"2d"` / `"safe"`             | ✓    | `"safe"` 只给内置兜底 chunk 用，不进随机池                              |
| `length`    | 数值，`20–40`                          | ✓    | chunk 沿前进轴的长度（m），见 `CONFIG.chunk.minLength / maxLength`       |
| `curve`     | 对象或 `null`                          | —    | 中心线；直线段写 `null`（缺省按 `null`）                                |
| `obstacles` | 数组                                   | —    | 缺省按空数组；最多 64 个                                                |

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

### 2.2 `obstacles[]` 通用字段

| 字段    | 类型                             | 必填 | 说明                                                       |
| ------- | -------------------------------- | ---- | ---------------------------------------------------------- |
| `type`  | 障碍类型（见 §2.3）              | ✓    | 未知类型直接报错                                           |
| `lane`  | `0–2` 的整数或 `null`            | 见下 | `0 / 1 / 2` 对应 `laneCenters = [+2.5, 0, −2.5]`；`null` = 横跨整条赛道 |
| `z`     | 数值                             | ✓    | 障碍**中心**相对 chunk 起点的距离（m）                     |
| `depth` | 正数，≤ `chunk.maxObstacleDepth`(12) | —    | 沿 z 的厚度；缺省取 `CONFIG.obstacle.depth[type]`          |
| `stage` | `0–3` 的整数                     | —    | 最早出现的难度阶段（P6 第三段，缺省 0）；见 §7              |

`lane` 的约束按类型分三种（`ObstacleDefinition.laneMode`）：

- **必须 `null`**：`low_bar` / `gap` / `crumble`（横跨整条赛道）；
- **必须指定车道**：`pillar` / `iron_frame` / `guardrail` / `saw` / `moving_block` / `high_platform`；
- **可全宽可占道**：`spike` / `laser_gate` / `phase_wall` / `jump_pad`。

类型专属字段（`variant` / `phase` / `period` / `onRatio` / `phaseOffset` / `pivotHeight` / `armLength` /
`amplitudeDeg` / `bladeRadius` / `laneTo`）只允许出现在认识它的类型上，写错字段名会报错
（`obstacles[i].xxx 不是 <type> 的字段`）。

### 2.3 类型表：判定语义、专属字段与 2D / 3D 解法

碰撞层语义：`world` = 实体阻挡，`hazard` = 碰到触发 Stumble（减速，不阻挡），`lethal` = 撞上直接失败，
`trigger` = 触发区域（弹跳板），`phase2d` / `phase3d` = 只在对应维度激活的实体。
「撞上即失败」= 实体 + hazard：同一步里既被实体挡住又接触 hazard，结算为「被甩出画面」。

| `type`         | 默认 `depth` | 判定体（`obstacleGeometry` / `obstacles/*`）                         | 专属字段（缺省）                                             | 2D 解法（投影到中道，只能跳 / 滑）              | 3D 解法                                   |
| -------------- | ------------ | --------------------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------- | ----------------------------------------- |
| `low_bar`      | 0.8          | `world` + `lethal`，y ∈ [1.0, 1.35]：撞上即失败                      | —                                                            | 滑铲（整体高于梁顶的干净跳过也可以）            | 滑铲 / 跳过                                |
| `pillar`       | 1            | `world` + `hazard`：接触即失败                                        | `variant: short \| tall`（short；高 1.2 / 4.5m）             | 矮柱跳过；**高柱禁止出现在 2d chunk**            | 矮柱跳过；高柱只能变道                    |
| `iron_frame`   | 0.18         | `hazard`：Stumble                                                     | —                                                            | 跳过                                              | 跳过 / 变道                               |
| `guardrail`    | 0.14         | `hazard`：Stumble，y ∈ [0.55, 0.71]                                   | —                                                            | 跳过                                              | 跳过 / 变道                               |
| `gap`          | 3            | 没有盒，地面缺口：掉下去即失败；`depth ≤ 7.5`（单跳余量）             | —                                                            | 跳过                                              | 跳过                                      |
| `spike`        | 0.6          | `hazard`：Stumble，高 0.45m                                           | —                                                            | 跳过                                              | 跳过 / 变道                               |
| `laser_gate`   | 0.2          | `hazard`：Stumble，光束 y ∈ [1.0, 1.2]；熄灭时没有盒                 | `period`（常亮）、`onRatio`（0.5）、`phaseOffset`（0）        | 滑铲；周期激光熄灭时直接跑过                    | 滑铲 / 变道 / 等熄灭                      |
| `saw`          | 0.7          | `hazard`：Stumble；锯片在 Z-Y 平面摆动，判定盒跟随锯片                | `pivotHeight` 4.2、`armLength` 3.2、`amplitudeDeg` 45、`period` 2.4、`bladeRadius` 0.35、`phaseOffset` 0 | **等锯片摆到左右高点时滑铲通过**（站姿任何时刻都过不去；二段跳越过是兜底） | 变道离开它所在的车道；或看节奏滑铲 |
| `crumble`      | 7.5          | 没有盒，条件地面：踩上 0.6s 后坠落，3s 后恢复；`depth ∈ [7.2, 7.8]`   | —                                                            | 踩上后立刻起跳（单跳约 8.4m）                    | 踩上后立刻起跳                            |
| `phase_wall`   | 0.4          | `phase2d` / `phase3d` + `hazard`：撞上即失败                          | `variant: lower \| upper`（lower）、`phase`（**必填**，须与 chunk 维度一致） | 下带（0–1.1m）跳过；上带（1.1–3.5m）滑铲 | 跳过 / 滑铲；只占 1–2 条车道时变道绕开 |
| `jump_pad`     | 1.4          | `trigger`：踩上后固定弹到 4m                                          | —                                                            | 自动弹起（不是障碍）                              | 自动弹起                                  |
| `moving_block` | 1            | `world` + `hazard`：撞上即失败；在 `lane` ↔ `laneTo` 之间横移         | `variant: low \| high`（low）、`period` 2.4、`phaseOffset` 0、`laneTo`（往中道；中道往 0 号道） | low 跳过；high（下沿 1.1m）滑铲；投影后恒在中道、始终会撞上 | 跳 / 滑；或预判它当前所在车道变道绕开 |
| `high_platform` | 16（由 `depth` 指定，14–18） | **单向支撑**：不推任何实体盒（`boxes: []`），只推 `platformTops` 支撑面（顶面 y = **2.0m**，板厚 0.2m 仅表现，底面 1.8m） | `depth`（必填或取缺省 16，整数 14–18，台长） | **单跳**（脚底最高约 2.204m）即可落上台面小跑一段（14–18m 约 1.3–1.6s），从末端跑出落回地面；不跳从台面下方直接跑过；2D 随机投放（每 2D chunk 50%） | 3D 只落在 `lane` 指定的那一条车道上（其它车道从下方 / 旁边通过）；清单里 `straight-weave` 中道 / `straight-slide` 中道 / `straight-saw` 右道各一个 14m 高台，其余 3D chunk 还会随机投放 |

说明：

- `high_platform` 是**可选地形**：`passAction = 'none'`，不参与校验器的相邻净距配对，也不计入难度导演的密度滑窗与抽稀；不站在台面上也能正常通过，因此不会形成必死组合。支撑查询按「不高于脚底 + 0.05m 容差」取最高面（多层支撑面）：站在台面上走到末端或边缘外，支撑面低于脚底超过 0.05m 即进入下落（保留土狼时间）；跳跃下落时脚底穿过 2.0m 即被台面接住。2D 投影到中道宽 2.5m（x ∈ [-1.25, 1.25]），3D 下只有指定车道的 x 范围内有支撑。台面上沿前进方向排一列金币，站在台面上即可吃到；稀有道具不再放在台面 / 金币直线上，而是独立出现在单独位置（见 §6）。

- 2D 下所有车道障碍在 x 上投影到中央车道宽（`projectBox2d`），碰撞与显示共用同一份投影；全宽障碍保持原样。
- 切点之后 2D 段的障碍，在 3D 视图里也一律居中显示（不按车道、移动块不横移）：3D 里看到的就是切到 2D 后要面对的样子。
- `saw` 的判定盒是锯片圆盘的内接正方形（z 半宽 = 半径 / √2，y 取圆盘全高），与圆盘的误差 ≤ 2cm。
- `phase_wall` 的相位必须与 chunk 维度一致：玩家在一个 chunk 里始终处于该维度，异相位的墙只会是永远穿得过的幻影。
- `jump_pad` 之后的要求：飞行区与落地点之后 `jumpPad.landingClearance`（4m）内不能有障碍；
  坑（`gap` / `crumble`）可以飞过去，但落地点附近不能是坑。

---

## 3. 校验规则（`validateChunk`）

失败时返回带来源与字段路径的错误列表（如 `3d/foo.json: obstacles[2].type 未知障碍类型 "saw"`）。

1. **结构**：根节点、每个障碍必须是对象；`obstacles` 必须是数组；最多 64 个。
2. **取值范围**：`id` 非空；`dimension ∈ {3d, 2d, safe}`；`length ∈ [20, 40]`；
   `lane` 按 §2.2 的三种约束；`depth ∈ (0, 12]`；`z` 为有限数值；类型专属字段只允许出现在认识它的类型上。
3. **类型专属**：
   - `gap`：`depth ≤ 7.5`；`crumble`：`depth ∈ [7.2, 7.8]`；`high_platform`：`depth` 必须是 14–18 的整数（缺省 16；第二十五批加长，校验器对高台允许超过普通障碍 12m 厚度上限）；
   - `pillar`：`tall` 禁止出现在 2d chunk；
   - `phase_wall`：`phase` 必填且与 chunk 维度一致；
   - `saw`：几何自洽——最低点 ≥ 0.3m（不扫地面）、高点下沿 ≤ 1.7m（站立过不去）且 ≥ 1.2m（滑铲过得去）、
     最高点 ≤ 二段跳高度 − 0.5m（兜底解法成立）；`pivotHeight ≤ 5.5`（不进入 2D 侧视速度线的高度带）；
   - `moving_block`：`laneTo ≠ lane`；周期类字段 `period ∈ [1, 6]`、`onRatio ∈ [0.1, 0.9]`、`phaseOffset ∈ [0, 1]`。
4. **中心线**：三个字段必须是有限数值；`|dx| ≤ 6`；入口 / 出口斜率与段内采样斜率 `≤ 0.2`；非 `3d` chunk 必须直线。
5. **出入口净空**：障碍近端 `z − 占位半长 ≥ 3`（`entryClearance`），远端 `z + 占位半长 ≤ length − 1.5`（`exitClearance`）。
   占位半长 = 厚度 / 2，摆锤锯另加摆动幅度。衔接处不放障碍，保证地面连续与换 chunk 后的反应时间。
6. **路线可通行**（相邻障碍之间的净距 = 后一个近端 − 前一个远端）：
   - 通过动作为「跳」的障碍（`pillar / iron_frame / guardrail / gap / spike / crumble / phase_wall lower / moving_block low`）之后需要 `clearanceAfterJump = 8m`；
   - 通过动作为「滑」的障碍（`low_bar / laser_gate / saw / phase_wall upper / moving_block high`）之后需要 `clearanceAfterSlide = 6.5m`；
   - `jump_pad` 之后按 §2.3 的落地区规则；
   - `high_platform`（`passAction = 'none'`）不参与净距配对，也不更新前一个障碍的远端；
   - `3d`：三条车道中**至少一条**的路线可通行（可借变道换道；`moving_block` 同时占用 `lane` 与 `laneTo`）；
   - `2d`：投影后的中道路线必须可通行（跳 / 滑组合不能必死）。

规则层只保证参数、几何与反应净距；**无伤路线的存在性**由 `ChunkSolver` 验证（§5）。

---

## 4. 内置 chunk（`SafeChunks.ts`，不进随机池）

| 函数                              | 用途                                                                                 |
| --------------------------------- | ------------------------------------------------------------------------------------ |
| `safeChunkDefinition(id, length)` | 直线、无障碍。起点（`start`，40m）、清单全部校验失败时的回退、换维进场段（`switch-approach`，6.6m，由 `ChunkSpawner` 构造） |
| `connectorDefinition(entrySlope)` | 回到直线的衔接段：入口斜率 = 上一段出口斜率、出口斜率 0、`dx = entrySlope × length / 2`、无障碍 |
| `breatherDefinition()`            | 喘息段（`breather`，35m）：直线、无障碍；每 500m 段的中点（250 / 750 / 1250m…）之后放一段 |

衔接段的斜率从入口线性降到 0，全程不超过入口斜率，因此不会超上限，且与上一段在边界处 C1 连续。

---

## 5. 无头求解（`ChunkSolver.ts`）

- `solveChunk(definition, { entry, entryTime })`：在给定「进入状态 + 周期相位」下搜索一条**无伤**动作序列
  （`none / jump / slide / left / right`，按 1/60s 逻辑步）。障碍的碰撞盒与动态行为直接复用运行时实例，
  求解器只重写玩家的运动学（与 `PlayerController` 同一套积分与判定顺序）。
- `verifyChunk(definition)`：所有进入车道 × 进入状态（落地 / 跳到一半 / 滑到一半）× 三个周期相位都必须有解。
  进入状态取「落地 + 4 档腾空 + 3 档滑铲」：上一个 chunk 的最后一个障碍会让人跳着或滑着越过边界。
- `replayPlan(definition, lane, plan, entryTime)`：把求解出的动作序列交给真实的 `PlayerController` + `ChunkWorld` 回放，
  作为第二重验证（单测断言回放无受击、无失败）。
- 周期障碍（激光 / 摆锤 / 移动块）本身都有与相位无关的解法（滑铲 / 二段跳 / 跳或滑）；
  求解器验证的是它们与前后障碍的**组合**在各个相位下仍然成立。
- 已知边界：求解器不建模跳跃缓冲（0.15s）与保护期；跨 chunk 的连续两个障碍由出入口净空（出口 1.5m + 入口 3m）
  与「跳着 / 滑着进入」的进入状态共同覆盖。

---

## 6. 当前清单（P6 第一段，23 个）

**3d（15）**：`straight-weave`（含高柱）/ `straight-slide` / `straight-gap` / `straight-laser` / `straight-saw` /
`straight-crumble` / `straight-phase` / `straight-moving` / `straight-pad` / `s-bend-right` / `s-bend-left` /
`arc-right` / `arc-left` / `drift-right` / `drift-left`

**2d（8）**：`hop` / `slide` / `mix` / `saw` / `crumble` / `phase` / `pad` / `moving`

障碍数按阶段阶梯（P6 第三段）：3d 每 chunk 3 / 5 / 7 / 8 个，2d 每 chunk 3 / 4 / 4–5 / 5 个（`stage` 标签，缺省 0）；
chunk 长度 36–40m。两个池覆盖全部 12 类基础障碍（高柱只在 3D），另有 2026-12-20 第二十三批新增的可选高台 `high_platform`：
- **3D 清单**（3 个 chunk，分别落在不同车道，第二十五批加长到 14m）：`straight-weave` lane 1 z 20 depth 14 stage 0、`straight-slide` lane 1 z 21 depth 14 stage 1、`straight-saw` lane 2 z 12.5 depth 14 stage 1；第三十一批让三个高台落地走廊留足 2m（`straight-weave` spike z 33→35.5、`straight-slide` spike z 34→36.5、`straight-saw` 高台 z 13→12.5）；
- **3D 随机投放（第二十四批，第二十五批扩展扫描，第三十一批加强下落走廊安全）**：`ChunkSpawner.maybeAddPlatform3d` 用独立随机流 `platform3dRng` 对 3D chunk 追加高台——清单已有高台则沿用；否则**首个可放置的 3D chunk 必定投放**（优先中道 lane 1），之后每个 3D chunk 按 `highPlatform.spawnChance3d`（0.6）掷一次，随机落单条车道（0/1/2）、长度 14–18m 整数（长度与车道都随机打乱探测顺序）；对每个长度在合法中心区间内按 0.5m 步进**全区间扫描**，跳过含 `jump_pad` 的 chunk；所选车道内平台占位区间不能压到任何同车道 / 全宽障碍；落地点（末端 + `fallDistance(2.0)` ≈ +4.02m）前后 `landingClearance`（**2.0m**）内无障碍；平台末端到落地窗前按自由落体公式检查障碍顶部不得高于当时脚底高度（由 `obstacleTopHeight` 计算，防止 1.7m 细铁架等轻障碍藏在平台下把落下的玩家阴到）；末端留出换维进场余量；在所有合法位置中随机取一个。高台不占难度密度、不被抽稀，只按 `stage` 门楣放出（程序化投放 stage 0）。
- **2D 不写进 JSON**：由 `ChunkSpawner.maybeAddPlatform2d` 在每次选中 2D chunk 时随机投放（独立随机流 `platformRng`，不影响主干选池与换维序列）——每个 2D chunk 按 `highPlatform.spawnChance2d`（0.5）掷一次；长度 14–18m 与位置 0.5m 步进全部候选扫描后，挑「需要清掉的障碍最少」的那批随机取点；**第三十一批**：清掉与平台占位 `[start−0.3, end+0.3]` 或下落走廊 `[end−0.3, landing + landingClearance]`（`landing = end + fallDistance(2.0)`，`landingClearance = 2.0m`）重叠的所有障碍，避免高台与障碍叠放、或落下后被藏在下面的轻障碍阴到；跳过含 `jump_pad` / 已有高台的 chunk；末端留出换维进场余量（`computeSwitchApproachLength()` + `exitClearance`）；同一种子可重放。
- **稀有道具（第二十五批；第二十九批 3D 保底 + 专属车道；第三十一批运行种子）**：`PickupManager.generatePickups` 每个 chunk 按 `pickups.specialChance`（0.3）掷一次，按权重（宝石 0.40 / 护盾 0.28 / 磁铁 0.32）选一种，单独放在 `specialHeight = 1.15m`，不替换金币 / 高台台面金币；3D 按（车道内现有拾取物数量升序，并列优先中道）选一条无 `high_platform` 的**专属道具车道**，清空该车道本 chunk 的其它拾取物后把道具单独放上去（独占整条车道）；`generatePickups(chunk, { forceSpecial, seed })` 把每局运行种子混入 chunk 序号播种（`PickupManager.reset(seed)`），同种子可复现、不同局随机；`PickupManager.sync` 另加 3D 保底：本局**首个 3D chunk 必出**，之后最多连续 3 个 3D chunk 无道具（第 4 个强制出），`reset()` 清零；2D 单中道时放在距其它拾取物 ≥ `specialIsolation`（4m）的独立位置；磁铁只吸金币 / 星星。

---

## 7. 运行时改写（P6 第三段）

清单里的 JSON 是创作内容；`ChunkSpawner.append` 在创建运行时实例之前按 chunk 起点的距离依次做两步改写，
之后碰撞、表现、拾取物与无头求解都用改写后的定义。

1. **主题变体**（`applyThemeVariant`，2026-12-17 起只有纸雕白昼一套参数）：
   - `laser_gate` 的 `period` ×（`CONFIG.theme.variant.laserPeriod` 3.0s ÷ 2.4s）；没有 `period` 的常亮激光不变。
   - `crumble` 的 `depth`（缺省 7.5m）×（`crumbleLength` 7.2m ÷ 7.5m），钳制在 `[7.2, 7.8]`。
2. **难度阶梯与滑窗兜底**（`DifficultyDirector.thin`，按 `stageAt(startZ)`）：
   - 只放出 `stage ≤ 当前阶段` 的障碍（缺省 0）：完整 JSON 是最难的变体，阶段 s 的变体是它的子集；
   - 任意 100m 窗口内的障碍数不超过当前阶段上限（0–500m 6、500–1500m 9、1500–2500m 12、2500m 后 13 组），
     超限时按「stage 标签升序 → z 由近到远」逐个尝试保留，也就是先剔除本阶段新增的障碍。
   - 只删障碍，不改参数。

子集自动合法：删障碍不会产生新的必死组合，所以完整 chunk 只需过一次 `validateChunk` 与 `verifyChunk`。
单测对纸雕白昼主题变体（唯一主题）重新跑 `validateChunk` 与 `verifyChunk`，并对抽稀后的 chunk 跑 `verifyChunk`。

**高台在运行时改写之前注入**：`ChunkSpawner.pick` 选中 2D chunk 后先调用 `maybeAddPlatform2d`，选中 3D chunk 后调用 `maybeAddPlatform3d` 追加 `high_platform`（2D 高台完全不写进 JSON；3D 除清单 3 个手放高台外也可程序化追加），随后 `append` 仍按上面的主题变体 → 难度阶梯两步处理；`DifficultyDirector.thin` 把 `high_platform` 排除在候选 / 历史 / 抽稀之外，只按 `stage` 门楣保留（`stage ?? 0 ≤ 当前阶段`）。
数值与实测曲线见 `docs/BALANCE.md` §12。

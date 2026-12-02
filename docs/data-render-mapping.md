# ChemViz · v2.0 渲染语义 ↔ 数据构建映射表

> 口径来源：A 段本轮落地的 `src/engine/` + `src/animation/reactionTracks.ts` + `src/components/ReactionAnimator/index.tsx`。
> 本表的每一行都对着**引擎实际取值的那一句代码**写，不是对着需求文档写；
> 结论里凡是「未接线」的，都在末尾附了可复核的证据（grep 命中数 = 0）。
> 数据侧的强制手段是 `scripts/verify-reaction-data.cjs` 的 L 组判据（L1~L7），每条都有阳性对照。

## 1. 引擎分支 → 数据写法（先看这张表再写 JSON）

| # | 引擎分支 | 触发条件（代码里的真源） | 数据要怎么写 | 现在是否生效 |
|---|---|---|---|---|
| 1 | 实心共价棍 | `dashed = b.style === 'dashed' \|\| b.type === 'ionic' \|\| b.type === 'coordinate'`（[reactionTracks.ts:318](file:///D:/桌面文件/zhuanqian/chemviz/src/animation/reactionTracks.ts#L318)、[MoleculeBuilder.tsx:71](file:///D:/桌面文件/zhuanqian/chemviz/src/components/MoleculeBuilder.tsx#L71)） | 非金属—非金属：`{"type":"covalent","style":"solid"}` | ✅ 生效 |
| 2 | 虚线段（离子键/配位键） | 同上，false 分支走 `DashedSegments`（[ReactionAnimator/index.tsx:210](file:///D:/桌面文件/zhuanqian/chemviz/src/components/ReactionAnimator/index.tsx#L210)） | 金属—非金属：`{"type":"ionic","style":"dashed"}`；两端都填 `atomId` | ✅ 生效 |
| 3 | 金属光泽球 / 金属晶格 | 无 `lattice` 的金属单质走 `metallicKeysOf` 金属材质；有 `lattice` 的物种由 `ReactionAnimator` 解析预设并挂 `ReactionLatticeBlock`（[ReactionAnimator/index.tsx:297](file:///D:/桌面文件/zhuanqian/chemviz/src/components/ReactionAnimator/index.tsx#L297)） | 金属单质：`state:"s"` + `bonds:[]`；需要块状晶格时再写 `lattice:{preset,cells?,span?}` | ✅ 生效：Fe/Cu/Al 已接晶格；未写 lattice 的金属仍保留单球材质兜底 |
| 4 | 聚合特效（气泡/液滴/沉淀） | `if (!m.aggregation) return` → `kind: head.aggregation`（[reactionTracks.ts:704-734](file:///D:/桌面文件/zhuanqian/chemviz/src/animation/reactionTracks.ts#L704)） | 生成物写 `aggregation:"gas"/"liquid"/"precipitate"`，且相态必须配套：gas⇒g、liquid⇒l、precipitate⇒s | ✅ 生效 |
| 5 | 聚合特效的**颜色** | 整团取 `color: phenomenonColorOf(head.macroColor)`，而 `macroColor` 就是物种上的 `color`（[reactionTracks.ts:734](file:///D:/桌面文件/zhuanqian/chemviz/src/animation/reactionTracks.ts#L734)、[:315](file:///D:/桌面文件/zhuanqian/chemviz/src/animation/reactionTracks.ts#L315)），再 tint 粒子 / 涂给水珠材质（[aggregate.tsx:143](file:///D:/桌面文件/zhuanqian/chemviz/src/engine/aggregate.tsx#L143)、[:209](file:///D:/桌面文件/zhuanqian/chemviz/src/engine/aggregate.tsx#L209)） | **写了 aggregation 的物种，`color` 必须是教材现象词**（「蓝色」「红褐色」「无色」…），色由引擎的现象色表算；`atoms[0]` 是谁与顺序都不影响特效色 | ✅ 生效（配色链路见 §7） |
| 6 | 旁观者「背景散布」 | `buildTracks` 把 `spectator:true` 物种从主反应轨道剔除，再由 `backgroundSpectators` 复制两份写入 `:bg-` 原子/键轨道（[reactionTracks.ts:290](file:///D:/桌面文件/zhuanqian/chemviz/src/animation/reactionTracks.ts#L290)、[:783](file:///D:/桌面文件/zhuanqian/chemviz/src/animation/reactionTracks.ts#L783)） | `state:"aq"` + `spectator:true` + 正确的 `coefficient` | ✅ 生效：背景副本七帧静止、位于反应区后侧；放置搜索同时避开全部活动原子关键帧，SP1~SP12 逐帧核数量、key、碰撞、框内位置和普通轨道隔离 |
| 7 | 晶体周期点阵 | `LatticeBuilder` 接收 `LatticeSpec`；反应页由 `species.lattice.preset` 从 `LATTICE_PRESETS` 解析，`cells/span` 控制超胞与尺度（[LatticeBuilder.tsx:29](file:///D:/桌面文件/zhuanqian/chemviz/src/engine/LatticeBuilder.tsx#L29)、[lattice.ts:276](file:///D:/桌面文件/zhuanqian/chemviz/src/engine/lattice.ts#L276)） | `lattice:{preset:"fe-bcc"|"cu-fcc"|"al-fcc"|…, cells?:[n,n,n], span?:number}` | ✅ 生效：反应物晶格 35%~50% 淡出并交接单原子，生成物晶格 80%~100% 长成；/engine 实验场仍可直接用预设 |

## 2. 逐类固体的写法（对应你说的 1.1 / 1.2）

**纯固体单质**（Fe / Cu / Al / Zn / C）
```jsonc
{ "id": "cu", "coefficient": 1, "state": "s",
  "molecule": { "formula": "Cu", "atoms": [ { "id": "Cu1", "element": "Cu", "charge": 0, "oxidationState": 0 } ], "bonds": [] } }
```
→ 命中分支 3（金属光泽）。需要表现铁钉、铜片、铝块时，在物种上再加 `lattice`，例如：
```jsonc
{ "id": "fe", "coefficient": 1, "state": "s",
  "lattice": { "preset": "fe-bcc", "cells": [2, 2, 2], "span": 1 },
  "molecule": { "formula": "Fe", "atoms": [ { "id": "Fe1", "element": "Fe", "charge": 0, "oxidationState": 0 } ], "bonds": [] } }
```
C 不是金属，只会得到普通原子球；Zn 尚无与教材口径一致的内置 HCP 预设，本轮不硬套立方晶格。

**气态氧气**：双球 + 一根短棍 = 分支 1，`O1-O2 @1.208 covalent/solid`（O=O 实测 1.208 埃）✅ 现有数据已经是这个形状（`h2_o2` / `c_o2` / `ch4_o2` / `fe_o2` / `template` 五处都一致）。

**离子化合物固体（参与断键/成键演示的）**：Fe₂O₃、Al₂O₃、CaCO₃、Cu(OH)₂、Fe(OH)₃
→ 走分支 2：金属—非金属一律 `ionic/dashed`，非金属—非金属 `covalent/solid`，键长取实测值（Fe—O 2.02、Al—O 1.91、Cu—O 1.94、Ca—O 2.37、C—O 1.29）。
**注意：这类固体一旦写了键，就自动退出密堆分支**——这正是我们要的，因为密堆模板画不出「Fe—O 静电束缚被撕开」这一步。

**晶体（NaCl / Na₂SO₄）**：`lattice.ts` 里已有 `rock-salt` 预设 `aPm: 564`（= 5.64 Å，与你给的数值一致）和 `LATTICE_PRESETS`（[:276](file:///D:/桌面文件/zhuanqian/chemviz/src/engine/lattice.ts#L276)）。反应页现在通过 `species.lattice.preset` 吃这套预设表；当前没有固体 NaCl 物种，Na₂SO₄ 在 `cuso4_naoh` 里仍按复分解溶液相拆成 `na-plus-aq` + `so4-aq`（正确），因此没有为了演示晶胞而改变化学计量。

**溶液相强电解质**：拆成离子物种 + `spectator`，`aggregation` 只允许出现在生成物侧。
**氢氧化物沉淀**：`state:"s"` + `aggregation:"precipitate"` + `color` 用教材现象词。特效色只由这句现象词经现象色表算出（分支 5），
与 `atoms` 的声明顺序、与金属离子那颗排第几**都无关**——历史上那条「`atoms[0]` 必须是金属离子」的写法已经随取色位一起废掉（见 §4-④）。

## 3. 全库实测分支归属（40 个反应、187 个物种，脚本口径 = 引擎判据）

| 分支 | 数量 | 说明 |
|---|---|---|
| 固体 · bonds 空 | 27 | 金属单质、CaO、KCl、单质碳/硫等化学式单元；是否使用晶格另看 `lattice` |
| 固体 · bonds 非空 | 18 | Al₂O₃、Fe₂O₃、CaCO₃、CuO、MgO、KMnO₄ 等保留断键/成键对象 |
| 金属单质物种 | 18 | 单原子、无键、state=s 的金属；有 `lattice` 的成员再进入晶格分支 |
| 反应晶格 | 12 | Fe/Cu/Al/Na 等单原子金属的块状预设，跟随对应原子轨道七帧位置交接 |
| 聚合特效 | 35 | `gas` / `liquid` / `precipitate` 全部与生成物相态和教材现象词配套 |
| spectator | 36 | 水溶液反应两侧的 Na⁺/Cl⁻/SO₄²⁻ 等，源实例复制两份进入静态背景 |
| coordinate 配位键 | 0 | 本库没有配位化合物；硫代硫酸根的 S—S 是共价单键，不能误标成配位虚线 |

统计直接读取 40 份 `reaction_*.json`，不手写反应 id 清单；目录覆盖、分类和学段一致性由 `verify:data` 的 CAT1~CAT6 守住。

## 4. 已解决的渲染语义差异

**① `spectator` 已接入静态背景渲染。**
`buildTracks` 先剔除两侧 `spectator:true` 物种，再把反应物侧每个源实例复制两份，写入带 `:bg-` 前缀的独立原子/键轨道（[reactionTracks.ts:783](file:///D:/桌面文件/zhuanqian/chemviz/src/animation/reactionTracks.ts#L783)）。副本只乘布局缩放 `k`，七帧 `spots` 完全相同，键的 `opacity/grow` 恒为 1；放置层在多个深度、半径与缩放候选中同时满足「在框内、副本互不重叠、避开全部活动原子关键帧」（[reactionTracks.ts:290](file:///D:/桌面文件/zhuanqian/chemviz/src/animation/reactionTracks.ts#L290)）。数据侧 36 个物种的相态、计量数和两侧对称性仍由 H3/L5 锁死；SP1~SP12 共 576/576 条通过，真实浏览器拾取层也实测 14 颗 `:bg-` 离子在 10%→90% 最大位移为 0，而普通原子最大位移约 5.0。

**② 反应详情页的金属晶格已接入。**
`ReactionSpecies.lattice` 只保存 `preset/cells/span`，晶胞常数、原子半径、配位数与晶胞内容数仍由 `LATTICE_PRESETS` 单一真源给出（[lattice.ts:276](file:///D:/桌面文件/zhuanqian/chemviz/src/engine/lattice.ts#L276)）。`ReactionAnimator` 为每个实例建立 `ReactionLatticeBlock`（[ReactionAnimator/index.tsx:297](file:///D:/桌面文件/zhuanqian/chemviz/src/components/ReactionAnimator/index.tsx#L297)），晶格块跟随对应原子轨道的七帧位置：反应物侧 35%~50% 淡出并把单原子交接给断键阶段，生成物侧 80%~100% 长成晶格。`LatticeBuilder` 新增世界坐标、透明度、key 前缀与确定性组装入参（[LatticeBuilder.tsx:29](file:///D:/桌面文件/zhuanqian/chemviz/src/engine/LatticeBuilder.tsx#L29)），因此反应页不会再出现“晶格块在原点、拾取球却跟着原子飞”的错位。实测 Fe 0% 为 35 颗 BCC 原子、0%→20% 重心移动 0.4656，100% Cu 为 63 颗 FCC 原子；CaCO₃/Fe₂O₃/Al₂O₃/Cu(OH)₂/Fe(OH)₃ 等有键演示的物种仍按 §4-③ 保留 ionic/dashed。

**③ 参与键演示的离子晶体保留 `ionic/dashed`，不清空 bonds。**
`Al₂O₃`、`Fe₂O₃`、`CaCO₃`、`Cu(OH)₂`、`Fe(OH)₃` 都参与断键或成键演示：`al_fe2o3` 的 s2 步骤 `bondRefs` 引用 6 根 `fe2o3:Fe—O`，`caco3` 的 s1 断 `C—O` 与 2 根 `Ca—O`，`cuso4_naoh` 的 s3 展示「Cu²⁺ + 2OH⁻ → Cu(OH)₂↓」成键画面。清空键会让这些步骤失去对象，也看不到「离子键被破坏/形成」。**已采用口径：密堆只用于不参与键演示的块状固体；参与演示的离子晶体保留 ionic/dashed。**

**④ 聚合特效的取色位：已解决，数据不再被实现细节牵着走。**
上一轮为了让「蓝色絮状沉淀」渲成蓝色，把 Cu 那颗原子的 `color` 改成 `#3b82f6`、把无色的 H 挪到 `atoms[0]`——两处都是在迁就「引擎整团取 `atoms[0].color`」这个实现细节。
现在引擎取的是 `phenomenonColorOf(species.color)`（分支 5），原子级 `color` 字段已从全部 JSON 里删除并由 **L6** 守住（数据层不携带任何渲染色），元素色只认 `src/engine/elements.ts` 一张表（见 §7）。
**残留**：H₂O 的 `atoms[0]` 仍是当年那次妥协留下的 H。它现在没有任何渲染含义，只是别照着「首位决定特效色」再写新数据。

## 5. 本轮按 §1/§2 修掉的数据缺陷（都有判据 + 对照兜住）

| 缺陷 | 症状 | 修法 |
|---|---|---|
| CaCO₃ 的 Ca²⁺ 悬空 | 5 原子 3 键，Ca 一颗球谁也没连；画面上「碳酸钙只有共价键」——考点教错 | 补 3 根 `Ca1-O1/O2/O3`，`ionic/dashed`，长度按实际坐标 2.3715 Å（方解石实测 2.36~2.41）；s1 `bondRefs` 改成断 1 根 C—O + 2 根 Ca—O，正文同步 |
| Fe(OH)₃ 的 Fe³⁺ 悬空 | 只有 3 根 O—H，Fe³⁺ 与 OH⁻ 之间没有任何结合；与旗舰 Cu(OH)₂ 不对称，且 s4 描述写着「离子键不画棍」——那是虚线段接线之前的旧口径 | 补 3 根 `Fe1-O1/O2/O3 @2.02`，羟基沿 Fe→O 整体外推（O—H 保持 0.97，朝向不变）；s4 `bondRefs` 换成 3 根 Fe—O，描述改写成「新生的是 3 根虚线离子键，O—H 一根没断」 |
| Cu(OH)₂ 的 Cu 用金属铜棕 `#b87333` | 引擎取 `atoms[0].color` 涂整团沉淀 → 蓝色絮状沉淀渲染成棕色；同一物种里 Cu²⁺(aq) 又是 `#3b82f6`，自相矛盾 | 当时改成 `#3b82f6`；再后来原子级 `color` 字段整体删除，特效色改由现象词决定（见 §4-④ / §7），L6 负责守住「数据不携带渲染色」 |
| H₂O 液滴取色位 | `h2_o2` / `ch4_o2` 的水分子 `atoms[0]` 是 O（`#ef4444`）→ 「无色液滴」渲染成红色玻璃珠 | 当时把无色的 H 挪到 `atoms[0]`；取色位本身已在 §4-④ 里废掉，顺序作为无害残留保留 |
| 多反应实例穿模（分子/晶格） | 实例原点超过 1.0，但分子键长、球半径或晶格整体仍有穿插；水电解生成物与碳还原氧化铜的 Cu 晶格都出现过 | 按引擎坐标统一检查同侧活动实例的真实球面间隙，重新分离分子实例与晶格块；C2b 覆盖分子原子和 buildLattice 晶格原子，V32/V33 阳性对照分别验证分子与晶格穿模能变红 |

## 6. 数据侧守门判据（`npm run verify:data`）

| 判据 | 内容 | 阳性对照 |
|---|---|---|
| A7 | process 至少 5 步、knowledge 非空、步骤标题与描述完整 | V31 清空知识卡片 |
| C2b | 同侧活动实例按引擎坐标计算真实球面最小间隙；分子原子计入旋转与半径，晶格计入 buildLattice 的全部原子，要求 ≥0.080 | V32 把 O₂ 挪到 H₂ 原点、V33 把两块 Cu 晶格挪到同一原点，必须变红 |
| D3 | `redox` 分类必须与反应两侧氧化数变化一致 | V28 给非氧化还原的 CaCO₃ 分解硬标 redox |
| J5 | 断键与成键阶段都必须有本反应自己的 `knowledge.bubbles` | V30 删掉断键阶段全部自定义旁白 |
| CAT1~CAT6 | 40 条目录全覆盖、dataFile 可追溯、学段与基本反应分类一致 | 缺数据、缺文件、学段冲突、分类漏标各有独立阳性对照 |
| L1 | 写了键的物种不许有悬空原子 | V18 抹掉 3 根 Ca—O、V19 抹掉 3 根 Fe—O |
| L2 | 沉淀 / 液滴的宏观色**只**由 `species.color` 的现象词经现象色表决定（原子色不参与），且该现象词必须落在教材色相区间内（蓝 185°~290°、红褐 8°~45°、无色/白低饱和或高明度、黑低明度…） | V20 把 Cu(OH)₂ 的现象色改成表外的「肉色」 |
| L3 | 金属单质物种一律 `state:"s"` 且 `bonds:[]`（分支 3 的前置） | V22 把置换出的铜写成 aq |
| L4 | 步骤的 `atomRefs` / `bondRefs` 必须解析得到物种与原子/键 | V23 引用不存在的 `cu-oh2:Cu1-O3` |
| L5 | `spectator` 物种必须 `state:"aq"` | V24 Na⁺ 改成 l |
| L6 | 数据层不携带任何渲染色字段（原子/键上不得有 `color`），元素色只认全局表 | V21 给 Cu 的原子塞回一个 `color` |
| L7 | 全局元素配色表符合教材口径（氢白/碳黑/氧红/氮蓝/氯绿/钠紫），离子白名单按**色相区间**核而不核具体十六进制 | 见 `verify:engine` §8 的配色链路判据（同一份表两头核） |
| L8 | `lattice` 只用于单原子无键金属；preset 存在、元素/化学式与预设一致、cells 为 1~4 整数、span 在 (0,3] | V26 给多原子沉淀硬套晶格；V27 把 Fe preset 改成不存在的键 |
| SP1~SP12 | 旁观背景：数量=源×2、key 唯一、七帧静止、键恒闭合、在框内、位于后侧、端点可解析、普通轨道逐值不变、副本互不重叠、避开全部活动原子关键帧 | SP12 刻意把两颗背景球放到同一位置，碰撞判据必须变红 |

本轮结果：**40/40 个 JSON 全绿**（每个文件 41~42 条判据），阳性对照 **14/14 + 5/5 + 33/33 全部按预期变红**；目录覆盖 40/40、字幕阶段 15/15、旁观背景 SP1~SP12 576/576、反应晶格 L8 全部通过。浏览器逐条验收 **40/40** 个反应在断键与成键停点均画出内容，80 次气泡原文逐条命中，16/16 条离子方程式与全部热化学方程式渲染，控制台零错误。
判定「某条渲染规则到底生不生效」的方法就一条：去 grep 谁读这个字段，而不是看需求怎么写。

## 7. 配色链路：一张表、两条通道（`verify:engine` §8）

渲染取色只有 [src/engine/elements.ts](file:///D:/桌面文件/zhuanqian/chemviz/src/engine/elements.ts) 这一处真源，数据层不携带任何颜色。两条通道互不掺混：

| 通道 | 入口 | 决定什么 | 数据侧要写什么 |
|---|---|---|---|
| 元素/离子色 | `atomColorOf(symbol, charge)`（[:87](file:///D:/桌面文件/zhuanqian/chemviz/src/engine/elements.ts#L87)）：先查物种白名单，再落元素表，都没有才退回落灰 `#cbd5e1` | 每一颗原子球 | 只写 `element` + `charge`。**白名单只有 4 条**（Cu2+ / Fe2+ / Fe3+ / Mn7+，[:68](file:///D:/桌面文件/zhuanqian/chemviz/src/engine/elements.ts#L68)），要加得同时给教材出处；不在表里的离子一律退回元素色，所以 Na⁺ 是紫、Cl⁻ 是绿（教材 NaCl 晶体的画法） |
| 现象色 | `phenomenonColorOf(text)`（[:119](file:///D:/桌面文件/zhuanqian/chemviz/src/engine/elements.ts#L119)）：在中文文案里找现象词，找不到退回「无色」 | 气泡 / 液滴 / 沉淀整团的特效色 | 只在物种上写 `color: "蓝色"` 这类**教材现象原话**。词表 12 个（[:100](file:///D:/桌面文件/zhuanqian/chemviz/src/engine/elements.ts#L100)），匹配先长后短，「红褐色」不会被「红色」抢走 |

口径与三条刻意偏离都写在文件头注释里（碳黑用 `#374151` 不用纯黑、金属单质一律银白系、溶液显色走白名单），
`verify:data` 的 L7 按**色相区间**核这张表而不是核具体十六进制——判据要能容忍换一批色号，但不能容忍「氧画成蓝」。

## 8. 聚合形态的动画语义（`verify:engine` §5b）

数据侧只写 `aggregation` + 相态 + 现象色，剩下全部由引擎决定。常量集中在 [aggregate.tsx:32-47](file:///D:/桌面文件/zhuanqian/chemviz/src/engine/aggregate.tsx#L32)，
所有曲线都是聚合进度 `t`（0→1，由 GSAP 时间轴写入的两个标量之一）的**纯函数**，所以拖进度条来回走画面每次都落在同一帧：

| 形态 | 教材要看的是什么 | 引擎实际怎么画 | 配套判据 |
|---|---|---|---|
| `precipitate` | 固体小颗粒沉下去、堆成一摊 | 粒子从罩内上半区起，竖向按 `t²` **加速**落体到 `floorY = anchor.y − 罩半径×0.72`，横向同时向中心拢；外面套一颗同色**菲涅耳玻璃缘罩**（半径 = 团簇 ×1.45、透明度集中在轮廓、正面≈0，`opacity 0.07×o`、仍是 `MeshStandardMaterial` + DoubleSide、开 `receiveShadow`）；堆底下面还有一张**承影圆盘**（半径 = 罩 ×0.8、贴在 `floorY` 下 0.06、`opacity 0.09×o×t`、`t>0.05` 才显形） | ①进度一半只落下 <42% 落差（匀速写法恰好 50%）②圆盘在堆底之下、同轴、开了 receiveShadow、gather=0 时不显形 |
| `liquid` | 许多小液滴并成**一滴**水 | 小液滴往主水珠表面收拢，t=1 交棒给低透明度 `MeshPhysicalMaterial` 水壳（半径 = 团簇半径 ×1.12、`opacity 0.16×o`、不写深度、不启用场景折射），分子与键保持清晰；水壳带 ±3%、两个来回的**轻微呼吸**，`t=1` 正好回到标准尺寸；聚合进度超过 78% 后直接在液滴旁标注「物质名 · 液态」 | ③成形水珠半径 ≥ 分子群半径（旧的 0.62× 写法在这里必红）④五档进度归一化半径起伏落在 1.5%~9% 之间：等于 0 是没接线，超过 9% 是在抽动；⑤场景中存在可见的液态标注 |
| `gas` | 气泡**旋着**上浮、到液面破掉 | 单颗球绕自身轴转看不出来，所以转的是整群：绕锚点竖直轴旋 `t×1.6π`（每颗只带 0.6 弧度的相位差，是刚体转动不是各飘各的），同时上浮 `t×(2.6+jitter×1.4)`、边升边胀，`t>0.68` 起淡出 | ⑤群体转角按**半径²加权圆均值**量（0→0.3 与 0.3→0.6 两段各 >0.8 rad 且两段相等 = 同速刚体），个体圆散布 <0.5、水平半径平均位移 <0.3、均值 y 上升。贴轴颗粒（r<0.3）的方位角被横向晃动主导，不加权会把干净读数泼成噪声——同一把尺子量「人为给每颗不同转速」的对照组必须 >0.5、量自己必须 0 |

粒子数 `count = max(5, 该物种参与聚合的原子数)`（[reactionTracks.ts:736](file:///D:/桌面文件/zhuanqian/chemviz/src/animation/reactionTracks.ts#L736)）——讲的是「同一批微粒聚成宏观形态」，少于 5 颗看不出「一群」。
特效色整团只取 `phenomenonColorOf(species.color)`（[:734](file:///D:/桌面文件/zhuanqian/chemviz/src/animation/reactionTracks.ts#L734)），与原子顺序无关。
**「呼吸/自转/落体」都锁在进度上，不接第二个时钟**：进度条停在哪儿就是哪儿，倒放就是同一串曲线反向取一遍——代价是暂停时水珠不会自己继续起伏，这是刻意的取舍，不是漏接。

## 9. 详情页的信息分层

默认画面只承担“看反应”：画布左上显示当前阶段、步骤标题与一句旁白，讲解框可整块收进左侧边缘标签；右上反应条件也可独立隐藏为「条件」标签，两者均点击边缘标签重新展开；右下角用图例说明元素颜色和物质状态；大屏顶栏可分别收起反应库与反应概览，收起后中间舞台自动拓宽，面板内容仍保留在组件中；右栏「概览」只显示名称、主方程式、放热/吸热结论、宏观现象和当前提示。六阶段路线与完整步骤说明进入「过程」，热化学/离子方程式、能量曲线、物种属性和知识卡片进入「资料」按需展开。`verify:ui` 同时检查默认概览不泄露高级内容、展开后内容完整，以及液态液滴的场景标注可见。

## 10. 原子卡片读的是 `oxidationState`

悬停/点击原子弹出的卡片三行 = **元素符号 / 中文名 / 化合价**（[PickCard.tsx:38-45](file:///D:/桌面文件/zhuanqian/chemviz/src/engine/PickCard.tsx#L38)），
前两行由 `element` 经全局表算出，第三行取原子的 `oxidationState`：正数写 `+1`、负数自带 `−`、单质写 `0`。
数据没标氧化数就照实写「未标注」，引擎**不会**拿元素的常见价态替学生猜一个（[MoleculeBuilder.tsx:88](file:///D:/桌面文件/zhuanqian/chemviz/src/components/MoleculeBuilder.tsx#L88)）。
所以「卡片上有化合价」这条内容要求，落点就是每个原子都得写 `oxidationState`，且与 `charge` 分开：`charge` 是物种带的电（决定白名单取色），`oxidationState` 是形式氧化数（决定卡片读数 + `verify:data` 的求和判据）。
分子式里各原子氧化数之和必须等于该物种的净电荷——反应 JSON 由 `verify:data` 的 **D1** 锁住（阳性对照 M4「把 Ca 的 +2 改成 +1」、R4「把一个原子的化合价挪一位」）。
试验台的分子夹具不在这 26 份反应文件里：`water.json` 本轮补上 `oxidationState`（O −2、H +1×2，代数和 0），它的读数由 `verify:engine` §6 的卡片判据兜住——卡片三行必须逐字等于从夹具 + 全局表现算出的 符号/中文名/化合价。

**三张场景现在共用同一张三行式卡片**：分子页由 InstancedMesh 实例事件写入，反应详情页由 `ReactionAnimator` 写入（[ReactionAnimator/index.tsx:352](file:///D:/桌面文件/zhuanqian/chemviz/src/components/ReactionAnimator/index.tsx#L352)），晶格页由 `LatticeBuilder` 写入（[LatticeBuilder.tsx:88](file:///D:/桌面文件/zhuanqian/chemviz/src/engine/LatticeBuilder.tsx#L88)）。反应页第三行读当前动画轨道的 `oxidationState`，因此 Fe 在 50% 显示 `+2`（已归到 Fe²⁺生成物侧），不是反应物侧的 0 价；晶格页单原子离子用 `charge` 作为形式氧化数，金属单质写 0。两边共用同一个 `usePickingStore` 与同一个卡片组件，不会出现一张原子两张卡片。

**「这颗球最后归哪个物种」只有一个真源**：`PickableAtom.speciesFormula`（[picking.ts:37](file:///D:/桌面文件/zhuanqian/chemviz/src/engine/picking.ts#L37)）。
反应页的原子是按「元素 + 出现顺序」配对的，球的 key 留在**反应物侧**（`h2:h2-a:H1`），而 `speciesFormula / color / oxidation / charge` 跟的是生成物侧——
所以 `verify:engine` §5b⑤ 核「水珠有没有恰好包住 N 团 H₂O」时只认 `speciesFormula`，拿 key 前缀反查物种在这里必然错。计数同时对得上数据：`units × atoms`，`units` 就是 `toMolecules` 的实例数规则（写了 `instances` 用 `instances`，否则跟系数）。

**两次踩过的坑，写下来免得再踩**：
- R3F 8.17 只在 `pointerMissed` 上用 `delta <= 2` 过滤，`onClick` 转视角松手时照样派发。固定态必须由业务侧自己按行程筛：[MoleculeBuilder.tsx:37](file:///D:/桌面文件/zhuanqian/chemviz/src/components/MoleculeBuilder.tsx#L37) 的 `CLICK_MAX_TRAVEL_PX = 6`，超过就当在转视角、不改 `selected`。
- Vite dev 下 `import('/src/engine/picking.ts')` 会创建**第二份模块实例**，Provider 的 Set 和 store 都存在第一份里，探针读到的永远是空表。判据侧统一走 `window.__cvv.mod()`：从 `performance` 资源条目里挑最新那条带 `?t=` 的 URL，跟页面用同一份实例；资源条目默认只留 250 条，所以先把 buffer 调到 20000。

## 11. 舞台底色：教材纸面，深色原子才可读

五个 3D 容器（反应详情页、分子页、物质查看器、原子结构页、试验台）与 `.canvas-wrap` 统一铺同一张「教材纸面」，真源在 [src/engine/stage.ts:10](file:///D:/桌面文件/zhuanqian/chemviz/src/engine/stage.ts#L10)：`STAGE_BG = '#e9eef5'` + `stageGlow()` 径向高光；网格线走 `.chem-grid-light`（[tailwind.css](file:///D:/桌面文件/zhuanqian/chemviz/src/styles/tailwind.css)）。

**为什么不是黑底**：黑底上深色原子（碳黑 `#374151`、多数金属）只剩一个高光点，学生读不出是球；纸面上深色球靠明暗面就有体积。代价是白色的氢球在浅底会糊成一片，所以实例化着色器（[materials.ts:48-49](file:///D:/桌面文件/zhuanqian/chemviz/src/engine/materials.ts#L48)）末尾加一道**化学边缘**：

- `grazing = 1 − clamp(dot(normal, vViewPosition), 0, 1)`，`outgoingLight` 向 `vec3(0.27,0.31,0.38)` 按 `pow(grazing, 2) × 0.42` 混合——掠射角描一圈灰蓝轮廓，白球在纸面也有形，不增加 draw call。

**金属必须有环境**：[StageEnvironment.tsx](file:///D:/桌面文件/zhuanqian/chemviz/src/engine/StageEnvironment.tsx) 用 `RoomEnvironment` + `PMREMGenerator` 写 `scene.environment`（环境强度 0.55）。`metalness 0.92` 的球在亮底上原本会变成「只有一颗镜面点的黑球」（换底色后铜晶格第一个撞上），接上环境反射才有铜/银的金属读感。

**地面一律只承影**：全部换 `shadowMaterial`（transparent、`opacity 0.2`、`depthWrite=false`、开 `receiveShadow`），不是受光平面——受光平面在亮底上会压出一条硬地平线。

**键与骨架加深**：`BOND_COLOR #64748b`、晶格 `EDGE_COLOR #5b6b82`、`DIAGONAL_COLOR #0284c7`（原浅灰在纸面上发虚）；沉淀罩改菲涅耳玻璃缘（见 §8）。

**验收口径不变**：`verify:engine` 的判据读材质类型 / 几何 / 逐实例颜色 / 位置，不读背景像素，换底色不改变任何一条期望值；本轮改版后全部判据绿（证据 `scripts/evidence/engine-v2.json`，六页截图 `scripts/evidence/shots/bg-*.png`）。

**已知边界**：详情页外壳（顶栏、左右侧栏、底部播放条）仍是深色，画布区是纸面——「纸面画布 + 深色界面」是刻意分层，不是漏改。


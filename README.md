# ChemViz · 化学反应微观可视化平台

> 让化学反应看得见，让微观世界触手可及。
>
> 在线演示：<https://chemviz-npx5o8m08dl.qoder.zone>
>
> 2026 Qoder 高校创造力大赛 · Hack4Good 技术向善赛道参赛作品。

ChemViz 面向初高中化学教学，通过可拖动的 3D 反应动画展示“反应物 → 断键与原子重组 → 生成物”的微观过程。反应目录、分子结构、物相、化学计量、字幕、知识点、离子方程式、热化学方程式和能量曲线均由结构化数据驱动。

## 核心能力

- **反应库**：按学段与反应类型筛选，目录方程和分子量由统一化学式表计算。
- **3D 反应播放器**：球棍模型、离子虚线段、金属晶格、旁观离子背景和聚合现象；水溶液中的自由离子保持低幅度三维热运动，多原子离子按整体平移，暂停反应进度时也不会僵成静止弹珠；支持播放、暂停、进度回放与倍速。
- **微观过程讲解**：字幕随动画阶段切换，信息卡片展示反应条件、实验现象、知识考点与方程式。
- **原子拾取**：分子、反应和晶格场景共用三行式原子卡片，显示元素符号、中文名和形式氧化数。
- **确定性动画**：所有关键帧由同一个进度值驱动，暂停、倒放和重复拖动都会回到相同画面。
- **可复核验收**：数据、浏览器交互与 3D 引擎均有自动判据；公开仓库保留验收脚本，不附带项目收尾时清理掉的本地验收日志与截图。
- **物质与结构库**：`/substances` 汇总反应中使用的物质结构，并完整收录 118 种元素；元素详情提供可旋转缩放的 3D 核外电子层、常见离子电子排布、可交互周期表与基础状态，同时保留苯环等 3D 结构。关联反应直接显示真实名称、方程式、学段与条件；NO₂ 等共振结构在 3D 视图中明确标注；离子通过电荷光晕、额外电子或缺电子空位标记与中性分子区分；中性单原子物质支持 64 原子聚合示意与单原子视图切换，金属聚合图显示相邻原子的金属相互作用连线，非金属粒子群不添加化学键；原始数据始终保持单原子记录。
- **高中反应过程**：`/knowledge` 以教材章节和六条过程轨道组织 40 个 3D 反应；宽屏采用轨道网格、过程列表、3D 舞台与观察卡片分栏，选择反应后直接播放“反应物靠近 → 旧键断裂 → 原子重组 → 新键形成 → 生成物分离”，教材知识仅作为过程辅助。

## 技术栈

| 层次 | 技术 |
| --- | --- |
| 框架 | React 18 + TypeScript |
| 构建 | Vite 5 + Tailwind CSS 4 |
| 3D 引擎 | Three.js + React Three Fiber + Drei |
| 动画 | GSAP 3 |
| 状态 | React Hooks + Zustand |
| 浏览器验收 | Node.js + Chrome DevTools Protocol（CDP） |
| 部署 | Qoder Sites |

V2 以 PC 大屏为主要目标，优先保证大场景帧率、清晰标注和稳定的鼠标交互，不为移动端降低 3D 渲染质量。

## 快速开始

```bash
npm install
npm run dev
```

开发服务器固定使用 `http://localhost:5182/`，若端口被占用会直接报错，避免验收脚本连到错误进程。

## 验收命令

```bash
# TypeScript 检查与生产构建
npm run build

# 预览生产构建
npm run preview

# 化学数据、计量守恒、引用与阳性对照
npm run verify:data

# 3D 引擎、聚合形态、拾取卡片与晶格判据
npm run verify:engine

# 高中 PDF 章节覆盖、原文页码、可视化载荷和反应引用
npm run verify:knowledge

# 物质库：118元素、电子层/离子守恒、反应物种全覆盖、苯环与结构引用
npm run verify:substances

# 物质库浏览器验收（需 5182 + CDP 9335）
npm run verify:substances-ui

# 高中反应过程：40条3D反应、教材章节、六阶段轨道（需 5182 + CDP 9335）
npm run verify:process-ui

# 真实浏览器中的页面交互与全反应目录验收
npm run verify:ui
```

浏览器验收需要本机 Chrome 可执行文件；反应验收默认连接 `http://127.0.0.1:5182/` 和 CDP 端口 `9333`，物质库与知识验收使用 CDP 端口 `9335`。3D 测试使用软件 WebGL，耗时取决于机器性能。

## 目录结构

```text
chemviz/
├── src/
│   ├── components/       # 分子构建、反应播放器、信息卡片与 3D 拾取
│   ├── pages/            # 首页、反应详情、高中反应过程、物质结构库、分子查看器、引擎试验台
│   ├── animation/        # 反应轨道、关键帧与阶段字幕
│   ├── engine/           # 实例化渲染、晶格、聚合、材质与拾取
│   ├── data/             # 结构化反应 JSON、PDF 知识分卷与分子夹具
│   ├── catalog/          # 40 条反应目录、知识目录与化学式显示规则
│   ├── store/            # 拾取状态
│   ├── types/            # 数据契约
│   └── styles/           # 全局样式
├── scripts/
│   ├── verify-*.cjs/mjs  # 数据、引擎和浏览器验收
│   └── evidence/        # 本地运行验收时生成，不纳入公开仓库
├── docs/
│   └── data-render-mapping.md
├── public/               # 静态资源
├── vite.config.ts
└── package.json
```

## 数据口径

反应数据遵循 `ReactionData` v2 契约。每个物种包含化学计量、相态、分子结构、原子氧化数与净电荷；步骤通过 `atomRefs` 和 `bondRefs` 精确引用动画对象。旁观离子必须为水溶液相，金属晶格只用于单原子无键金属，聚合现象必须与生成物相态一致。

元素球颜色只由 `src/engine/elements.ts` 决定，反应 JSON 不存储渲染色。118 元素基础数据集中在 `src/data/substances/elements.json`，基础数值整理参考 [Periodic-Table-JSON](https://github.com/Bowserinator/Periodic-Table-JSON) 并保留各元素来源链接；原子序数、电子排布式、电子层计数和离子电子数均由脚本交叉校验，104—118 号元素明确标注含理论预测。电子分层图使用 React Three Fiber 绘制为可拖动旋转、滚轮缩放的 3D 模型；电子点只表示壳层计数，不表示电子真实轨迹，也不能区分同位素。气泡、液滴和沉淀的整团颜色由教材现象词决定，避免数据顺序影响画面。

渲染语义与数据字段的完整对应关系见 [docs/data-render-mapping.md](docs/data-render-mapping.md)。

## 团队

- **ssq**：3D 可视化引擎、前端架构与性能优化
- **王星灿**：化学数据、教学内容、UI/UX 与参赛材料

## License

Copyright (C) 2026 shishuqin-11

本项目源码以 [GNU General Public License v3.0 only](LICENSE) 授权（SPDX：`GPL-3.0-only`）。任何修改版或再分发必须以同一许可公开对应源码。

第三方组件仍按各自许可运行，GPL 授权范围不覆盖它们：其中动画依赖 gsap 采用 [GSAP Standard "no charge" License](https://gsap.com/standard-license)（免费但专有），因此本仓库作为整体再分发时不含 gsap 的开源授权；若需要纯净的 GPL 分发，应先将 `src/animation` 与 `src/engine` 中的 GSAP Timeline 替换为 MIT 许可实现。

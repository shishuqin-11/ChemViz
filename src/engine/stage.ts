/**
 * ChemViz · 3D 舞台配色
 * ------------------------------------------------------------
 * 教材是白纸黑字。旧版近黑底色把深色原子（碳黑 #374151、金属球）压成
 * 「一个高光点」——球体轮廓全丢。底色抬到纸面亮度后，深色原子靠明暗交界可辨；
 * 浅色原子（氢白 #f8fafc）反过来贴近背景，由 materials.ts 的化学边缘勾出轮廓。
 * 四个 Canvas（反应详情 / 分子查看器 / 物质结构库 / 引擎试验台）共用这一份，避免各写各的。
 * 地面一律取同一个底色：影子落在纸上，但不出现一条生硬的地平线。
 */
export const STAGE_BG = '#e9eef5'
export const STAGE_FLOOR = STAGE_BG
/** 顶部柔光：浅底上只留一点空气感，不抢原子的对比度 */
export const stageGlow = (alpha = 0.14) =>
  `radial-gradient(circle at 50% 45%, rgba(148, 180, 235, ${alpha}), transparent 60%)`

import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import MoleculeViewer from '@/components/MoleculeViewer'
import EngineLabPage from '@/pages/EngineLabPage'
import HomePage from '@/pages/HomePage'
import KnowledgePage from '@/pages/KnowledgePage'
import SubstanceLibraryPage from '@/pages/SubstanceLibraryPage'
import ReactionDetailPage from '@/pages/ReactionDetailPage'
import '@/styles/tailwind.css'

/**
 * ChemViz · 路由入口（React Router v6）
 * ------------------------------------------------------------
 * /              首页：反应库总览 + 宏观静态示意
 * /reaction/:id  详情页：左栏反应库 + 真实 3D 场景 + 右栏信息卡片
 * /molecule      首版静态站点的水分子渲染场景
 * /knowledge     高中反应过程：教材章节驱动的 3D 反应与六阶段微观过程
 * /substances    物质与结构库：元素、分子结构与基础状态
 * /engine        V2 引擎试验台：实例化 / 晶格 / 聚合 / 拾取的分项开关与读数
 */

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/reaction/:id" element={<ReactionDetailPage />} />
        <Route path="/molecule" element={<MoleculeViewer />} />
        <Route path="/knowledge" element={<KnowledgePage />} />
        <Route path="/substances" element={<SubstanceLibraryPage />} />
        <Route path="/engine" element={<EngineLabPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  )
}

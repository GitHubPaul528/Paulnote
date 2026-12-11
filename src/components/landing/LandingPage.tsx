import { useState } from 'react';
import {
  CheckCircle2, Download, FolderSync, Grid2x2, Layers, Monitor, Palette, PenTool, ShieldCheck, Sparkles,
} from 'lucide-react';
import { usePwaInstall } from '../../lib/pwa';

const features = [
  {
    Icon: Grid2x2,
    title: '无限点阵画布',
    desc: '18px 点阵精准磁吸、框选对齐、小地图导航与无限层级嵌套看板，把复杂项目理得清清楚楚。',
  },
  {
    Icon: Layers,
    title: '12 种专业卡片',
    desc: '笔记、长文档、待办、表格、图片灯箱、Pantone 色卡、音视频、无边框大标题与手绘草图一应俱全。',
  },
  {
    Icon: PenTool,
    title: '自由涂鸦与连线',
    desc: '全画布红笔圈注自动聚类拆分、单笔触点选拖动改色，搭配三手柄弧度连线箭头。',
  },
  {
    Icon: FolderSync,
    title: '本地硬盘自动落盘',
    desc: '支持关联本机目录或 iCloud / OneDrive 文件夹自动同步，彻底不受浏览器清理缓存制约。',
  },
  {
    Icon: Palette,
    title: '三套工作室主题',
    desc: '浅色、暖纸与暗色主题无缝切换，克制柔和的视觉层级，长时间思考与写作依然舒适。',
  },
  {
    Icon: Sparkles,
    title: 'Milanote 一键迁移',
    desc: '内置 Markdown / HTML 导入器，快速迁入原有知识库；单看板随时导出 Markdown 或高清 PNG。',
  },
] as const;

export function LandingPage() {
  const { canInstall, installed, promptInstall } = usePwaInstall();
  const [showManualGuide, setShowManualGuide] = useState(false);

  async function handleInstall() {
    if (canInstall) {
      const accepted = await promptInstall();
      if (!accepted) setShowManualGuide(true);
      return;
    }
    setShowManualGuide(open => !open);
  }

  return (
    <div className="min-h-dvh bg-(--bg-canvas) text-(--text-primary) selection:bg-(--accent-primary-soft)">
      {/* Minimal Studio Header */}
      <header className="sticky top-0 z-20 border-b border-(--border-chrome) bg-(--bg-chrome)/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-5 sm:px-8">
          <div className="flex items-center gap-2.5">
            <img src="./icons/icon.svg" alt="Paulnote" className="size-7 rounded-md" />
            <span className="text-[15px] font-semibold tracking-[-0.015em]">Paulnote</span>
          </div>
          <div className="flex items-center gap-4 text-xs text-(--text-secondary)">
            <span className="hidden items-center gap-1.5 sm:inline-flex">
              <ShieldCheck size={14} className="text-(--icon-sage)" aria-hidden="true" />
              100% 本地离线 · 零后端
            </span>
            <a
              href="https://github.com/GitHubPaul528/Paulnote"
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-(--radius-control) border border-(--border-chrome) bg-(--bg-card) px-3 py-1.5 font-medium text-(--text-primary) hover:bg-(--bg-hover) motion-safe:transition-[background-color] motion-safe:duration-150"
            >
              GitHub 开源
            </a>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <main className="mx-auto max-w-5xl px-5 pt-14 pb-20 sm:px-8 sm:pt-20">
        <section className="mx-auto max-w-2xl text-center">
          <p className="inline-flex items-center gap-1.5 rounded-full border border-(--border-card) bg-(--bg-card) px-3.5 py-1 text-xs font-medium text-(--text-secondary) shadow-(--shadow-card)">
            <Monitor size={13} aria-hidden="true" />
            macOS &amp; Windows 桌面应用 · 永久免费开源
          </p>

          <h1 className="mt-6 text-4xl font-bold tracking-[-0.03em] text-(--text-primary) sm:text-5xl sm:leading-[1.12]">
            属于你自己的
            <br />
            纯本地视觉思考白板
          </h1>

          <p className="mt-5 text-[15.5px] leading-[1.7] text-(--text-secondary) sm:text-[17px]">
            在无限点阵画布上自由排布笔记、长文档、待办、色卡与手绘涂鸦。
            <br className="hidden sm:inline" />
            无账号、零订阅、断网秒开，所有数据 100% 留在你自己的电脑里。
          </p>

          {/* Primary Giant Install CTA */}
          <div className="mt-8 flex flex-col items-center gap-3">
            {installed ? (
              <div
                role="status"
                className="inline-flex items-center gap-2.5 rounded-full border border-(--border-card) bg-(--bg-card) px-6 py-3.5 text-[15px] font-medium text-(--text-primary) shadow-(--shadow-card)"
              >
                <CheckCircle2 size={18} className="text-(--icon-sage)" aria-hidden="true" />
                安装成功！请从电脑「应用程序」或桌面图标打开 Paulnote
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void handleInstall()}
                className="inline-flex h-13 cursor-pointer items-center justify-center gap-2.5 rounded-full bg-(--accent-primary) px-8 text-[15.5px] font-semibold text-(--bg-card) shadow-(--shadow-popover) hover:opacity-92 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent-primary) motion-safe:transition-opacity motion-safe:duration-150"
              >
                <Download size={18} strokeWidth={2.1} aria-hidden="true" />
                安装桌面应用（Mac / Windows）
              </button>
            )}
            <p className="text-xs text-(--text-muted)">
              推荐使用 Chrome 或 Edge 一键安装 · 仅需 3 秒，安装后即可独立窗口离线运行
            </p>
          </div>

          {/* Fallback / Manual Address-Bar Install Instructions */}
          {showManualGuide && !installed && (
            <div
              role="region"
              aria-label="桌面安装指引"
              className="mx-auto mt-6 max-w-xl rounded-(--radius-control) border border-(--border-card) bg-(--bg-card) p-5 text-left shadow-(--shadow-card)"
            >
              <p className="text-sm font-semibold text-(--text-primary)">如何安装到桌面（30 秒完成）</p>
              <div className="mt-3 grid gap-3 text-[13px] leading-[1.6] text-(--text-secondary) sm:grid-cols-2">
                <div className="rounded-(--radius-control) bg-(--bg-column-slot) p-3">
                  <p className="font-semibold text-(--text-primary)">macOS（Chrome / Edge）</p>
                  <p className="mt-1">点击浏览器地址栏最右侧的「安装 Paulnote」图标，即可自动添加到「应用程序」与程序坞（Dock）。</p>
                </div>
                <div className="rounded-(--radius-control) bg-(--bg-column-slot) p-3">
                  <p className="font-semibold text-(--text-primary)">Windows（Edge / Chrome）</p>
                  <p className="mt-1">点击地址栏最右侧的安装图标，勾选创建桌面快捷方式或固定到任务栏，双击即可独立窗口打开。</p>
                </div>
              </div>
              <p className="mt-3 text-xs text-(--text-muted)">
                提示：若当前使用 Safari 或 Firefox，请复制本页链接在 Chrome 或 Edge 中打开以启用一键桌面安装；如已安装过，请直接从桌面或应用程序启动 Paulnote。
              </p>
            </div>
          )}
        </section>

        {/* Hero Visual Showcase */}
        <section className="mt-12 sm:mt-16" aria-label="产品界面预览">
          <div className="overflow-hidden rounded-2xl border border-(--border-card) bg-(--bg-card) shadow-(--shadow-popover)">
            <img
              src="./hero.svg"
              alt="Paulnote 桌面工作室画布界面预览"
              className="block h-auto w-full"
            />
          </div>
        </section>

        {/* Feature Highlights */}
        <section className="mt-16 sm:mt-20" aria-label="核心特性">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {features.map(({ Icon, title, desc }) => (
              <article
                key={title}
                className="rounded-(--radius-control) border border-(--border-card) bg-(--bg-card) p-5 shadow-(--shadow-card)"
              >
                <span className="grid size-9 place-items-center rounded-(--radius-control) bg-(--bg-column-slot) text-(--text-primary)">
                  <Icon size={18} strokeWidth={1.7} aria-hidden="true" />
                </span>
                <h2 className="mt-3.5 text-[15px] font-semibold text-(--text-primary)">{title}</h2>
                <p className="mt-1.5 text-[13.5px] leading-[1.6] text-(--text-secondary)">{desc}</p>
              </article>
            ))}
          </div>
        </section>
      </main>

      {/* Clean Footer */}
      <footer className="border-t border-(--border-chrome) py-8 text-center text-xs text-(--text-muted)">
        <p>Paulnote · MIT License · 纯本地离线白板，数据 100% 归你自己所有</p>
      </footer>
    </div>
  );
}

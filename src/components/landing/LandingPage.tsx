import { useState } from 'react';
import {
  CheckCircle2, Download, FolderSync, Grid2x2, History, Layers, Monitor, Search, PenTool, ShieldCheck, Sparkles,
} from 'lucide-react';
import { usePwaInstall } from '../../lib/pwa';
import { RELEASE_HISTORY } from './changelog';

const features = [
  {
    Icon: Grid2x2,
    title: '无限点阵画布',
    desc: '自由排布笔记、链接、待办、表格、图片、长文、色卡与草图，用多层嵌套看板和分栏构建自己的工作区。',
  },
  {
    Icon: PenTool,
    title: '连线与画布整理',
    desc: '从卡片拖出箭头即可连接或在空白处快速建卡，移动卡片时连线自动换边；支持多选对齐、样式复用与智能粘贴。',
  },
  {
    Icon: Search,
    title: '跨看板查找与跟进',
    desc: '从最近访问继续工作，按标签、类型或日期快速筛选资料；在「今日待办」里集中跟进各看板到期任务。',
  },
  {
    Icon: Layers,
    title: '模板库与快捷布局',
    desc: '内置多套离线看板模板与四种快捷布局，需要起手框架时可先预览再创建，也能在已有内容下方随时追加结构。',
  },
  {
    Icon: FolderSync,
    title: '本机存储与备份',
    desc: '看板和附件保存在当前浏览器中，清除网站数据前请先导出备份。支持的浏览器还可关联本地文件夹自动保存。',
  },
  {
    Icon: Sparkles,
    title: '导入文档，导出看板',
    desc: '支持导入 Markdown 或 HTML 文档。单个看板可以导出为 Markdown、带附件的 ZIP 包或高清 PNG 图片。',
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
              本地存储 · 支持离线
            </span>
            <a
              href="#changelog"
              className="font-medium text-(--text-secondary) hover:text-(--text-primary) motion-safe:transition-[color] motion-safe:duration-150"
            >
              更新日志
            </a>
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
            macOS &amp; Windows · 免费开源
          </p>

          <h1 className="mt-6 text-4xl font-bold tracking-[-0.03em] text-(--text-primary) sm:text-5xl sm:leading-[1.12]">
            把资料、想法和计划
            <br />
            放在同一张画布上
          </h1>

          <p className="mt-5 text-[15.5px] leading-[1.7] text-(--text-secondary) sm:text-[17px]">
            在无限点阵画布上自由排布笔记、图片、表格、长文与待办，用连线和分栏理清思路。
            <br className="hidden sm:inline" />
            无需注册。首次联网加载并完成缓存后，即可离线工作。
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
              推荐使用 Chrome 或 Edge，安装后可在独立窗口打开
            </p>
          </div>

          {/* Fallback / Manual Address-Bar Install Instructions */}
          {showManualGuide && !installed && (
            <div
              role="region"
              aria-label="桌面安装指引"
              className="mx-auto mt-6 max-w-xl rounded-(--radius-control) border border-(--border-card) bg-(--bg-card) p-5 text-left shadow-(--shadow-card)"
            >
              <p className="text-sm font-semibold text-(--text-primary)">如何安装到桌面</p>
              <div className="mt-3 grid gap-3 text-[13px] leading-[1.6] text-(--text-secondary) sm:grid-cols-2">
                <div className="rounded-(--radius-control) bg-(--bg-column-slot) p-3">
                  <p className="font-semibold text-(--text-primary)">macOS（Chrome / Edge）</p>
                  <p className="mt-1">在地址栏或浏览器菜单中选择安装 Paulnote，确认后从应用程序中打开。</p>
                </div>
                <div className="rounded-(--radius-control) bg-(--bg-column-slot) p-3">
                  <p className="font-semibold text-(--text-primary)">Windows（Edge / Chrome）</p>
                  <p className="mt-1">在地址栏或浏览器菜单中选择安装 Paulnote，确认后从开始菜单打开。</p>
                </div>
              </div>
              <p className="mt-3 text-xs text-(--text-muted)">
                找不到安装入口时，请用 Chrome 或 Edge 打开本页。若已安装，可直接启动 Paulnote。
              </p>
            </div>
          )}
        </section>

        {/* Hero Visual Showcase */}
        <section className="mt-12 sm:mt-16" aria-label="产品界面预览">
          <div className="overflow-hidden rounded-2xl border border-(--border-card) bg-(--bg-card) shadow-(--shadow-popover)">
            <img
              src="./hero.svg"
              width="1280"
              height="720"
              alt="Paulnote 桌面画布工作区界面预览"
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

        {/* Release Changelog */}
        <section
          id="changelog"
          className="mt-16 scroll-mt-20 sm:mt-20"
          aria-labelledby="changelog-heading"
        >
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2
                id="changelog-heading"
                className="inline-flex items-center gap-2 text-xl font-semibold tracking-[-0.02em] text-(--text-primary)"
              >
                <History size={18} strokeWidth={1.8} aria-hidden="true" />
                更新日志
              </h2>
              <p className="mt-1 text-[13.5px] text-(--text-secondary)">
                按每次 GitHub 发布提炼主要功能新增与体验演进
              </p>
            </div>
            <a
              href="https://github.com/GitHubPaul528/Paulnote/blob/main/CHANGELOG.md"
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs font-medium text-(--accent-primary) hover:underline"
            >
              查看完整更新记录 →
            </a>
          </div>

          <ol className="mt-6 space-y-3">
            {RELEASE_HISTORY.map((release, index) => (
              <li
                key={release.version}
                className="rounded-(--radius-control) border border-(--border-card) bg-(--bg-card) p-5 shadow-(--shadow-card)"
              >
                <div className="flex flex-wrap items-center gap-2.5">
                  <span
                    className={`rounded-(--radius-control) px-2 py-0.5 text-xs font-semibold tabular-nums ${
                      index === 0
                        ? 'bg-(--accent-primary) text-(--bg-card)'
                        : 'bg-(--bg-column-slot) text-(--text-primary)'
                    }`}
                  >
                    {release.version}
                  </span>
                  <h3 className="text-[15px] font-semibold text-(--text-primary)">
                    {release.title}
                  </h3>
                  <time
                    dateTime={release.date}
                    className="ml-auto text-xs tabular-nums text-(--text-muted)"
                  >
                    {release.date}
                  </time>
                </div>
                <ul className="mt-3 space-y-1.5 text-[13.5px] leading-[1.6] text-(--text-secondary)">
                  {release.highlights.map(item => (
                    <li key={item} className="flex gap-2">
                      <span aria-hidden="true" className="text-(--text-muted)">·</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </section>
      </main>

      {/* Clean Footer */}
      <footer className="border-t border-(--border-chrome) px-5 py-8 text-center text-xs text-(--text-muted)">
        <p>Paulnote · MIT License · 工作区保存在本机。外部播放器、媒体标题查询和网站图标可能连接对应网站。</p>
      </footer>
    </div>
  );
}

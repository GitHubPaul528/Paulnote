import { useEffect, useState } from 'react';
import { getWorkspaceMeta, setWorkspaceMeta } from '../../lib/idb';
import { usePwaInstall } from '../../lib/pwa';

export const WELCOME_DISMISSED_KEY = 'welcomeDismissed';

export const WELCOME_TITLE = '欢迎使用 Paulnote';

export const WELCOME_PRIVACY = '100% 纯本地运行，你的笔记、图片与涂鸦仅存在当前电脑，断网可用。';

export const WELCOME_TIPS = [
  { action: '双击空白处', detail: '快速新建笔记' },
  { action: '空格 + 拖动', detail: '平移无限画布（直接拖动可框选多张卡片）' },
  { action: '左侧「更多」与「涂鸦」', detail: '文档、大标题、色卡、音视频、手绘与自由涂鸦' },
] as const;

export const DESKTOP_INSTALL_LINES = [
  'Mac：用 Chrome 或 Edge 打开，点地址栏右侧的「安装 Paulnote」。',
  'Windows：用 Edge 或 Chrome 打开，点地址栏右侧的安装图标，可固定到桌面或任务栏。',
] as const;

export const LOCAL_DATA_NOTE = '笔记、图片与涂鸦 100% 留在这台电脑。请在「备份」里定期导出 .paulnote.json，或开启本地文件夹同步。';

let sessionDismissed = false;

export function isWelcomeDismissed(value: unknown): boolean {
  return value === true;
}

export function welcomeBelongsOnHome(activeBoardId: string, cardCount: number): boolean {
  return activeBoardId === 'home' && cardCount === 0;
}

export function installHelpAfterPress(canInstall: boolean, open: boolean): boolean {
  return canInstall ? false : !open;
}

export function welcomeDismissedInSession(): boolean {
  return sessionDismissed;
}

export async function readWelcomeDismissed(): Promise<boolean> {
  const dismissed = isWelcomeDismissed(await getWorkspaceMeta<boolean>(WELCOME_DISMISSED_KEY));
  sessionDismissed = dismissed;
  return dismissed;
}

export async function dismissWelcome(): Promise<void> {
  await setWorkspaceMeta(WELCOME_DISMISSED_KEY, true);
  sessionDismissed = true;
}

const primaryButton = 'inline-flex h-8 items-center rounded-(--radius-control) bg-(--accent-primary) px-3 text-[13.5px] font-medium text-(--bg-card) hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent-primary) motion-safe:transition-opacity motion-safe:duration-150 motion-safe:ease-[cubic-bezier(0.22,1,0.36,1)]';
const quietButton = 'inline-flex h-8 items-center rounded-(--radius-control) border border-(--border-chrome) bg-(--bg-card) px-3 text-[13.5px] text-(--text-primary) hover:bg-(--bg-hover) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent-primary) motion-safe:transition-[background-color] motion-safe:duration-150 motion-safe:ease-[cubic-bezier(0.22,1,0.36,1)]';

export function WelcomeBanner({ onOpenBackup }: { onOpenBackup?: () => void }) {
  const { canInstall, promptInstall } = usePwaInstall();
  const [dismissed, setDismissed] = useState(welcomeDismissedInSession);
  const [installHelp, setInstallHelp] = useState(false);

  useEffect(() => {
    let alive = true;
    void readWelcomeDismissed().then(
      value => { if (alive) setDismissed(value); },
      () => { if (alive) setDismissed(false); },
    );
    return () => { alive = false; };
  }, []);

  if (dismissed) return null;

  function start() {
    void dismissWelcome().then(() => setDismissed(true), () => setDismissed(false));
  }

  function install() {
    if (canInstall) void promptInstall();
    setInstallHelp(open => installHelpAfterPress(canInstall, open));
  }

  return <section role="region" aria-label={WELCOME_TITLE} data-canvas-overlay data-welcome-banner
    className="absolute top-1/2 left-1/2 z-10 max-h-[calc(100%-5rem)] w-[min(26rem,calc(100%-2rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-(--radius-control) border border-(--border-card) bg-(--bg-card) px-5 py-5 text-(--text-primary) shadow-(--shadow-card)"
    onPointerDown={event => event.stopPropagation()}
    onDoubleClick={event => event.stopPropagation()}
    onWheel={event => event.stopPropagation()}>
    <h2 className="text-lg font-semibold tracking-[-0.015em]">{WELCOME_TITLE}</h2>
    <p className="mt-2 text-[13.5px] leading-[1.55] text-(--text-secondary)">{WELCOME_PRIVACY}</p>
    <ol className="mt-4 flex list-none flex-col gap-2 p-0">
      {WELCOME_TIPS.map((tip, index) => <li key={tip.action} className="flex gap-3 rounded-(--radius-control) bg-(--bg-column-slot) px-3 py-2">
        <span className="mt-0.5 w-4 shrink-0 text-xs text-(--text-muted) tabular-nums" aria-hidden="true">{index + 1}</span>
        <div>
          <p className="text-[13.5px] leading-[1.4] font-medium">{tip.action}</p>
          <p className="mt-0.5 text-xs leading-[1.55] text-(--text-secondary)">{tip.detail}</p>
        </div>
      </li>)}
    </ol>
    <div className="mt-5 flex flex-wrap items-center gap-2">
      <button type="button" className={primaryButton} onClick={start}>开始使用</button>
      <button type="button" className={quietButton} aria-controls="welcome-install-tip"
        aria-expanded={canInstall ? undefined : installHelp} onClick={install}>安装为桌面应用</button>
      {onOpenBackup && <button type="button" className={quietButton} onClick={onOpenBackup}>备份 / 导入</button>}
    </div>
    <div id="welcome-install-tip" hidden={!installHelp}
      className="mt-3 rounded-(--radius-control) bg-(--bg-column-slot) px-3 py-2 text-xs leading-[1.55] text-(--text-secondary)">
      {DESKTOP_INSTALL_LINES.map(line => <p key={line}>{line}</p>)}
    </div>
  </section>;
}

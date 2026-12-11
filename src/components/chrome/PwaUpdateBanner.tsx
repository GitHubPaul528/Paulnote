import { usePwaUpdate } from '../../lib/pwa';

const button = 'rounded-full px-2.5 py-1 text-xs focus-visible:outline-(--accent-primary) motion-safe:transition-[opacity,background-color] motion-safe:duration-150 motion-safe:ease-[cubic-bezier(0.22,1,0.36,1)]';

export function PwaUpdateBanner() {
  const { updateAvailable, applyUpdate, dismissUpdate } = usePwaUpdate();
  if (!updateAvailable) return null;
  return <div role="status" className="fixed bottom-4 right-4 z-50 flex max-w-[calc(100vw-2rem)] items-center gap-2 rounded-full border border-(--border-chrome) bg-(--bg-chrome) py-1.5 pr-1.5 pl-3 text-[13px] text-(--text-primary) shadow-(--shadow-popover)">
    <span>发现新版本</span>
    <button type="button" onClick={applyUpdate} className={button + ' bg-(--accent-primary) font-medium text-(--bg-card) hover:opacity-90'}>立即刷新</button>
    <button type="button" onClick={dismissUpdate} className={button + ' text-(--text-secondary) hover:bg-(--bg-hover)'}>稍后</button>
  </div>;
}

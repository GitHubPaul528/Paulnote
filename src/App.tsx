import { useToolbarTooltip } from './hooks/useToolbarTooltip';
import { useCallback, useEffect, useRef, useState } from 'react';
import { hydrateLocalFolderSync, startLocalFolderAutoSync, useLocalFolderSync } from './lib/localFolderSync';
import { useShouldShowLandingPage } from './lib/pwa';
import { useWorkspaceStore } from './store/useWorkspaceStore';
import { PwaUpdateBanner } from './components/chrome/PwaUpdateBanner';
import { LandingPage } from './components/landing/LandingPage';
import { BackupModal, SearchModal, WorkspaceCanvas } from './components/workspace';
import { TrashDrawer } from './components/workspace/TrashDrawer';

type Panel = { name: 'search' | 'backup' | 'trash' };

export default function App() {
  const showLanding = useShouldShowLandingPage();
  if (showLanding) return <LandingPage />;
  return <WorkspaceApp />;
}

function FolderSyncNotice({ onOpen }: { onOpen: () => void }) {
  const sync = useLocalFolderSync();
  const message = sync.pending ? '文件夹备份等待确认'
    : sync.error || sync.status === 'needs-permission' ? '文件夹同步已暂停' : null;
  if (!message) return null;
  return <div role="status" className="fixed bottom-16 left-1/2 z-40 flex max-w-[95vw] -translate-x-1/2 items-center gap-3 rounded-(--radius-control) border border-(--border-chrome) bg-(--bg-chrome) px-3 py-2 text-sm shadow-(--shadow-popover)">
    <span>{message}</span>
    <button type="button" onClick={onOpen} className="text-(--accent-primary) underline focus-visible:outline-(--accent-primary)">查看备份</button>
  </div>;
}

function WorkspaceApp() {
  useToolbarTooltip();
  const canvasRef = useRef<HTMLDivElement>(null);
  const hydrate = useWorkspaceStore(s => s.hydrateFromIDB);
  const hydrated = useWorkspaceStore(s => s.hydrated);
  const failed = useWorkspaceStore(s => s.saveStatus === 'error');
  const [panel, setPanel] = useState<Panel | null>(null);
  const [unsorted, setUnsorted] = useState<{ open: boolean; cardId?: string }>({ open: false });
  const recent = useRef<string[]>([]);
  useEffect(() => {
    if (!hydrated) return;
    return useWorkspaceStore.subscribe((state, previous) => {
      const id = state.selectedCardIds.length === 1 && state.selectedCardIds !== previous.selectedCardIds
        ? state.selectedCardIds[0] : undefined;
      const card = id && state.cards[id];
      const key = card ? (card.type === 'board' ? 'board:' + card.targetBoardId : 'card:' + card.id)
        : state.activeBoardId !== previous.activeBoardId ? 'board:' + state.activeBoardId : null;
      if (key) recent.current = [key, ...recent.current.filter(item => item !== key)].slice(0, 8);
    });
  }, [hydrated]);
  const openSearch = useCallback(() => setPanel({ name: 'search' }), []);
  const openUnsorted = useCallback((cardId?: string) => {
    setPanel(null);
    setUnsorted(prev => cardId ? { open: true, cardId } : { open: !prev.open });
  }, []);
  const closeUnsorted = useCallback(() => setUnsorted({ open: false }), []);
  const close = () => setPanel(null);
  useEffect(() => { void hydrate().catch(() => {}); }, [hydrate]);
  useEffect(() => {
    if (!hydrated) return;
    void hydrateLocalFolderSync().catch(() => {});
    return startLocalFolderAutoSync();
  }, [hydrated]);

  if (!hydrated) return <main className="dot-grid grid h-dvh place-content-center gap-2 text-center text-sm">
    <p role="status">{failed ? '本地存储不可用，请重试' : '正在打开工作区…'}</p>
    {failed && <button onClick={() => void hydrate().catch(() => {})}>重试</button>}
  </main>;
  return <>
    <WorkspaceCanvas canvasRef={canvasRef} onOpenSearch={openSearch} onOpenBackup={() => setPanel({ name: 'backup' })}
      onOpenUnsorted={() => openUnsorted()} onOpenTrash={() => setPanel({ name: 'trash' })}
      unsortedOpen={unsorted.open} unsortedSelectedId={unsorted.cardId} onCloseUnsorted={closeUnsorted} />
    {panel?.name === 'search' && <SearchModal recent={recent.current} canvasRef={canvasRef} onClose={close} onUnsorted={openUnsorted} />}
    {panel?.name === 'backup' && <BackupModal onClose={close} />}
    {panel?.name === 'trash' && <TrashDrawer onClose={close} />}
    {!panel && <FolderSyncNotice onOpen={() => setPanel({ name: 'backup' })} />}
    <PwaUpdateBanner />
  </>;
}

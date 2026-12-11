import { useCallback, useEffect, useRef, useState } from 'react';
import { hydrateLocalFolderSync, startLocalFolderAutoSync } from './lib/localFolderSync';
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

function WorkspaceApp() {
  const canvasRef = useRef<HTMLDivElement>(null);
  const hydrate = useWorkspaceStore(s => s.hydrateFromIDB);
  const hydrated = useWorkspaceStore(s => s.hydrated);
  const failed = useWorkspaceStore(s => s.saveStatus === 'error');
  const [panel, setPanel] = useState<Panel | null>(null);
  const [unsorted, setUnsorted] = useState<{ open: boolean; cardId?: string }>({ open: false });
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
    {panel?.name === 'search' && <SearchModal canvasRef={canvasRef} onClose={close} onUnsorted={openUnsorted} />}
    {panel?.name === 'backup' && <BackupModal onClose={close} />}
    {panel?.name === 'trash' && <TrashDrawer onClose={close} />}
    <PwaUpdateBanner />
  </>;
}

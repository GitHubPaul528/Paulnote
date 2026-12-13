import { useEffect, useState } from 'react';
import { CircleArrowUp } from 'lucide-react';
import { usePwaUpdate } from '../../lib/pwa';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { WorkspaceDialog } from '../workspace/WorkspaceCanvas';

function busyEditing() {
  return typeof document !== 'undefined' && Boolean(document.querySelector(
    'dialog[open], input:focus, textarea:focus, [contenteditable="true"]:focus',
  ));
}

export function PwaUpdateBanner() {
  const { open, notes, applying, error, dismissUpdate, applyUpdate } = usePwaUpdate();
  const status = useWorkspaceStore(s => s.saveStatus);
  const [ready, setReady] = useState(() => open && !busyEditing());
  useEffect(() => {
    if (!open) { setReady(false); return; }
    if (!busyEditing()) { setReady(true); return; }
    const timer = setInterval(() => {
      if (busyEditing()) return;
      clearInterval(timer);
      setReady(true);
    }, 400);
    return () => clearInterval(timer);
  }, [open]);
  if (!open || !ready) return null;
  return <WorkspaceDialog title="发现新版本" icon={CircleArrowUp} busy={applying} onClose={dismissUpdate}>
    <div className="rounded-xl bg-(--bg-column-slot) p-4">
      <h3 className="mb-2 text-ui font-semibold">本次更新</h3>
      {notes.length ? <ul className="list-disc space-y-2 pl-4 text-ui leading-relaxed marker:text-(--accent-primary)">
        {notes.map((note, i) => <li key={i}>{note}</li>)}
      </ul> : <p className="text-ui text-(--text-secondary)">新版本已就绪，暂未收到更新说明。</p>}
    </div>
    <p role="status" className="my-4 text-ui text-(--text-secondary)">
      {error || (status === 'error' ? '本地保存失败，请先备份工作区。' : status !== 'saved'
        ? '正在等待本地保存完成…' : '更新将刷新页面。也可以稍后从顶部的圆形上箭头查看更新。')}
    </p>
    <div className="flex flex-wrap justify-end gap-2">
      <button className="dialog-action" disabled={applying} onClick={dismissUpdate}>暂不更新</button>
      <button className="dialog-action dialog-primary" disabled={applying || status !== 'saved'}
        onClick={() => { if (useWorkspaceStore.getState().saveStatus === 'saved') applyUpdate(); }}>
        {applying ? '正在更新…' : '立即更新'}
      </button>
    </div>
  </WorkspaceDialog>;
}

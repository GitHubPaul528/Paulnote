import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { LayoutGrid, X } from 'lucide-react';
import { catalog, coverURL, prepareBoardScene } from '../../lib/boardSnapshot';
import type { Scene } from '../../lib/boardScenes';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';

const button =
  'shrink-0 rounded-(--radius-control) px-2 py-1 hover:bg-(--bg-hover) focus-visible:outline-(--accent-primary) disabled:opacity-50';
const categories = ['全部', ...new Set(catalog.scenes.map((scene) => scene.category))];

export function BoardSceneGallery({ boardId }: { boardId: string }) {
  const modal = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('全部');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (open) modal.current?.showModal();
  }, [open]);
  const matches = catalog.scenes.filter(
    (s) =>
      (category === '全部' || category === s.category) &&
      [s.name, s.category, s.board.title, s.description]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  async function create(scene: Scene, mode: 'copy' | 'structure') {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const plan = await prepareBoardScene(scene, mode, boardId);
      const result = await useWorkspaceStore.getState().commitBoardScene(plan);
      if (!result.ok) throw Error(result.error);
      modal.current?.close();
    } catch {
      setError('无法创建副本，请检查本地存储空间和模板资源。');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        className={button + ' flex items-center gap-1 text-ui text-(--text-primary)'}
        onClick={() => setOpen(true)}
      >
        <LayoutGrid size={15} />
        模板库
      </button>
      {open &&
        createPortal(
          <dialog
            ref={modal}
            aria-label="看板模板库"
            aria-busy={busy}
            onCancel={(e) => {
              if (busy) e.preventDefault();
            }}
            onClose={() => {
              setOpen(false);
              setError('');
              setQuery('');
              setCategory('全部');
            }}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Escape' && !busy) {
                e.preventDefault();
                modal.current?.close();
              }
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            className="m-auto max-h-[86dvh] w-[min(960px,94vw)] overflow-auto rounded-(--radius-card) border border-(--border-chrome) bg-(--bg-chrome) text-ui text-(--text-primary) shadow-(--shadow-card) backdrop:bg-(--text-primary)/25"
          >
            <header className="sticky top-0 z-10 flex flex-wrap items-center gap-2 bg-(--bg-chrome) p-4">
              <h2 className="mr-auto text-base font-semibold">看板模板库</h2>
              <input
                type="search"
                autoFocus
                aria-label="搜索模板"
                placeholder="搜索模板"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-2/5 rounded-(--radius-control) border border-(--border-chrome) bg-(--bg-card) px-3 py-1.5"
              />
              <button aria-label="关闭" className={button} disabled={busy} onClick={() => modal.current?.close()}>
                <X size={18} />
              </button>
              <div className="flex w-full flex-wrap gap-1">
                {categories.map((c) => (
                  <button
                    className={
                      button + ' aria-pressed:bg-(--accent-primary-soft) aria-pressed:text-(--accent-primary)'
                    }
                    key={c}
                    aria-pressed={c === category}
                    onClick={() => setCategory(c)}
                  >
                    {c}
                  </button>
                ))}
              </div>
              {error && <p role="alert">{error}</p>}
            </header>
            <div className="grid gap-4 px-4 pb-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,208px),1fr))]">
              {matches.map((s) => (
                <article
                  key={'scene:' + s.id}
                  data-scene={s.id}
                  className="max-w-80 overflow-hidden rounded-(--radius-card) border border-(--border-chrome) bg-(--bg-card)"
                >
                  {s.cover && (
                    <img
                      className="aspect-[2/1] w-full object-cover"
                      src={coverURL(s)}
                      alt={s.assets[s.cover].alt}
                    />
                  )}
                  <h3 className="px-3 pt-3 font-semibold">{s.name}</h3>
                  <p className="truncate px-3 text-meta text-(--text-secondary)">{s.board.title}</p>
                  <div className="flex justify-between p-2">
                    <button
                      className={button + ' text-(--accent-primary)'}
                      disabled={busy}
                      onClick={() => create(s, 'copy')}
                    >
                      打开副本
                    </button>
                    <button className={button} disabled={busy} onClick={() => create(s, 'structure')}>
                      仅用结构
                    </button>
                  </div>
                </article>
              ))}
              {!matches.length && <p role="status">没有匹配的模板</p>}
            </div>
            {catalog.errors.map((message) => (
              <p key={message} role="alert" className="p-3 text-meta">
                {message}
              </p>
            ))}
          </dialog>,
          document.body,
        )}
    </>
  );
}

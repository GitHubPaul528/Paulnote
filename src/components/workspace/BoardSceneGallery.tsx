import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, LayoutGrid, Search, X } from 'lucide-react';
import { catalog, coverURL, prepareBoardScene, type ScenePlan } from '../../lib/boardSnapshot';
import type { Scene } from '../../lib/boardScenes';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { BoardScenePreview } from './BoardScenePreview';

const button = 'cursor-pointer shrink-0 rounded-lg px-2 py-1.5 hover:bg-(--bg-hover) focus-visible:outline-(--accent-primary) disabled:opacity-50';
const categories = ['全部', ...new Set(catalog.scenes.map(scene => scene.category))];
const modes = [['copy', '保留示例内容'], ['structure', '仅保留布局']] as const;

export function BoardSceneGallery({ boardId }: { boardId: string }) {
  const modal = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const previous = useRef<{ scroll: number; button: HTMLButtonElement } | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('全部');
  const [scene, setScene] = useState<Scene>();
  const [mode, setMode] = useState<'copy' | 'structure'>('copy');
  const [plan, setPlan] = useState<ScenePlan>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (open) modal.current?.showModal();
  }, [open]);
  useEffect(() => {
    if (!scene) {
      if (previous.current && list.current) {
        list.current.scrollTop = previous.current.scroll;
        previous.current.button.focus({ preventScroll: true });
        previous.current = null;
      }
      return;
    }
    let live = true;
    prepareBoardScene(scene, mode, boardId).then(
      value => { if (live) setPlan(value); },
      () => { if (live) setError('无法预览此模板，请检查模板资源。'); },
    );
    return () => { live = false; };
  }, [scene, mode, boardId]);
  const matches = catalog.scenes.filter(s =>
    (category === '全部' || category === s.category) &&
    [s.name, s.category, s.board.title, s.description].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  );
  function resetPreview() {
    setScene(undefined);
    setPlan(undefined);
    setMode('copy');
    setError('');
  }
  async function create() {
    if (busy || !plan) return;
    setBusy(true);
    setError('');
    try {
      const result = await useWorkspaceStore.getState().commitBoardScene(plan);
      if (!result.ok) throw Error(result.error);
      modal.current?.close();
    } catch {
      setError('无法创建看板，请检查本地存储空间和模板资源。');
    } finally {
      setBusy(false);
    }
  }
  return <>
    <button type="button" aria-haspopup="dialog" className={button + ' flex items-center gap-1 text-ui'} onClick={() => setOpen(true)}>
      <LayoutGrid size={15} />模板库
    </button>
    {open && createPortal(
      <dialog ref={modal} aria-label={scene ? '模板预览' : '看板模板库'} aria-busy={busy}
        onCancel={e => { if (busy || scene) e.preventDefault(); if (!busy && scene) resetPreview(); }}
        onClose={() => {
          previous.current = null;
          resetPreview();
          setOpen(false);
          setQuery('');
          setCategory('全部');
        }}
        onKeyDown={e => {
          e.stopPropagation();
          if (e.key === 'Escape') {
            e.preventDefault();
            if (!busy) scene ? resetPreview() : modal.current?.close();
          }
        }}
        onPointerDown={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()} onPaste={e => e.stopPropagation()}
        className="dialog-surface fixed inset-0 m-auto h-[min(84dvh,760px)] w-[min(1040px,94vw)] max-w-none">
        <div className="flex shrink-0 items-center gap-2 px-4 pt-4 pb-3 sm:px-6 sm:pt-5 sm:pb-4">
          {scene && <button autoFocus className="dialog-close" aria-label="返回模板库" disabled={busy} onClick={resetPreview}><ArrowLeft size={18}/></button>}
          <h2 className="mr-auto truncate text-panel font-semibold outline-none" tabIndex={-1}>{scene?.name ?? '看板模板库'}</h2>
          {scene ? <span className="mr-auto hidden truncate text-(--text-secondary) sm:block">{scene.board.title}</span> :
            <label className="dialog-input flex w-[48%] items-center gap-2 text-(--text-secondary) sm:w-64">
              <Search size={15} className="shrink-0"/>
              <input type="search" aria-label="搜索模板" placeholder="搜索模板" value={query}
                onChange={e => { setQuery(e.target.value); list.current?.scrollTo(0, 0); }}
                className="min-w-0 flex-1 bg-transparent text-(--text-primary) outline-none"/>
            </label>}
          <button className="dialog-close" aria-label="关闭" disabled={busy} onClick={() => modal.current?.close()}><X size={18}/></button>
        </div>
        <div hidden={!!scene} className="shrink-0 border-b border-(--border-chrome) px-4 sm:px-6">
          <div className="flex gap-5">
            {categories.map(c => <button key={c} aria-pressed={c === category}
              className="cursor-pointer border-b-2 border-transparent px-0.5 pt-1 pb-3 text-(--text-secondary) hover:text-(--text-primary) aria-pressed:border-(--accent-primary) aria-pressed:font-semibold aria-pressed:text-(--accent-primary)"
              onClick={() => { setCategory(c); list.current?.scrollTo(0, 0); }}>{c}</button>)}
          </div>
        </div>
        <div hidden={!!scene} ref={list} className="[scrollbar-width:thin] min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6">
          <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-4">
            {matches.map(s => <article key={s.id} data-scene={s.id} className="min-w-0">
              <button aria-label={'预览' + s.name} className="group block w-full cursor-pointer rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--accent-primary)"
                onClick={e => {
                  previous.current = { scroll: list.current?.scrollTop ?? 0, button: e.currentTarget };
                  setScene(s);
                }}>
                <span className="block aspect-[1.9] overflow-hidden rounded-lg bg-(--bg-column-slot)">
                  {s.cover && <img className="size-full object-cover motion-safe:transition-transform motion-safe:duration-200 group-hover:scale-105" src={coverURL(s)} alt=""/>}
                </span>
                <span className="mt-2.5 block truncate font-semibold group-hover:text-(--accent-primary)">{s.name}</span>
                <span className="mt-0.5 block truncate text-meta text-(--text-secondary)">{s.board.title}</span>
              </button>
            </article>)}
          </div>
          {!matches.length && <p role="status" className="py-14 text-center text-(--text-secondary)">没有匹配的模板</p>}
          {catalog.errors.map(message => <p key={message} role="alert" className="p-3 text-meta">{message}</p>)}
        </div>
        {scene && <>
          {plan ? <BoardScenePreview key={plan.board.id} plan={plan}/> : <div className="dot-grid grid flex-1 place-items-center">{!error && '正在加载…'}</div>}
          {error && <p role="alert" className="px-4 pt-2 text-(--accent-danger)">{error}</p>}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 p-3 sm:px-6 sm:py-4">
            <div role="group" aria-label="创建方式" className="flex rounded-lg bg-(--bg-column-slot) p-0.5">
              {modes.map(([value, title]) => <button key={value} data-mode={value} aria-pressed={mode === value}
                className={button + ' text-(--text-secondary) aria-pressed:bg-(--bg-card) aria-pressed:text-(--text-primary) aria-pressed:shadow-(--shadow-card)'}
                disabled={busy} onClick={() => {
                  if (mode === value) return;
                  setPlan(undefined);
                  setError('');
                  setMode(value);
                }}>{title}</button>)}
            </div>
            <button data-create-scene className="dialog-action dialog-primary ml-auto" disabled={busy || !plan} onClick={create}>{busy ? '创建中…' : '创建看板'}</button>
          </div>
        </>}
      </dialog>, document.body)}
  </>;
}

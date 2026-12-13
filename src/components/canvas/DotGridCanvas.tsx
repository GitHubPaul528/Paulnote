import { useEffect, useState, useLayoutEffect, useRef, type ReactNode, type MouseEvent } from 'react';
import { Hand, Inbox, MousePointer2 } from 'lucide-react';
import { canvasPoint, isCanvasBackground, useCanvasViewport, type CanvasRef } from '../../hooks/useCanvasViewport';
import { useExternalDrop } from '../../hooks/useExternalDrop';
import { useKeyboardShortcuts } from '../../hooks/useKeyboardShortcuts';
import { getWorkspaceMeta, setWorkspaceMeta } from '../../lib/idb';
import { snapToGrid } from '../../lib/geometry';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { localizeImageError } from '../chrome/uiCopy';
import { BoardSceneGallery } from '../workspace/BoardSceneGallery';
import { compressImageBlob } from '../../lib/imageCompress';
import { putAsset, deleteAsset } from '../../lib/idb';
import { BoardTemplateStrip } from '../workspace/BoardTemplateStrip';
import { SelectionBox } from './SelectionBox';

interface CanvasProps {
  canvasRef: CanvasRef;
  onOpenSearch: () => void;
  onOpenUnsorted: () => void;
  children?: ReactNode;
  overlay?: ReactNode;
  drawMode?: boolean;
}

const pill = 'absolute z-10 flex items-center gap-2 rounded-full border border-(--border-chrome) bg-(--bg-chrome) px-3 py-1 text-ui tabular-nums shadow-(--shadow-card)';

export function DotGridCanvas({ canvasRef, children, overlay, onOpenUnsorted, onOpenSearch, drawMode }: CanvasProps) {
  const spaceHeld = useKeyboardShortcuts(onOpenSearch);
  const [panDefault, setPanDefault] = useState(false);
  const changed = useRef(false);
  useEffect(() => {
    let live = true;
    void getWorkspaceMeta<boolean>('canvasPanDefault').then(value => {
      if (live && !changed.current) setPanDefault(value === true);
    }).catch(() => {});
    return () => { live = false; };
  }, []);
  function chooseMode(pan: boolean) {
    changed.current = true;
    setPanDefault(pan);
    canvasRef.current?.focus({ preventScroll: true });
    void setWorkspaceMeta('canvasPanDefault', pan).catch(() => {});
  }
  const { viewport, panMode, panning, selectionBox, pointerHandlers } = useCanvasViewport(canvasRef, spaceHeld, panDefault);
  const error = useExternalDrop(canvasRef);
  const unsorted = useWorkspaceStore(s => Object.values(s.cards).filter(card => card.boardId === 'unsorted' && card.columnId === null).length);
  const activeBoardId = useWorkspaceStore(s => s.activeBoardId);
  const showTemplates = useWorkspaceStore(s => s.activeBoardId !== 'home'
    && !Object.values(s.cards).some(card => card.boardId === s.activeBoardId));
  const { x, y, zoom } = viewport;
  const focusNote = useRef<string | null>(null);
  const selection = useWorkspaceStore(s => s.selectedCardIds);
  useLayoutEffect(() => {
    const id = focusNote.current;
    if (!id || !selection.includes(id)) return;
    focusNote.current = null;
    const card = canvasRef.current?.querySelector<HTMLElement>(`[data-card-id="${CSS.escape(id)}"]`);
    const editor = 'textarea, input, [contenteditable="true"], [role="textbox"]';
    (card?.matches(editor) ? card : card?.querySelector<HTMLElement>(editor))?.focus({ preventScroll: true });
  }, [canvasRef, selection]);

  function createNote(event: MouseEvent<HTMLDivElement>) {
    const root = event.currentTarget;
    if (!isCanvasBackground(event.target, root) || spaceHeld || event.shiftKey || panMode) return;
    const s = useWorkspaceStore.getState();
    const id = s.createCard('note', snapToGrid(canvasPoint(root, event.clientX, event.clientY)));
    focusNote.current = id;
    s.selectCards([id]);
  }
  return (
    <div ref={canvasRef} data-canvas-root="true" tabIndex={-1} aria-label="画布"
      className="dot-grid relative isolate size-full min-h-0 min-w-0 flex-1 touch-none overflow-hidden outline-none"
      style={{ cursor: panning ? 'grabbing' : panMode ? 'grab' : spaceHeld ? 'crosshair' : undefined,
        backgroundImage: zoom < 0.65 ? 'none' : `radial-gradient(var(--bg-canvas-dot) ${Math.max(1, zoom)}px, transparent ${Math.max(1, zoom)}px)`,
        backgroundPosition: `${x - 9 * zoom}px ${y - 9 * zoom}px`, backgroundSize: `${18 * zoom}px ${18 * zoom}px` }}
      onDoubleClick={createNote} {...pointerHandlers}>
      <div data-canvas-world="true" className="absolute inset-0 origin-top-left"
        style={{ transform: `translate3d(${x}px, ${y}px, 0) scale(${zoom})` }}>{children}</div>
      {selectionBox && <SelectionBox bounds={selectionBox} />}
      <button type="button" data-canvas-overlay className={pill + ' right-4 top-4 hover:bg-(--bg-hover)'} onClick={onOpenUnsorted}>
        <Inbox size={15} aria-hidden="true" />未整理（{unsorted} 张卡片）
      </button>
      {!drawMode && <div data-canvas-overlay className="tool-popover max-w-full overflow-x-auto absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 cursor-default items-center gap-0.5 p-1">
        <div role="group" aria-label="画布操作" className="flex gap-0.5">
          {([['框选', MousePointer2, false], ['拖动画布', Hand, true]] as const).map(([label, Icon, pan]) =>
            <button key={label} type="button" aria-label={label} aria-pressed={panMode === pan}
              title={label + '（按住空格临时切换）'} onClick={() => chooseMode(pan)}
              className="tool-choice grid size-7 cursor-pointer place-items-center rounded-(--radius-control) text-(--text-secondary) hover:bg-(--bg-hover) focus-visible:outline-(--accent-primary)">
              <Icon size={16} aria-hidden="true" />
            </button>)}
        </div>
        <BoardSceneGallery key={activeBoardId} boardId={activeBoardId} />
        <ReplaceImage />
        <ColumnDestination />
        <output className="mx-1.5 border-l border-(--border-chrome) pl-2.5 text-meta tabular-nums text-(--text-secondary)" aria-live="off">{Math.round(zoom * 100)}%</output>
      </div>}
      {showTemplates && <BoardTemplateStrip boardId={activeBoardId} />}
      {error && <p role="alert" data-canvas-overlay className="absolute bottom-4 left-4 rounded bg-(--bg-card) px-3 py-2 text-meta text-(--accent-danger)">{localizeImageError(error)}</p>}
      {overlay && <div data-canvas-overlay className="pointer-events-none absolute inset-0 [&>*]:pointer-events-auto">{overlay}</div>}
    </div>
  );
}

function ReplaceImage(){
  const card=useWorkspaceStore(s=>s.selectedCardIds.length===1?s.cards[s.selectedCardIds[0]]:null);
  const picker=useRef<HTMLInputElement>(null);
  const [failed,setFailed]=useState(false);
  if(card?.type!=='image'||!card.assetId) return null;
  return <>
    <button className="shrink-0 px-1 text-ui hover:bg-(--bg-hover)" onClick={()=>picker.current?.click()}>替换图片</button>
    <input hidden ref={picker} type="file" accept="image/*" aria-label="选择替换图片" onChange={async event=>{
      const file=event.target.files?.[0];
      event.target.value='';
      if(!file) return;
      setFailed(false);
      try{
        const blob=await compressImageBlob(file);
        const bitmap=await createImageBitmap(blob);
        const {width,height}=bitmap;
        bitmap.close();
        const id=crypto.randomUUID();
        await putAsset({id,blob,mimeType:blob.type,width,height,createdAt:Date.now()});
        const state=useWorkspaceStore.getState();
        if(state.cards[card.id]===card) state.updateCard(card.id,{assetId:id,naturalWidth:width,naturalHeight:height,annotations:undefined});
        const saved=useWorkspaceStore.getState().cards[card.id];
        if(saved?.type!=='image'||saved.assetId!==id){
          await deleteAsset(id);
          throw Error();
        }
      }catch{setFailed(true)}
    }}/>
    {failed&&<span role="alert">替换失败</span>}
  </>;
}

function ColumnDestination(){
  const card = useWorkspaceStore(s => s.selectedCardIds.length === 1 ? s.cards[s.selectedCardIds[0]] : null);
  const cards = useWorkspaceStore(s => s.cards);
  if (!card?.columnId || card.lockedPosition) return null;
  const columns = Object.values(cards).filter(c => c.boardId === card.boardId && c.type === 'column')
    .sort((a,b) => a.x - b.x);
  if (columns.length < 2) return null;
  return <select aria-label="移动到分栏" value={card.columnId} className="max-w-20 bg-(--bg-chrome) text-ui text-(--text-primary)"
    onChange={event => useWorkspaceStore.getState().moveCardToColumn(card.id, event.target.value, 0)}>
    {columns.map(c => c.type === 'column' && <option key={c.id} value={c.id}>{c.title || '未命名分栏'}</option>)}
  </select>;
}

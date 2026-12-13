import { CardPrompt } from './CardFields';
import { CardText, fieldStyle } from './FieldFormat';
import { DragFirstField, dragField } from './DragFirstField';
import { File, FileText, PanelTop } from 'lucide-react';
import { useEffect, useState, type MouseEvent } from 'react';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { DocumentCard as DocumentData } from '../../types/workspace';
import { CardFrame, toolButton, type CardProps } from './CardFrame';
import { DocumentEditorModal } from './DocumentEditorModal';

// Han / Kana / Hangul each count once. A Latin word (internal apostrophe or hyphen
// allowed) and a digit run each count once. Punctuation and whitespace do not.
const WORD_SOURCE = String.raw`[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]|[\p{Script=Latin}]+(?:['’-][\p{Script=Latin}]+)*|\p{Nd}+`;

export function countDocumentWords(body: string): number {
  const pattern = new RegExp(WORD_SOURCE, 'gu');
  let count = 0;
  while (pattern.exec(body)) count += 1;
  return count;
}

export function countDocumentChars(body: string): number {
  return Array.from(body).length;
}

export function nextDocumentViewMode(mode: DocumentData['viewMode']): DocumentData['viewMode'] {
  return mode === 'icon' ? 'card' : 'icon';
}

function documentTitle(title: string) {
  return title.trim() ? title : '未命名文档';
}

export function DocumentCard({ card, ...frame }: CardProps<DocumentData>) {
  const stored = useWorkspaceStore(state => state.cards[card.id]);
  const current = stored?.type === 'document' ? stored : card;
  const [editing, setEditing] = useState(false);
  const words = countDocumentWords(current.body);
  const named = current.title.trim().length > 0;

  useEffect(() => {
    if (stored?.type !== 'document') setEditing(false);
  }, [stored]);

  function openEditor(event: MouseEvent) {
    const target = event.target;
    if (target instanceof Element && target.closest('input, textarea, button, a, select')) return;
    event.preventDefault();
    event.stopPropagation();
    setEditing(true);
  }

  const titleClass = 'truncate card-title' + (named ? '' : ' text-(--text-muted)');
  const countClass = 'text-meta text-(--text-muted) tabular-nums';

  return <CardFrame card={current} {...frame} actions={
    <button type="button" className={toolButton}
      aria-label={current.viewMode === 'icon' ? '卡片视图' : '图标视图'}
      data-tooltip={current.viewMode === 'icon' ? '卡片视图' : '图标视图'}
      onClick={() => useWorkspaceStore.getState().updateCard(current.id, { viewMode: nextDocumentViewMode(current.viewMode) })}>
      {current.viewMode === 'icon' ? <PanelTop size={14} /> : <File size={14} />}
    </button>
  }>
    <div data-card-primary data-document-view={current.viewMode} className="select-none" onDoubleClick={openEditor}>
      {current.viewMode === 'icon' ? <div title="双击编辑" className="flex items-center gap-2.5 px-2.5 py-2">
        <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-(--radius-control) bg-(--bg-column-slot) text-(--text-secondary)">
          <FileText size={18} />
        </span>
        <span className="min-w-0 flex-1">
          <span style={fieldStyle(current.titleStyle)} className={'block ' + titleClass}><span className="field-mark">{documentTitle(current.title)}</span></span>
          <span className={'mt-0.5 block ' + countClass}>{words} 字</span>
        </span>
      </div> : <div className="flex flex-col">
        <div title="双击编辑" className="m-2 min-h-24 overflow-hidden rounded-sm bg-(--bg-column-slot) px-3 py-2.5">
          {current.body.trim()
            ? <p className="line-clamp-6 text-body break-words whitespace-pre-wrap text-(--text-primary) [overflow-wrap:anywhere]">{current.body}</p>
            : <div className="grid min-h-[76px] place-items-center"><CardPrompt icon={FileText}>双击开始写作</CardPrompt></div>}
        </div>
        <footer className="flex items-start gap-2 border-t border-(--border-card) px-2.5 py-2">
          <FileText size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-(--text-secondary)" />
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
              <span style={fieldStyle(current.titleStyle)} className={'min-w-0 flex-auto ' + titleClass}><span className="field-mark">{documentTitle(current.title)}</span></span>
              <span className={'shrink-0 ' + countClass}>{words} 字</span>
            </div>
            <DragFirstField className="cursor-grab mt-0.5">
              <CardText card={current}>
                <input aria-label="备注" style={fieldStyle(current.textStyle)} placeholder="添加说明" value={current.caption ?? ''}
                  className={dragField + ' card-caption'}
                  onChange={event => useWorkspaceStore.getState().updateCard(current.id, { caption: event.target.value })}
                  onDoubleClick={event => event.stopPropagation()} />
              </CardText>
            </DragFirstField>
          </div>
        </footer>
      </div>}
    </div>
    {editing && stored?.type === 'document' && <DocumentEditorModal card={stored} onClose={() => setEditing(false)} />}
  </CardFrame>;
}

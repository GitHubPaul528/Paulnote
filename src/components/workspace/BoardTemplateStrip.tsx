import { applyBoardTemplate, BOARD_TEMPLATES, type BoardTemplateId } from '../../lib/boardTemplates';
import type { BoardId } from '../../types/workspace';

export function BoardTemplateStrip({ boardId }: { boardId: BoardId }) {
  function apply(templateId: BoardTemplateId) {
    applyBoardTemplate(boardId, templateId);
  }
  return <div role="region" aria-label="快速套用模板" data-canvas-overlay
    className="absolute bottom-14 left-1/2 z-10 flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-1 overflow-x-auto rounded-(--radius-control) border border-(--border-chrome) bg-(--bg-chrome) px-2.5 py-1.5 text-ui text-(--text-secondary) shadow-(--shadow-card)"
    onPointerDown={event => event.stopPropagation()}>
    <span className="shrink-0">快速套用模板：</span>
    {BOARD_TEMPLATES.map(template =>
      <button key={'layout:'+template.id} type="button" onClick={() => apply(template.id)}
        className="shrink-0 rounded-(--radius-control) px-2 py-1 text-(--text-primary) hover:bg-(--bg-hover) focus-visible:outline-(--accent-primary)">
        {template.title}
      </button>)}
  </div>;
}

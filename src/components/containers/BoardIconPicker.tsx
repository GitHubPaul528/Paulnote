import { ShadeButton } from '../cards/ShadeButton';
import { contrastInk } from '../../lib/colorUtils';
import { isHex, shades } from '../../lib/shades';
import { positionCardPopover } from '../cards/positionCardPopover';
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { ImageOff } from 'lucide-react';
import { compressImageBlob } from '../../lib/imageCompress';
import { deleteAsset, getAssetObjectURL, putAsset } from '../../lib/idb';
import {
  BOARD_ICON_CATEGORIES, BOARD_ICON_COLOR_LABELS, BOARD_ICON_COLOR_PRESETS, EMOJI_PRESETS, TEXT_DIGITS, TEXT_LETTERS,
  TEXT_PRESETS, boardIconValue, emojiIconValue, resolveBoardColorStyle, resolveBoardIcon, searchBoardIcons, textIconValue,
  type BoardIconCategory, type BoardIconEntry, type EmojiPreset, type ResolvedBoardIcon,
} from '../../lib/boardIcons';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { Board } from '../../types/workspace';

type TabId = 'featured' | 'library' | 'text' | 'emoji' | 'upload';
type LibraryFilter = BoardIconCategory | 'all';

const tabs: { id: TabId; label: string }[] = [
  { id: 'featured', label: '推荐' },
  { id: 'library', label: '图标库' },
  { id: 'text', label: '字母与数字' },
  { id: 'emoji', label: 'Emoji' },
  { id: 'upload', label: '上传图片' },
];

const option = 'grid size-7 place-items-center rounded-[var(--radius-control)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)] aria-pressed:outline-2 aria-pressed:outline-[var(--accent-primary)]';
const field = 'dialog-input flex-1';

const quietButton = 'shrink-0 rounded-[var(--radius-control)] px-2 py-1 text-ui text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)]';

function readColorInputValue(iconColor: string): string | null {
  const resolved = resolveBoardColorStyle(iconColor);
  if (resolved.charCodeAt(0) === 35 && resolved.length === 7) return resolved;
  if (typeof document === 'undefined') return null;
  const probe = document.createElement('span');
  probe.style.backgroundColor = resolved;
  document.body.appendChild(probe);
  const computed = getComputedStyle(probe).backgroundColor;
  probe.remove();
  const match = computed.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/);
  if (!match) return null;
  const hex = match.slice(1, 4).map(channel => {
    const value = Math.round(Number(channel));
    return Number.isFinite(value) && value >= 0 && value <= 255 ? value.toString(16).padStart(2, '0') : '';
  }).join('');
  return hex.length === 6 ? '#' + hex : null;
}

function AssetGlyph({ assetId }: { assetId: string }) {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let active = true;
    getAssetObjectURL(assetId).then(
      value => { if (active) setUrl(value); },
      () => { if (active) setUrl(null); },
    );
    return () => { active = false; };
  }, [assetId]);
  if (url) return <img src={url} alt="" draggable={false} className="absolute inset-0 size-full object-cover" />;
  if (url === null) return <ImageOff size={16} aria-hidden="true" />;
  return null;
}

function Glyph({ resolved, size }: { resolved: ResolvedBoardIcon; size: 'md' | 'lg' }) {
  if (resolved.kind === 'lucide') {
    const Icon = resolved.Icon;
    return <Icon size={size === 'lg' ? 30 : 22} aria-hidden="true" />;
  }
  if (resolved.kind === 'emoji') {
    return <span className={(size === 'lg' ? 'text-[28px]' : 'text-[20px]') + ' leading-none'}>{resolved.value}</span>;
  }
  if (resolved.kind === 'text') {
    const cls = size === 'lg'
      ? (resolved.value.length > 1 ? 'text-[15px]' : 'text-[22px]')
      : (resolved.value.length > 1 ? 'text-xs' : 'text-[16px]');
    return <span className={'font-semibold leading-none ' + cls}>{resolved.value}</span>;
  }
  return <AssetGlyph assetId={resolved.assetId} />;
}

function IconChoice({ entry, pressed, onPick }: { entry: BoardIconEntry; pressed: boolean; onPick: (entry: BoardIconEntry) => void }) {
  const Icon = entry.Icon;
  return <button type="button" title={entry.label} aria-label={entry.label} aria-pressed={pressed} className={option}
    onClick={() => onPick(entry)}>
    <Icon size={17} aria-hidden="true" />
  </button>;
}

function matchesQuery(parts: readonly string[], query: string) {
  if (!query) return true;
  return parts.join('\n').toLowerCase().includes(query);
}

export function BoardIconPicker({ board, size = 'md', dropActive = false, dropPulseKey = null, requireSelected = false, cardSelected = false }: {
  board: Board;
  size?: 'md' | 'lg';
  dropActive?: boolean;
  dropPulseKey?: number | null;
  requireSelected?: boolean;
  cardSelected?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<TabId>('featured');
  const [library, setLibrary] = useState<LibraryFilter>('all');
  const [query, setQuery] = useState('');
  const [draftColor, setDraftColor] = useState<string | null>(null);
  const [pickerHex, setPickerHex] = useState<string | null>(null);
  const [textDraft, setTextDraft] = useState('');
  const [emojiDraft, setEmojiDraft] = useState('');
  const [textError, setTextError] = useState('');
  const [emojiError, setEmojiError] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [uploading, setUploading] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const downPos = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const wasSelectedOnDown = useRef(false);
  const openTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const colorInput = useRef<HTMLInputElement>(null);
  const colorDirty = useRef(false);
  const panelId = useId();
  const updateBoard = useWorkspaceStore(s => s.updateBoard);
  const shownColor = draftColor ?? board.iconColor;
  const resolved = resolveBoardIcon(board.icon);
  const needle = query.trim().toLowerCase();
  const category = tab === 'library'
    ? (library === 'all' ? undefined : library)
    : (query.trim() ? undefined : '推荐');
  const icons = tab === 'featured' || tab === 'library' ? searchBoardIcons(query, category) : [];
  const emojis = EMOJI_PRESETS.filter(preset => matchesQuery([preset.value, preset.label, ...preset.keywords], needle));
  const digits = TEXT_DIGITS.filter(digit => matchesQuery([digit], needle));
  const letters = TEXT_LETTERS.filter(letter => matchesQuery([letter.toLowerCase()], needle));
  const shortcuts = TEXT_PRESETS.filter(preset => matchesQuery([preset.toLowerCase()], needle));

  function cancelPendingOpen() {
    if (openTimer.current) {
      clearTimeout(openTimer.current);
      openTimer.current = null;
    }
  }

  useEffect(() => () => cancelPendingOpen(), []);
  useEffect(() => {
    if (requireSelected && !cardSelected) cancelPendingOpen();
  }, [requireSelected, cardSelected]);

  useEffect(() => {
    if (!open) return;
    search.current?.focus({ preventScroll: true });
    function outside(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (anchor.current?.contains(target) || panel.current?.contains(target)) return;
      setOpen(false);
    }
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    const node = panel.current;
    const button = trigger.current;
    if (!node || !button) return;
    return positionCardPopover(button, node, 'start');
  }, [open]);

  useLayoutEffect(() => {
    if (!open || colorDirty.current) return;
    setPickerHex(readColorInputValue(board.iconColor));
  }, [open, board.iconColor]);

  useEffect(() => {
    const input = colorInput.current;
    if (!open || !input) return;
    function commit() {
      if (!colorDirty.current || !input) return;
      const next = resolveBoardColorStyle(input.value);
      colorDirty.current = false;
      setDraftColor(null);
      if (next.charCodeAt(0) === 35 && next !== board.iconColor.toLowerCase()) updateBoard(board.id, { iconColor: next });
    }
    input.addEventListener('change', commit);
    return () => input.removeEventListener('change', commit);
  }, [open, pickerHex, board.iconColor, board.id, updateBoard]);

  function closeFromEscape(event: ReactKeyboardEvent) {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  function pickIcon(entry: BoardIconEntry) {
    updateBoard(board.id, { icon: boardIconValue(entry) });
  }

  function pickText(value: string) {
    const stored = textIconValue(value);
    if (!stored) return;
    updateBoard(board.id, { icon: stored });
    setTextError('');
  }

  function applyText() {
    const stored = textIconValue(textDraft);
    if (!stored) {
      setTextError('请输入 1 到 2 个字母或数字');
      return;
    }
    updateBoard(board.id, { icon: stored });
    setTextError('');
  }

  function pickEmoji(preset: EmojiPreset) {
    const stored = emojiIconValue(preset.value);
    if (!stored) return;
    updateBoard(board.id, { icon: stored });
    setEmojiError('');
  }

  function applyEmoji() {
    const stored = emojiIconValue(emojiDraft);
    if (!stored) {
      setEmojiError('请输入一个表情');
      return;
    }
    updateBoard(board.id, { icon: stored });
    setEmojiError('');
  }

  function commitColor(value: string) {
    if (!colorDirty.current) return;
    const next = resolveBoardColorStyle(value);
    colorDirty.current = false;
    setDraftColor(null);
    if (next.charCodeAt(0) === 35 && next !== board.iconColor.toLowerCase()) updateBoard(board.id, { iconColor: next });
  }

  function onColorInput(event: FormEvent<HTMLInputElement>) {
    colorDirty.current = true;
    setDraftColor(event.currentTarget.value);
    setPickerHex(event.currentTarget.value);
  }

  async function upload(file: File) {
    if (!file.type.startsWith('image/')) {
      setUploadError('请选择图片');
      return;
    }
  setUploadError('');
  setUploading(true);
  let created: string | undefined;
  try {
    const blob = await compressImageBlob(file, { maxEdge: 256, quality: 0.82, minBytesToCompress: 0 });
    const decoded = URL.createObjectURL(blob);
    try {
      const image = new Image();
      image.src = decoded;
      await image.decode();
      if (!image.naturalWidth || !image.naturalHeight) throw new Error('invalid image');
      created = crypto.randomUUID();
      await putAsset({
        id: created, mimeType: blob.type || file.type || 'image/png', blob,
        width: image.naturalWidth, height: image.naturalHeight, createdAt: Date.now(),
      });
      updateBoard(board.id, { icon: 'asset:' + created });
      created = undefined;
    } finally {
      URL.revokeObjectURL(decoded);
    }
  } catch {
    if (created) await deleteAsset(created).catch(() => {});
    setUploadError('无法读取这张图片');
  } finally {
    setUploading(false);
  }
}

  const dialog = <div ref={panel} id={panelId} role="dialog" aria-label="更换图标与颜色"
    className="tool-popover fixed z-50 flex max-h-[min(34rem,calc(100dvh-1rem))] w-[28rem] max-w-[calc(100vw-1rem)] flex-col gap-3 overflow-auto overscroll-contain p-4"
    onKeyDown={closeFromEscape}
    onPointerDown={event => event.stopPropagation()}
    onWheel={event => event.stopPropagation()}
    onDoubleClick={event => event.stopPropagation()}>
    <input ref={search} aria-label="搜索图标" placeholder="搜索图标..." value={query}
      onChange={event => setQuery(event.target.value)} className={field + ' w-full flex-none'} />
    <div className="flex min-h-40 flex-1 gap-3">
      <div role="tablist" aria-label="图标分类" className="flex w-24 shrink-0 flex-col gap-1 overflow-y-auto border-r border-(--border-chrome) pr-1">
        {tabs.map(item => <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} aria-controls={panelId + '-panel'}
          className="rounded-[var(--radius-control)] px-2 py-1.5 text-left text-ui text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)] aria-selected:bg-[var(--accent-primary-soft)] aria-selected:text-[var(--text-primary)]"
          onClick={() => setTab(item.id)}>{item.label}</button>)}
      </div>
      <div id={panelId + '-panel'} role="tabpanel" className="flex min-w-0 flex-1 flex-col overflow-y-auto">
        {tab === 'library' && <div role="group" aria-label="图标库分类" className="mb-1 flex flex-wrap gap-1">
          <button type="button" aria-pressed={library === 'all'} className={quietButton + ' tool-choice'}
            onClick={() => setLibrary('all')}>全部</button>
          {BOARD_ICON_CATEGORIES.map(item => <button key={item} type="button" aria-pressed={library === item}
            className={quietButton + ' tool-choice'}
            onClick={() => setLibrary(item)}>{item}</button>)}
        </div>}
        <div className="max-h-56 overflow-y-auto overscroll-contain">
          {(tab === 'featured' || tab === 'library') && (icons.length ? <div role="group" aria-label="图标" className="grid grid-cols-[repeat(auto-fill,minmax(2rem,1fr))] justify-items-center gap-1 p-0.5">
            {icons.map(entry => <IconChoice key={entry.name} entry={entry} pressed={resolved.kind === 'lucide' && resolved.name === entry.name} onPick={pickIcon} />)}
          </div> : <p className="px-1 py-6 text-center text-meta text-[var(--text-muted)]">没有匹配的图标</p>)}
          {tab === 'text' && <div className="flex flex-col gap-2">
            <div className="flex gap-1">
              <input aria-label="自定义字母或数字" placeholder="1 到 2 个字符" value={textDraft}
                onChange={event => { setTextDraft(event.target.value); setTextError(''); }}
                onKeyDown={event => { if (!event.nativeEvent.isComposing && event.key === 'Enter') { event.preventDefault(); applyText(); } }}
                className={field} />
              <button type="button" className={quietButton} onClick={applyText}>使用</button>
            </div>
            {textError && <p role="alert" className="text-meta text-[var(--accent-danger)]">{textError}</p>}
            {shortcuts.length > 0 && <div>
              <div className="mb-1 text-meta text-[var(--text-muted)]">快捷</div>
              <div className="flex flex-wrap gap-1">{shortcuts.map(preset => <TextChoice key={preset} value={preset} color={shownColor}
                pressed={resolved.kind === 'text' && resolved.value === preset} onPick={pickText} />)}</div>
            </div>}
            {digits.length > 0 && <div>
              <div className="mb-1 text-meta text-[var(--text-muted)]">数字</div>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(2rem,1fr))] justify-items-center gap-1 p-0.5">{digits.map(digit => <TextChoice key={digit} value={digit} color={shownColor}
                pressed={resolved.kind === 'text' && resolved.value === digit} onPick={pickText} />)}</div>
            </div>}
            {letters.length > 0 && <div>
              <div className="mb-1 text-meta text-[var(--text-muted)]">字母</div>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(2rem,1fr))] justify-items-center gap-1 p-0.5">{letters.map(letter => <TextChoice key={letter} value={letter} color={shownColor}
                pressed={resolved.kind === 'text' && resolved.value === letter} onPick={pickText} />)}</div>
            </div>}
            {shortcuts.length + digits.length + letters.length === 0 && <p className="px-1 py-6 text-center text-meta text-[var(--text-muted)]">没有匹配的图标</p>}
          </div>}
          {tab === 'emoji' && <div className="flex flex-col gap-2">
            <div className="flex gap-1">
              <input aria-label="自定义表情" placeholder="输入一个表情" value={emojiDraft}
                onChange={event => { setEmojiDraft(event.target.value); setEmojiError(''); }}
                onKeyDown={event => { if (!event.nativeEvent.isComposing && event.key === 'Enter') { event.preventDefault(); applyEmoji(); } }}
                className={field} />
              <button type="button" className={quietButton} onClick={applyEmoji}>使用</button>
            </div>
            {emojiError && <p role="alert" className="text-meta text-[var(--accent-danger)]">{emojiError}</p>}
            {emojis.length ? <div role="group" aria-label="表情" className="grid grid-cols-[repeat(auto-fill,minmax(2rem,1fr))] justify-items-center gap-1 p-0.5">
              {emojis.map(preset => <button key={preset.value} type="button" title={preset.label} aria-label={preset.label}
                aria-pressed={resolved.kind === 'emoji' && resolved.value === preset.value} className={option + ' text-[16px]'}
                onClick={() => pickEmoji(preset)}>{preset.value}</button>)}
            </div> : <p className="px-1 py-6 text-center text-meta text-[var(--text-muted)]">没有匹配的图标</p>}
          </div>}
          {tab === 'upload' && <div className="flex flex-col items-start gap-2 p-1">
            <label className="inline-flex cursor-pointer items-center rounded-[var(--radius-control)] border border-[var(--border-card)] px-3 py-2 text-ui text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]">
              {uploading ? '正在处理…' : '选择图片'}
              <input type="file" accept="image/*" disabled={uploading} className="sr-only"
                onChange={event => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) void upload(file);
                }} />
            </label>
            {uploadError && <p role="alert" className="text-meta text-[var(--accent-danger)]">{uploadError}</p>}
          </div>}
        </div>
      </div>
    </div>
    <div role="group" aria-label="颜色" className="flex flex-wrap items-center gap-1 border-t border-(--border-chrome) pt-3">
      {BOARD_ICON_COLOR_PRESETS.map(color => <ShadeButton key={color} type="button" aria-label={BOARD_ICON_COLOR_LABELS[color]}
        tones={shades[color]} selected={board.iconColor}
        onShade={iconColor => { setDraftColor(null); updateBoard(board.id, { iconColor }); }}
        aria-pressed={board.iconColor === color} title={BOARD_ICON_COLOR_LABELS[color]}
        className="grid size-7 cursor-pointer place-items-center rounded-full hover:bg-(--bg-hover) aria-pressed:outline-2 aria-pressed:outline-(--accent-primary) focus-visible:outline-(--accent-primary)"
        onPointerDown={() => { colorDirty.current = false; }}
        onClick={() => { setDraftColor(null); updateBoard(board.id, { iconColor: color }); }}>
        <span className="size-5 rounded-full" style={{ backgroundColor: 'var(--icon-' + color + ')' }} />
      </ShadeButton>)}
      <label className="ml-auto flex items-center gap-1 text-ui text-[var(--text-secondary)]">
        自定义颜色
        {pickerHex && <input ref={colorInput} type="color" aria-label="自定义颜色" value={pickerHex}
          onInput={onColorInput} onBlur={event => commitColor(event.currentTarget.value)}
          className="size-5 cursor-pointer overflow-hidden rounded-full border border-(--border-card) bg-transparent p-0 [&::-moz-color-swatch]:border-none [&::-webkit-color-swatch]:border-none [&::-webkit-color-swatch-wrapper]:p-0" />}
      </label>
    </div>
  </div>;

  return <div ref={anchor} className="relative shrink-0" onKeyDown={closeFromEscape}
    onBlur={event => {
      const next = event.relatedTarget;
      if (next instanceof Node && (event.currentTarget.contains(next) || panel.current?.contains(next))) return;
      setOpen(false);
    }}>
    <button ref={trigger} type="button" data-drag-handle="true" data-board-icon-target="true" aria-label="更换图标与颜色" aria-haspopup="dialog" aria-expanded={open}
      aria-controls={open ? panelId : undefined}
      title={requireSelected ? (cardSelected ? '点击更换图标与颜色 · 双击进入看板' : '单击选中 · 双击进入看板') : '更换图标与颜色'}
      onPointerDown={event => {
        downPos.current = { x: event.clientX, y: event.clientY };
        dragged.current = false;
        wasSelectedOnDown.current = cardSelected;
      }}
      onPointerMove={event => {
        if (downPos.current && Math.hypot(event.clientX - downPos.current.x, event.clientY - downPos.current.y) >= 4) {
          dragged.current = true;
          cancelPendingOpen();
        }
      }}
      onClick={event => {
        if (dragged.current) { dragged.current = false; downPos.current = null; return; }
        downPos.current = null;
        if (event.detail >= 2) {
          cancelPendingOpen();
          return;
        }
        if (requireSelected && event.detail > 0) {
          if (!wasSelectedOnDown.current) {
            cancelPendingOpen();
            trigger.current?.closest<HTMLElement>('[data-card-id]')?.focus({ preventScroll: true });
            return;
          }
          if (open) {
            cancelPendingOpen();
            setOpen(false);
            return;
          }
          cancelPendingOpen();
          openTimer.current = setTimeout(() => {
            openTimer.current = null;
            setOpen(true);
          }, 180);
          return;
        }
        cancelPendingOpen();
        setOpen(value => !value);
      }}
      onDoubleClick={event => {
        event.preventDefault();
        cancelPendingOpen();
        setOpen(false);
      }}
      className={'relative grid cursor-pointer place-items-center overflow-hidden text-[var(--bg-card)] motion-safe:transition-[transform,box-shadow] motion-safe:duration-150 motion-safe:ease-[cubic-bezier(0.22,1,0.36,1)] ' +
        (size === 'lg'
          ? 'size-16 rounded-[14px] shadow-[var(--shadow-card)] group-hover/board:shadow-[var(--shadow-card-hover)] '
          : 'size-11 rounded-[10px] ') +
        (dropActive
          ? 'scale-110 ring-2 ring-[var(--accent-primary)] ring-offset-2 ring-offset-[var(--bg-canvas)] shadow-[var(--shadow-card-drag)] '
          : requireSelected && cardSelected
            ? 'hover:ring-2 hover:ring-[var(--accent-primary)]/45 hover:ring-offset-2 hover:ring-offset-[var(--bg-canvas)] '
            : '') +
        (dropPulseKey ? 'board-drop-accept ' : '')}
      style={{ backgroundColor: resolveBoardColorStyle(shownColor),
        color: isHex(shownColor) ? 'var(--swatch-ink-' + contrastInk(shownColor) + ')' : undefined }}>
      <Glyph resolved={resolved} size={size} />
    </button>
    {dropActive && (
      <span aria-hidden="true"
        className={'board-drop-halo pointer-events-none absolute -inset-1.5 border-2 border-[var(--accent-primary)] ' +
          (size === 'lg' ? 'rounded-[18px]' : 'rounded-[14px]')} />
    )}
    {dropPulseKey !== null && (
      <span key={dropPulseKey} aria-hidden="true"
        className={'board-drop-ripple pointer-events-none absolute inset-0 border-2 border-[var(--accent-primary)] ' +
          (size === 'lg' ? 'rounded-[14px]' : 'rounded-[10px]')} />
    )}
    {open && typeof document !== 'undefined' && createPortal(dialog, document.body)}
  </div>;
}

function TextChoice({ value, color, pressed, onPick }: { value: string; color: string; pressed: boolean; onPick: (value: string) => void }) {
  return <button type="button" aria-label={value} aria-pressed={pressed}
    className="grid size-7 place-items-center rounded-[var(--radius-board-icon)] text-meta font-semibold text-[var(--bg-card)] focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)] aria-pressed:outline-2 aria-pressed:outline-[var(--bg-card)]"
    style={{ backgroundColor: resolveBoardColorStyle(color) }}
    onClick={() => onPick(value)}>{value}</button>;
}

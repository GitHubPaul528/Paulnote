import { Book, BookOpen, CodeXml, Folder } from 'lucide-react';
import { expect, it } from 'vitest';
import {
  BOARD_ICON_CATEGORIES, BOARD_ICON_COLOR_PRESETS, BOARD_ICONS, EMOJI_PRESETS, LEGACY_BOARD_ICON_NAMES, TEXT_DIGITS,
  TEXT_LETTERS, TEXT_PRESETS, boardIconValue, emojiIconValue, resolveBoardColorStyle, resolveBoardIcon, searchBoardIcons,
  textIconValue,
} from '../../src/lib/boardIcons';

const hex = (value: string) => '#' + value;

it('resolves the 14 legacy icon names onto their Lucide icons', () => {
  const resolved = Object.fromEntries(LEGACY_BOARD_ICON_NAMES.map(name => [name, resolveBoardIcon(name)]));
  for (const name of LEGACY_BOARD_ICON_NAMES) {
    expect(resolved[name]).toMatchObject({ kind: 'lucide' });
  }
  expect(resolved.folder).toMatchObject({ kind: 'lucide', name: 'folder', Icon: Folder });
  expect(resolved.book).toMatchObject({ kind: 'lucide', name: 'book-open', Icon: BookOpen });
  expect(resolved.music).toMatchObject({ kind: 'lucide', name: 'music' });
  expect(resolved.chef).toMatchObject({ kind: 'lucide', name: 'chef-hat' });
  expect(resolved.pen).toMatchObject({ kind: 'lucide', name: 'pen' });
  expect(resolved.palette).toMatchObject({ kind: 'lucide', name: 'palette' });
  expect(resolved.train).toMatchObject({ kind: 'lucide', name: 'train-front' });
  expect(resolved.tv).toMatchObject({ kind: 'lucide', name: 'tv' });
  expect(resolved.brain).toMatchObject({ kind: 'lucide', name: 'brain' });
  expect(resolved.footprints).toMatchObject({ kind: 'lucide', name: 'footprints' });
  expect(resolved.compass).toMatchObject({ kind: 'lucide', name: 'compass' });
  expect(resolved.code).toMatchObject({ kind: 'lucide', name: 'code-xml', Icon: CodeXml });
  expect(resolved.building).toMatchObject({ kind: 'lucide', name: 'building-2' });
  expect(resolved.star).toMatchObject({ kind: 'lucide', name: 'star' });
  expect(boardIconValue(BOARD_ICONS.find(icon => icon.name === 'book-open')!)).toBe('book');
  expect(boardIconValue(BOARD_ICONS.find(icon => icon.name === 'pizza')!)).toBe('lucide:pizza');
});

it('parses lucide, emoji, text, and asset icon values', () => {
  expect(resolveBoardIcon('lucide:book-open')).toMatchObject({ kind: 'lucide', name: 'book-open', Icon: BookOpen });
  expect(resolveBoardIcon('lucide:book')).toMatchObject({ kind: 'lucide', name: 'book', Icon: Book });
  expect(resolveBoardIcon('lucide:code')).toMatchObject({ kind: 'lucide', name: 'code-xml', Icon: CodeXml });
  expect(resolveBoardIcon('lucide:code-2')).toMatchObject({ kind: 'lucide', name: 'code-xml' });
  expect(resolveBoardIcon('lucide:missing')).toMatchObject({ kind: 'lucide', name: 'folder', Icon: Folder });
  expect(resolveBoardIcon('missing')).toMatchObject({ kind: 'lucide', name: 'folder' });

  expect(emojiIconValue('📚')).toBe('emoji:📚');
  expect(resolveBoardIcon('emoji:📚')).toEqual({ kind: 'emoji', value: '📚' });
  expect(resolveBoardIcon('emoji:\u2764\uFE0F')).toEqual({ kind: 'emoji', value: '\u2764\uFE0F' });
  expect(emojiIconValue('ab')).toBeNull();
  expect(resolveBoardIcon('emoji:ab')).toMatchObject({ kind: 'lucide', name: 'folder' });
  expect(resolveBoardIcon('emoji:📚📚')).toMatchObject({ kind: 'lucide', name: 'folder' });

  for (const value of [...TEXT_PRESETS, ...TEXT_DIGITS, ...TEXT_LETTERS]) {
    expect(textIconValue(value)).toBe('text:' + value);
    expect(resolveBoardIcon('text:' + value)).toEqual({ kind: 'text', value });
  }
  expect(textIconValue('ABC')).toBeNull();
  expect(resolveBoardIcon('text:')).toMatchObject({ kind: 'lucide', name: 'folder' });
  expect(resolveBoardIcon('text:A B')).toMatchObject({ kind: 'lucide', name: 'folder' });

  const assetId = '123e4567-e89b-12d3-a456-426614174000';
  expect(resolveBoardIcon('asset:' + assetId)).toEqual({ kind: 'asset', assetId });
  expect(resolveBoardIcon('asset:' + 'a'.repeat(58))).toMatchObject({ kind: 'asset' });
  expect(resolveBoardIcon('asset:' + 'a'.repeat(59))).toMatchObject({ kind: 'lucide', name: 'folder' });
  expect(resolveBoardIcon('asset:constructor')).toMatchObject({ kind: 'lucide', name: 'folder' });
  expect(resolveBoardIcon('asset:')).toMatchObject({ kind: 'lucide', name: 'folder' });
});

it('searches icons in Chinese and English, including within one category', () => {
  expect(BOARD_ICONS.length).toBeGreaterThanOrEqual(100);
  expect(new Set(BOARD_ICONS.map(icon => icon.name)).size).toBe(BOARD_ICONS.length);
  for (const category of BOARD_ICON_CATEGORIES) {
    expect(searchBoardIcons('', category).length).toBeGreaterThanOrEqual(16);
  }
  expect(searchBoardIcons('', '推荐').map(icon => icon.name)).toContain('folder');
  expect(searchBoardIcons('', '推荐').map(icon => icon.name)).not.toContain('pizza');

  const books = searchBoardIcons('书').map(icon => icon.name);
  expect(books).toContain('book-open');
  expect(searchBoardIcons('BOOK').map(icon => icon.name)).toEqual(expect.arrayContaining(['book', 'book-open']));
  expect(searchBoardIcons('music').map(icon => icon.name)).toContain('music');
  expect(searchBoardIcons('代码').map(icon => icon.name)).toContain('code-xml');
  expect(searchBoardIcons('阅读', '知识写作').map(icon => icon.name)).toContain('book-open');
  expect(searchBoardIcons('阅读', '知识写作').map(icon => icon.name)).not.toContain('music');
  expect(searchBoardIcons('披萨', '生活饮食').map(icon => icon.name)).toEqual(['pizza']);
  expect(searchBoardIcons('代码', '生活饮食')).toEqual([]);
  expect(searchBoardIcons('不存在的图标')).toEqual([]);
  expect(EMOJI_PRESETS.length).toBeGreaterThanOrEqual(24);
});

it('resolves studio presets and custom hex colors, and rejects everything else', () => {
  for (const preset of BOARD_ICON_COLOR_PRESETS) {
    expect(resolveBoardColorStyle(preset)).toBe('var(--icon-' + preset + ')');
  }
  expect(resolveBoardColorStyle(hex('D96B7C'))).toBe(hex('d96b7c'));
  expect(resolveBoardColorStyle(hex('aabbcc'))).toBe(hex('aabbcc'));
  expect(resolveBoardColorStyle(hex('fff'))).toBe('var(--icon-slate)');
  expect(resolveBoardColorStyle(hex('gggggg'))).toBe('var(--icon-slate)');
  expect(resolveBoardColorStyle('Slate')).toBe('var(--icon-slate)');
  expect(resolveBoardColorStyle('red')).toBe('var(--icon-slate)');
  expect(resolveBoardColorStyle('slate);color:red')).toBe('var(--icon-slate)');
  expect(resolveBoardColorStyle('')).toBe('var(--icon-slate)');
});

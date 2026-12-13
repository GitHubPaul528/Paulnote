import { cardTypeLabel } from '../components/chrome/uiCopy';
import type { WorkspaceSearchEntry } from './workspaceSearch';

export interface SearchConditions {
  tags: string[];
  types: string[];
  createdToday: boolean;
  dueToday: boolean;
}

const typeLabels = Object.values(cardTypeLabel);

function folded(value: string) {
  return value.trim().toLocaleLowerCase();
}

function pushUnique(list: string[], value: string) {
  const key = folded(value);
  if (key && !list.some(item => folded(item) === key)) list.push(value.trim());
}

export function typeLabelFromToken(token: string) {
  const match = /^type:(.+)$/i.exec(token);
  if (!match) return null;
  const label = match[1].trim();
  return typeLabels.find(name => folded(name) === folded(label)) ?? null;
}

export function parseSearchQuery(query: string): { text: string; conditions: SearchConditions } {
  const tags: string[] = [];
  const types: string[] = [];
  let createdToday = false;
  let dueToday = false;
  const kept: string[] = [];
  for (const token of tokens(query)) {
    if (token === '今天') { createdToday = true; continue; }
    if (token === '到期') { dueToday = true; continue; }
    const tag = tagValue(token);
    if (tag) {
      pushUnique(tags, tag);
      continue;
    }
    const typeLabel = typeLabelFromToken(token);
    if (typeLabel) { pushUnique(types, typeLabel); continue; }
    kept.push(token);
  }
  return { text: kept.join(' '), conditions: { tags, types, createdToday, dueToday } };
}

export function hasSearchConditions(conditions: SearchConditions) {
  return conditions.createdToday || conditions.dueToday || conditions.tags.length > 0 || conditions.types.length > 0;
}

// Bare #RRGGBB stays full text. Quoting forces an exact tag even for HEX names.
const hexCode = /^#[0-9a-f]{6}$/i;

function tokens(query: string): string[] {
  return query.match(/#"(?:[^"\\]|\\.)*"(?=\s|$)|\S+/gu) ?? [];
}

function tagValue(token: string) {
  if (!token.startsWith('#') || hexCode.test(token)) return '';
  if (!token.startsWith('#"')) return token.slice(1);
  try {
    return JSON.parse(token.slice(1)) as string;
  } catch {
    return ''; // Keep incomplete quoted input searchable as text.
  }
}

export function toggleTagToken(query: string, tag: string) {
  const name = tag.trim();
  if (!name) return query;
  const parts = tokens(query);
  const key = folded(name);
  const rest = parts.filter(part => folded(tagValue(part)) !== key);
  if (rest.length !== parts.length) return rest.join(' ');
  const quote = /[\s"\\]/.test(name) || hexCode.test('#' + name);
  return [...parts, '#' + (quote ? JSON.stringify(name) : name)].join(' ');
}

/** A card has one type, so picking another type replaces the previous type token. */
export function toggleTypeToken(query: string, label: string) {
  const token = 'type:' + label;
  const parts = tokens(query);
  const has = parts.some(part => folded(part) === folded(token));
  const rest = parts.filter(part => typeLabelFromToken(part) === null);
  return (has ? rest : [...rest, token]).join(' ');
}

export function toggleDateToken(query: string, token: '今天' | '到期') {
  const parts = tokens(query);
  return (parts.includes(token) ? parts.filter(part => part !== token) : [...parts, token]).join(' ');
}

export function conditionTokens(query: string) {
  return tokens(query).filter(part => !parseSearchQuery(part).text).join(' ');
}

export function clearSearchConditions(query: string) {
  return parseSearchQuery(query).text;
}

export function searchFacets(entries: WorkspaceSearchEntry[]) {
  const types = new Set<string>();
  const tags = new Map<string, string>();
  for (const entry of entries) {
    types.add(entry.facet.typeLabel);
    for (const tag of entry.facet.tags) {
      const trimmed = tag.trim();
      const key = folded(trimmed);
      if (key && !tags.has(key)) tags.set(key, trimmed);
    }
  }
  const sort = (a: string, b: string) => a.localeCompare(b, 'zh');
  return { types: [...types].sort(sort), tags: [...tags.values()].sort(sort) };
}

function sameLocalDay(timestamp: number, now: Date) {
  if (!Number.isFinite(timestamp)) return false;
  const date = new Date(timestamp);
  return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
}

function localDayKey(now: Date) {
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return now.getFullYear() + '-' + month + '-' + day;
}

export function filterSearchIndex(entries: WorkspaceSearchEntry[], conditions: SearchConditions, now = new Date()) {
  if (!hasSearchConditions(conditions)) return entries;
  const dueOn = localDayKey(now);
  const tags = conditions.tags.map(folded);
  return entries.filter(entry => {
    if (conditions.createdToday && !sameLocalDay(entry.facet.createdAt, now)) return false;
    if (conditions.dueToday && !entry.facet.dueDates.includes(dueOn)) return false;
    // Two type tokens intersect: one card cannot be both.
    if (conditions.types.length && !conditions.types.every(type => entry.facet.typeLabel === type)) return false;
    if (!tags.length) return true;
    const owned = new Set(entry.facet.tags.map(tag => folded(tag)));
    return tags.every(tag => owned.has(tag));
  });
}

import type { MediaEmbed } from '../lib/mediaEmbed';
import { lookupMediaTitle } from '../lib/mediaTitle';
import { useWorkspaceStore } from './useWorkspaceStore';

const pending = new Map<string, symbol>();

/** Invalidate any in-flight title lookup for a card after manual edit, source replacement, or local upload. */
export function cancelMediaTitleLookup(id: string) {
  pending.delete(id);
}

// The card is already saved. A slow response must never overwrite edits or a replacement.
export async function fillMediaTitle(id: string, embed: MediaEmbed) {
  const token = Symbol();
  pending.set(id, token);
  let title = '';
  try {
    title = await lookupMediaTitle(embed);
  } catch {
    title = '';
  }
  if (pending.get(id) !== token) return;
  pending.delete(id);
  if (!title) return;
  useWorkspaceStore.getState().applyPastedMediaTitle(id, embed.sourceUrl, title);
}

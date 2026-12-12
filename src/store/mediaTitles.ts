import { resolveMediaLink, type MediaEmbed } from '../lib/mediaEmbed';
import { lookupMediaTitle } from '../lib/mediaTitle';
import { useWorkspaceStore } from './useWorkspaceStore';

const pending = new Map<string, symbol>();

// The card is already saved. A slow response must never overwrite edits or a replacement.
export async function fillMediaTitle(id: string, embed: MediaEmbed) {
  const token = Symbol();
  pending.set(id, token);
  const title = await lookupMediaTitle(embed);
  if (pending.get(id) !== token) return;
  pending.delete(id);
  const state = useWorkspaceStore.getState();
  const card = state.cards[id];
  if (!title || (card?.type !== 'media' && card?.type !== 'link') || !card.autoTitle || card.title ||
      resolveMediaLink(card.url)?.sourceUrl !== embed.sourceUrl) return;
  state.updateCard(id, { title });
}

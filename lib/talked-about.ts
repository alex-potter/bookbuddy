/** Tells people who are in a chapter from those its characters only talk about. */

import type { Character } from '@/types';
import { areNamesakes, isSameEntity } from './ai-shared';
import { actors } from './missing-people';
import { narration } from './narration';
import { nameParts, TITLES } from './names';
import { isRealPlace } from './place-tree';

/**
 * A test for whether the narrator names someone. False means the chapter only
 * mentions them in conversation, so it can't show where they are.
 */
export function namedByNarrator(text: string): (c: Pick<Character, 'name' | 'aliases'>) => boolean {
  const words = new Set((narration(text).toLowerCase().replace(/[’‘]/g, "'").match(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu) ?? []).flatMap((w) => [w, w.replace(/'s$/, ''), ...w.split('-')]));
  return (c) => [c.name, ...(c.aliases ?? [])].some((n) => {
    const parts = nameParts(n);
    if (parts.length) return parts.some((p) => words.has(p));
    // "The captain", "Jim's mother": known by a description.
    const all = n.toLowerCase().replace(/[’‘]/g, "'").split(/[^\p{L}'-]+/u).filter((w) => w.length > 2 && w !== 'the');
    return all.length > 0 && all.every((w) => words.has(w) || (TITLES.has(w) && all.length > 1));
  });
}

/** What the model itself says of somebody who isn't there. */
const MENTIONED = /^(?:(?:is|was|are|were|has been|gets?) )?(?:only |briefly |indirectly |also )?(?:mention(?:ed|s)|referred to|referenced|discussed|talked about|remembered|recalled|quoted|described|spoken of|named|listed)\b/i;
const FROM_AFAR = /\b(?:messag(?:es?|ed|ing)|communicat(?:es?|ed|ing)|coordinat\w*|chats?|contact(?:s|ed)|checks in|calls?|called|speaks?|spoke|talks?|sends?|sent|warns?|warned|reports?|reported|advises|appears?|provides?|hosts?)\b.{0,60}?\b(?:chat|comms?|terminal|radio|video|screen|message|messages|messaging|recap|recording|broadcast|transmission|connection|link|off-screen|remotely)\b|^(?:\p{Lu}[\p{L}'’.-]*\s){0,3}(?:messag|communicat)(?:es|ed)\b/iu;
const LEFT = /\b(?:leaves?|left|leaving|depart\w*|escap\w*|fle(?:es|d|eing)|vanish\w*|disappear\w*|abduct\w*|kidnap\w*|taken|takes? off|missing|lost|captured|gone|abandon\w*|runs? away|ran away|sets? (?:off|out)|travel\w*)\b/i;
/** What they do comes first in the note: "prepares the ship for an emergency departure" isn't leaving. */
const hasLeft = (c: Character) => LEFT.test((c.recentEvents ?? '').split(/[,;.]| and | before | while /)[0]);
/** Whether nothing was learned about where they are. "Unknown" then only means that the chapter doesn't say. */
const isElsewhere = (c: Character, acts: boolean) => !isRealPlace(c.currentLocation) && !hasLeft(c) && (!acts || MENTIONED.test(c.recentEvents ?? '') || FROM_AFAR.test(c.recentEvents ?? ''));

/**
 * Leave known people where they were if the text only talks about them. The rest
 * of what it says, such as news of a death, still counts. Returns who that was.
 */
export function keepTalkedAbout(updated: Character[], known: Character[], text: string): { characters: Character[]; talkedAbout: Set<string> } {
  const isHere = namedByNarrator(text), acting = actors(text);
  const acts = (c: Pick<Character, 'name' | 'aliases'>) => [c.name, ...(c.aliases ?? [])].some((n) => nameParts(n).some((w) => acting.has(w)));
  const talkedAbout = new Set<string>();
  const everyone = [...known, ...updated];
  const characters = updated.map((c) => {
    const before = known.find((k) => k.name === c.name) ?? known.find((k) => isSameEntity(k, c) && !areNamesakes(k, c, everyone));
    // Whoever is new has no earlier place to keep.
    if (!before || isHere({ name: c.name, aliases: [...(c.aliases ?? []), before.name, ...(before.aliases ?? [])] })) {
      // The narrator can name someone who is far away, too: "Holden was on Ganymede", or a message from him.
      return before && isRealPlace(before.currentLocation) && isElsewhere(c, acts(c) || acts(before)) ? { ...c, currentLocation: before.currentLocation, stops: [] } : c;
    }
    talkedAbout.add(c.name);
    const news = c.status !== before.status;
    return { ...c, currentLocation: before.currentLocation, lastSeen: before.lastSeen, stops: [], recentEvents: news ? c.recentEvents : before.recentEvents };
  });
  return { characters, talkedAbout };
}

/**
 * JSON Schemas for model output. Providers that support constrained decoding
 * enforce these; the prompts still describe each field's meaning.
 */

import { PLACE_LINKS, PLACE_SIZES } from './place-tree';

type Schema = Record<string, unknown>;

const str: Schema = { type: 'string' };
const strings: Schema = { type: 'array', items: str };
const oneOf = (...values: string[]): Schema => ({ type: 'string', enum: values });
const list = (items: Schema): Schema => ({ type: 'array', items });
const obj = (properties: Record<string, Schema>, required = Object.keys(properties)): Schema =>
  ({ type: 'object', properties, required });

// Prompts allow bare entries for minor characters, so only the basics are required.
const character = obj({
  name: str,
  aliases: strings,
  importance: oneOf('main', 'secondary', 'minor'),
  status: oneOf('alive', 'dead', 'unknown', 'uncertain'),
  lastSeen: str,
  stops: strings,
  currentLocation: str,
  description: str,
  relationships: list(obj({ character: str, relationship: str })),
  recentEvents: str,
  narrator: { type: 'boolean' },
}, ['name', 'aliases', 'importance', 'status']);

const location = obj({
  name: str,
  aliases: strings,
  kind: str,
  size: oneOf(...PLACE_SIZES),
  parentQuote: str,
  parentLocation: str,
  moves: { type: 'boolean' },
  description: str,
  recentEvents: str,
  relationships: list(obj({ location: str, relationship: oneOf(...PLACE_LINKS) })),
}, ['name', 'kind', 'size', 'description']);

const arc = obj({
  name: str,
  status: oneOf('active', 'resolved', 'dormant'),
  characters: strings,
  summary: str,
});

/** Groups whose children must be chosen from the given names. */
export const groupsJson = (field: string, names: string[]) =>
  obj({ [field]: list(obj({ name: str, children: list(oneOf(...names)), summary: str })) });

export const FULL_JSON = obj({ characters: list(character), locations: list(location), arcs: list(arc), summary: str });
export const ARCS_JSON = obj({ updatedArcs: list(arc) });
export const LAST_SCENE_JSON = obj({ people: list(obj({ name: str, quote: str, how: oneOf('in person', 'from elsewhere', 'mentioned'), place: str })) });
export const FATES_JSON = obj({ fates: list(obj({ name: str, quote: str, fate: oneOf('dead', 'alive', 'unclear') })) });
export const MOMENTS_JSON = obj({ moments: list(obj({ quote: str, what: str, place: str, people: strings })) });
export const DELTA_JSON = obj({
  updatedCharacters: list(character),
  updatedLocations: list(location),
  updatedArcs: list(arc),
  summary: str,
});

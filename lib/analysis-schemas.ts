/**
 * JSON Schemas for model output. Providers that support constrained decoding
 * enforce these; the prompts still describe each field's meaning.
 */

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
  currentLocation: str,
  description: str,
  relationships: list(obj({ character: str, relationship: str })),
  recentEvents: str,
}, ['name', 'aliases', 'importance', 'status']);

const location = obj({
  name: str,
  aliases: strings,
  description: str,
  recentEvents: str,
  relationships: list(obj({ location: str, relationship: str })),
}, ['name', 'description']);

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
export const DELTA_JSON = obj({
  updatedCharacters: list(character),
  updatedLocations: list(location),
  updatedArcs: list(arc),
  summary: str,
});

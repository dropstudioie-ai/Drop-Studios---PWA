// What a cartoon avatar is drawn from. Kept in sync with src/lib/cartoonAvatar.ts.
export const OPTIONS = {
  skin: ['porcelain', 'fair', 'light', 'medium', 'olive', 'tan', 'brown', 'dark', 'deep'],
  hair_colour: ['black', 'dark_brown', 'brown', 'light_brown', 'auburn', 'ginger', 'blonde', 'platinum', 'grey', 'white', 'pink', 'blue', 'purple', 'green', 'red'],
  hair_style: ['bald', 'buzz', 'short', 'quiff', 'curly_short', 'afro', 'locs', 'braids', 'long_straight', 'long_wavy', 'long_curly', 'ponytail', 'bun', 'bob'],
  head_covering: ['none', 'cap', 'beanie', 'headscarf'],
  covering_colour: ['black', 'white', 'grey', 'red', 'orange', 'yellow', 'green', 'blue', 'navy', 'purple', 'pink', 'brown', 'beige'],
  facial_hair: ['none', 'stubble', 'moustache', 'goatee', 'beard'],
  glasses: ['none', 'glasses', 'sunglasses'],
  eye_colour: ['dark_brown', 'brown', 'hazel', 'green', 'blue', 'grey'],
} as const;

type Opt<K extends keyof typeof OPTIONS> = (typeof OPTIONS)[K][number];
export interface Traits {
  skin: Opt<'skin'>; hair_colour: Opt<'hair_colour'>; hair_style: Opt<'hair_style'>;
  head_covering: Opt<'head_covering'>; covering_colour: Opt<'covering_colour'>;
  facial_hair: Opt<'facial_hair'>; glasses: Opt<'glasses'>; eye_colour: Opt<'eye_colour'>;
  earrings: boolean; freckles: boolean;
}

const enumProp = (k: keyof typeof OPTIONS) => ({ type: 'string', enum: [...OPTIONS[k]] });
export const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['face_found', 'skin', 'hair_colour', 'hair_style', 'head_covering', 'covering_colour', 'facial_hair', 'glasses', 'eye_colour', 'earrings', 'freckles'],
  properties: {
    face_found: { type: 'boolean' },
    skin: enumProp('skin'), hair_colour: enumProp('hair_colour'), hair_style: enumProp('hair_style'),
    head_covering: enumProp('head_covering'), covering_colour: enumProp('covering_colour'),
    facial_hair: enumProp('facial_hair'), glasses: enumProp('glasses'), eye_colour: enumProp('eye_colour'),
    earrings: { type: 'boolean' }, freckles: { type: 'boolean' },
  },
};

export const PROMPT = `This is a dance studio member's own profile photo. We draw a friendly cartoon character inspired by it for their year-in-review video.
Pick the options that best match what is visible: skin tone, hair colour and style, anything on the head, facial hair, glasses, eye colour, earrings and freckles.
Describe only what you can see. Do not guess age, gender or ethnicity, and do not identify the person.
If a hat, cap or scarf hides the hair, set head_covering and its colour, and still pick the most likely hair_style from any hair that shows.
Set face_found to false if there is no single clear human face (a group, a logo, a pet, a drawing), and fill the other fields with any valid option.`;

/** Checks the model's answer: every field must be one of the options. Returns null when no face was found. */
export function parseTraits(raw: unknown): Traits | null {
  const o = raw as Record<string, unknown> | null;
  if (!o || o.face_found !== true) return null;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(OPTIONS) as (keyof typeof OPTIONS)[]) {
    const v = o[k];
    if (typeof v !== 'string' || !(OPTIONS[k] as readonly string[]).includes(v)) return null;
    out[k] = v;
  }
  out.earrings = o.earrings === true; out.freckles = o.freckles === true;
  return out as unknown as Traits;
}

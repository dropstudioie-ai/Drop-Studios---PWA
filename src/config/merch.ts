/** Drop merch catalogue. Preview only for now: nothing here is sold yet. */
const MEDIA = `${import.meta.env.VITE_SUPABASE_URL}/storage/v1/object/public/assistant-media/merch`;

export type MerchCategory = 'crew' | 'clothing' | 'accessories' | 'keepsakes';

export type MerchOption =
  | { kind: 'choice'; id: string; label: string; values: { value: string; label: string; extraCents?: number; hint?: string }[] }
  | { kind: 'text'; id: string; label: string; placeholder: string; maxLength: number; extraCents?: number; optional?: boolean }
  | { kind: 'photo'; id: string; label: string; hint: string };

export interface MerchProduct {
  id: string;
  category: MerchCategory;
  name: string;
  blurb: string;
  priceCents: number;
  image?: string;
  /** More photos, shown in the product sheet. */
  gallery?: string[];
  /** Drawn in the app instead of a photo (clothing). */
  art?: 'tee' | 'slim-tee' | 'hoodie';
  /** Units on the shelf per "colour|size". Missing means made to order. */
  stock?: Record<string, number>;
  badge?: string;
  madeToOrder?: string;
  options: MerchOption[];
}

export const CATEGORIES: { id: MerchCategory | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'crew', label: 'Drop Crew figures' },
  { id: 'clothing', label: 'Clothing' },
  { id: 'accessories', label: 'Accessories' },
  { id: 'keepsakes', label: 'Keepsakes' },
];

export const TEACHERS = [
  { slug: 'jorginho', name: 'Jorginho' },
  { slug: 'alex', name: 'Alex' },
  { slug: 'ana', name: 'Ana' },
  { slug: 'humberto', name: 'Humberto' },
  { slug: 'joao', name: 'João' },
  { slug: 'talita', name: 'Talita' },
  { slug: 'vini', name: 'Vini' },
] as const;

export const figureImage = (slug: string) => `${MEDIA}/fig-${slug}.jpg`;

const FIGURE_SIZE: MerchOption = {
  kind: 'choice', id: 'size', label: 'Size', values: [
    { value: '6cm', label: '6 cm', hint: 'Fits in your hand' },
    { value: '8cm', label: '8 cm', extraCents: 1600, hint: 'More detail, our favourite' },
  ],
};
const GIFT_BOX: MerchOption = {
  kind: 'choice', id: 'box', label: 'Packaging', values: [
    { value: 'none', label: 'Standard' },
    { value: 'gift', label: 'Black gift box', extraCents: 400 },
  ],
};
const MADE = 'Made to order in full colour · ready in about 3 weeks';
const SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'].map((s) => ({ value: s, label: s }));

export const PRODUCTS: MerchProduct[] = [
  {
    id: 'my-figure', category: 'crew', name: 'Your own Drop figure', image: `${MEDIA}/crew.jpg`, badge: 'Personalised',
    blurb: 'Upload a photo of yourself dancing and we make you into a full-colour Drop figure, in your outfit and your pose, on a Drop base with your name.',
    priceCents: 4500, madeToOrder: 'Made from your photo · we send you a preview to approve · ready in about 4 weeks', options: [
      { kind: 'photo', id: 'photo', label: 'Your photo', hint: 'One person, full body, head to feet, in good light. Use a photo of yourself only. We use it just to make your figure.' },
      { kind: 'text', id: 'name', label: 'Name on the base', placeholder: 'e.g. MARIA', maxLength: 12 },
      FIGURE_SIZE, GIFT_BOX,
    ],
  },
  ...TEACHERS.map((t): MerchProduct => ({
    id: `figure-${t.slug}`, category: 'crew', name: `${t.name} figure`, image: figureImage(t.slug), badge: 'New',
    blurb: `Your teacher as a full-colour collectible on a Drop base with their name on the back.`,
    priceCents: 2900, madeToOrder: MADE, options: [FIGURE_SIZE, GIFT_BOX],
  })),
  {
    id: 'crew-set', category: 'crew', name: 'The full Drop Crew', image: `${MEDIA}/crew.jpg`, badge: 'Save 15%',
    blurb: 'All 7 teachers, side by side on your shelf.',
    priceCents: 17200, madeToOrder: MADE,
    options: [{ kind: 'choice', id: 'size', label: 'Size', values: [
      { value: '6cm', label: '6 cm', hint: '7 figures' },
      { value: '8cm', label: '8 cm', extraCents: 9500, hint: '7 figures' },
    ] }, GIFT_BOX],
  },
  {
    id: 'tee', category: 'clothing', name: 'Drop T-shirt', art: 'tee', badge: 'In stock',
    blurb: 'Classic relaxed-fit cotton tee with the Drop D on the chest. Made for class and after.',
    priceCents: 2500, stock: { 'white|L': 5, 'black|M': 4 }, options: [
      { kind: 'choice', id: 'colour', label: 'Colour', values: [{ value: 'black', label: 'Black' }, { value: 'white', label: 'White' }] },
      { kind: 'choice', id: 'size', label: 'Size', values: SIZES },
    ],
  },
  {
    id: 'slim-tee', category: 'clothing', name: 'Drop Slim T-shirt', art: 'slim-tee', badge: 'In stock',
    blurb: 'Fitted, slightly cropped tee with the Drop D on the chest. Great with high-waisted joggers.',
    priceCents: 2500, stock: { 'white|M': 3, 'black|S': 6 }, options: [
      { kind: 'choice', id: 'colour', label: 'Colour', values: [{ value: 'black', label: 'Black' }, { value: 'white', label: 'White' }] },
      { kind: 'choice', id: 'size', label: 'Size', values: SIZES },
    ],
  },
  {
    id: 'hoodie', category: 'clothing', name: 'Drop Hoodie', art: 'hoodie',
    blurb: 'Heavy cotton hoodie with orange trim, for warm-ups and cold Dublin nights.',
    priceCents: 4900, options: [
      { kind: 'choice', id: 'colour', label: 'Colour', values: [{ value: 'black', label: 'Black' }] },
      { kind: 'choice', id: 'size', label: 'Size', values: SIZES },
      { kind: 'text', id: 'name', label: 'Your name on the back', placeholder: 'e.g. MARIA', maxLength: 12, extraCents: 500, optional: true },
    ],
  },
  {
    id: 'bottle', category: 'accessories', name: 'Drop water bottle', badge: 'New',
    image: `${MEDIA}/bottle-black-white.jpg`,
    gallery: [`${MEDIA}/bottle-black-white.jpg`, `${MEDIA}/bottle-black.jpg`, `${MEDIA}/bottle-white.jpg`],
    blurb: 'Insulated stainless steel, 710 ml, with a straw lid and a magnetic phone ring on top to film your choreo. Black with a white D, or white with an orange D.',
    priceCents: 2500, madeToOrder: 'Pre-order · ready in about 3 weeks', options: [
      { kind: 'choice', id: 'colour', label: 'Colour', values: [
        { value: 'black', label: 'Black', hint: 'White D logo' },
        { value: 'white', label: 'White', hint: 'Orange D logo' },
      ] },
    ],
  },
  {
    id: 'shoe-charms', category: 'accessories', name: 'Drop shoe charms', badge: 'New',
    image: `${MEDIA}/charms-set.jpg`, gallery: [`${MEDIA}/charms-set.jpg`, `${MEDIA}/charms-back.jpg`],
    blurb: 'Clog charms with the Drop logos, printed in full colour. Each one has a button on the back that pushes into a clog hole. Small parts, not for children under 3.',
    priceCents: 500, madeToOrder: 'Printed to order · ready in about 1 week', options: [
      { kind: 'choice', id: 'style', label: 'Charm', values: [
        { value: 'icon', label: 'D icon', hint: 'Black tile' },
        { value: 'word', label: 'DROP', hint: 'Black pill' },
        { value: 'play', label: 'Play button', hint: 'Orange disc' },
        { value: 'dee', label: 'Orange D', hint: 'Orange tile' },
        { value: 'set', label: 'Set of 4', extraCents: 1100, hint: 'All four, save €4' },
      ] },
    ],
  },
  {
    id: 'hair-clips', category: 'accessories', name: 'Drop hair clips', badge: 'New',
    image: `${MEDIA}/clips-pair.jpg`, gallery: [`${MEDIA}/clips-pair.jpg`, `${MEDIA}/clip-claw.jpg`, `${MEDIA}/clip-bar.jpg`],
    blurb: 'Black hair clips with the Drop logo in white and orange. A claw clip to hold your hair up in class, and a logo clip to keep it out of your face.',
    priceCents: 1000, madeToOrder: 'Printed to order · ready in about 1 week', options: [
      { kind: 'choice', id: 'style', label: 'Clip', values: [
        { value: 'bar', label: 'Logo clip', hint: '6.4 cm · DROP wordmark' },
        { value: 'claw', label: 'Claw clip', extraCents: 400, hint: '8.5 cm · D logo' },
        { value: 'both', label: 'Both', extraCents: 1000, hint: 'Save €4' },
      ] },
    ],
  },
  {
    id: 'd-pins', category: 'accessories', name: 'Drop D pins', badge: 'New',
    image: `${MEDIA}/d-set.jpg`,
    gallery: [`${MEDIA}/d-set.jpg`, `${MEDIA}/d-pin.jpg`, `${MEDIA}/d-pinback.jpg`, `${MEDIA}/d-lace.jpg`, `${MEDIA}/d-bag.jpg`],
    blurb: 'The Drop D in white and orange on matte black. Pin it on your jacket, thread it on your sneaker laces or hang it on your bag.',
    priceCents: 600, madeToOrder: 'Printed to order · ready in about 1 week', options: [
      { kind: 'choice', id: 'style', label: 'Style', values: [
        { value: 'pin', label: 'Clothing pin', extraCents: 100, hint: '2.5 cm · two pin backs' },
        { value: 'lace', label: 'Sneaker charm', hint: '2.2 cm · threads on your laces' },
        { value: 'bag', label: 'Bag charm', extraCents: 100, hint: '3.2 cm · with split ring' },
      ] },
    ],
  },
  {
    id: 'charms', category: 'accessories', name: 'Bag & sneaker charm', image: `${MEDIA}/charms.jpg`,
    blurb: 'Clip it on your dance bag or trainers.', priceCents: 800, options: [
      { kind: 'choice', id: 'style', label: 'Style', values: [
        { value: 'logo', label: 'Drop logo' }, { value: 'heel', label: 'Heel' }, { value: 'sneaker', label: 'Sneaker' }, { value: 'heart', label: 'Orange heart' },
      ] },
    ],
  },
  {
    id: 'earrings', category: 'accessories', name: 'Drop earrings', image: `${MEDIA}/earrings.jpg`,
    blurb: 'Light, printed earrings on hypoallergenic hooks.', priceCents: 1200, options: [
      { kind: 'choice', id: 'style', label: 'Style', values: [{ value: 'heels', label: 'Logo + heels' }, { value: 'logo', label: 'Logo only' }] },
    ],
  },
  {
    id: 'phone-stand', category: 'accessories', name: 'Folding phone stand', badge: 'New',
    image: `${MEDIA}/phone-stand.jpg`, gallery: [`${MEDIA}/phone-stand.jpg`, `${MEDIA}/phone-stand-folded.jpg`],
    blurb: 'Film your choreo from the floor. Folds flat to 9 × 9 × 1.6 cm to slip into your bag. Fits phones with a case.',
    priceCents: 1500, madeToOrder: 'Printed to order · ready in about 1 week', options: [],
  },
  {
    id: 'mirror-holder', category: 'accessories', name: 'Mirror phone holder', badge: 'New',
    image: `${MEDIA}/mirror-holder.jpg`,
    blurb: 'Sticks to the studio mirror with a lever suction cup. Tilts, and turns for portrait or landscape. Fits phones 6.2–8.8 cm wide.',
    priceCents: 2400, madeToOrder: 'Printed to order · ready in about 1 week', options: [],
  },
  {
    id: 'medal', category: 'keepsakes', name: 'Milestone medal', image: `${MEDIA}/medal.jpg`,
    blurb: 'Celebrate your classes at Drop, with a Drop ribbon.', priceCents: 1500, options: [
      { kind: 'choice', id: 'milestone', label: 'Milestone', values: [{ value: '50', label: '50 classes' }, { value: '100', label: '100 classes' }, { value: '200', label: '200 classes' }] },
    ],
  },
  {
    id: 'topper', category: 'keepsakes', name: 'Dancer cake topper', image: `${MEDIA}/topper.jpg`,
    blurb: 'A personalised topper for birthdays and celebrations.', priceCents: 1800, madeToOrder: 'Personalised · ready in about 1 week', options: [
      { kind: 'text', id: 'name', label: 'Name', placeholder: 'e.g. Mia', maxLength: 10 },
      { kind: 'text', id: 'age', label: 'Age or number', placeholder: 'e.g. 10', maxLength: 3 },
    ],
  },
  {
    id: 'lamp', category: 'keepsakes', name: 'Photo lamp', image: `${MEDIA}/litho.jpg`, badge: 'Personalised',
    blurb: 'Your dance photo appears when the light is on.', priceCents: 3900, madeToOrder: 'Personalised · ready in about 1 week', options: [
      { kind: 'photo', id: 'photo', label: 'Your photo', hint: 'A clear photo works best: one person or a small group, good light.' },
    ],
  },
];

export const DELIVERY = {
  collect: { label: 'Collect at reception', hint: '13 Sackville Place, Dublin 1 · we’ll text you when it’s ready', cents: 0 },
  post: { label: 'Delivery in Ireland', hint: 'An Post, 2–4 working days after it’s ready', cents: 650 },
} as const;
export const FREE_DELIVERY_FROM_CENTS = 6000;

export const IRISH_COUNTIES = ['Dublin', 'Carlow', 'Cavan', 'Clare', 'Cork', 'Donegal', 'Galway', 'Kerry', 'Kildare', 'Kilkenny', 'Laois', 'Leitrim',
  'Limerick', 'Longford', 'Louth', 'Mayo', 'Meath', 'Monaghan', 'Offaly', 'Roscommon', 'Sligo', 'Tipperary', 'Waterford', 'Westmeath', 'Wexford', 'Wicklow'];

/** Eircode: routing key (A65, D6W) + 4-character unique identifier. */
export const isEircode = (s: string) => /^[AC-FHKNPRTV-Y]\d[\dW]\s?[0-9AC-FHKNPRTV-Y]{4}$/i.test(s.trim());

export type Selection = Record<string, string>;

export function unitPrice(p: MerchProduct, sel: Selection): number {
  let cents = p.priceCents;
  for (const o of p.options) {
    if (o.kind === 'choice') cents += o.values.find((v) => v.value === sel[o.id])?.extraCents ?? 0;
    if (o.kind === 'text' && o.extraCents && sel[o.id]?.trim()) cents += o.extraCents;
  }
  return cents;
}

/** Units left for this colour and size, or null when the product isn't stock-limited. */
export function stockLeft(p: MerchProduct, sel: Selection, size = sel.size): number | null {
  if (!p.stock) return null;
  return p.stock[`${sel.colour}|${size}`] ?? 0;
}

export function defaultSelection(p: MerchProduct): Selection {
  const sel: Selection = {};
  for (const o of p.options) if (o.kind === 'choice' && o.id !== 'size') sel[o.id] = o.values[0].value;
  // Figures: start on 6 cm. Clothing: make the member pick their size.
  const size = p.options.find((o) => o.kind === 'choice' && o.id === 'size');
  if (size?.kind === 'choice' && p.category === 'crew') sel.size = size.values[0].value;
  return sel;
}

/** What's still missing before it can go in the bag, or null. */
export function missingChoice(p: MerchProduct, sel: Selection): string | null {
  for (const o of p.options) {
    if (o.kind === 'choice' && !sel[o.id]) return `Choose a ${o.label.toLowerCase()}`;
    if (o.kind === 'text' && !o.optional && !sel[o.id]?.trim()) return `Add the ${o.label.toLowerCase()}`;
    if (o.kind === 'photo' && !sel[o.id]) return 'Add your photo';
  }
  return null;
}

export function describeSelection(p: MerchProduct, sel: Selection): string {
  return p.options.map((o) => {
    const v = sel[o.id];
    if (!v?.trim()) return null;
    if (o.kind === 'choice') return o.values.find((x) => x.value === v)?.label ?? null;
    if (o.kind === 'photo') return 'Photo added';
    return `${o.label}: ${v}`;
  }).filter(Boolean).join(' · ');
}

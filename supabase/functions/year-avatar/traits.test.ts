import { assertEquals } from 'jsr:@std/assert@1';
import { OPTIONS, parseTraits, SCHEMA } from './traits.ts';

const ok = { face_found: true, skin: 'brown', hair_colour: 'black', hair_style: 'locs', head_covering: 'none', covering_colour: 'black', facial_hair: 'goatee', glasses: 'none', eye_colour: 'dark_brown', face_shape: 'oval', fringe: 'none', brows: 'thick', nose: 'medium', lips: 'full', lip_colour: 'natural', earrings: false, freckles: false };

Deno.test('a valid answer becomes traits', () => {
  const t = parseTraits(ok)!;
  assertEquals(t.hair_style, 'locs');
  assertEquals('face_found' in t, false);
});
Deno.test('no face means no cartoon', () => assertEquals(parseTraits({ ...ok, face_found: false }), null));
Deno.test('an option outside the list is refused', () => assertEquals(parseTraits({ ...ok, hair_style: 'mullet' }), null));
Deno.test('junk is refused', () => { assertEquals(parseTraits(null), null); assertEquals(parseTraits('x'), null); });
Deno.test('the schema asks for every option', () => {
  for (const k of Object.keys(OPTIONS)) assertEquals(SCHEMA.required.includes(k), true);
});
Deno.test('an answer from before the face details is refused', () => {
  const { face_shape: _f, ...old } = ok;
  assertEquals(parseTraits(old), null);
});

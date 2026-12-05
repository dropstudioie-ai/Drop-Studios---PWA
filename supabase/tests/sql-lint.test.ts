import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The live API runs with safeupdate: a DELETE or UPDATE with no WHERE clause fails for members.
describe('migrations', () => {
  it('never DELETE without a WHERE clause', () => {
    const dir = 'supabase/migrations';
    const bad = readdirSync(dir).filter((f) => f >= '20270111000004').flatMap((f) =>
      [...readFileSync(`${dir}/${f}`, 'utf8').matchAll(/delete\s+from\s+[\w.]+\s*;/gi)].map((m) => `${f}: ${m[0]}`));
    expect(bad).toEqual([]);
  });
});

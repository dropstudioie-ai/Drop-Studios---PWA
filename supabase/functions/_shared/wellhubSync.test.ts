// deno test --allow-env _shared/wellhubSync.test.ts
import { assertEquals } from 'jsr:@std/assert@1';
import { WellhubApiError, type WellhubApi } from './wellhub.ts';
import { validateCheckin } from './wellhubSync.ts';

function fakes(answers: Array<'ok' | number>) {
  const updates: Record<string, unknown>[] = [];
  let calls = 0;
  const db = { from: () => ({ update: (row: Record<string, unknown>) => ({ eq: () => { updates.push(row); return Promise.resolve({}); } }) }) };
  const api = {
    validateCheckin: () => {
      const a = answers[calls++];
      return a === 'ok' ? Promise.resolve({}) : Promise.reject(new WellhubApiError(a, '/access/v1/validate', 'Check-In not found'));
    },
  } as unknown as WellhubApi;
  // deno-lint-ignore no-explicit-any
  return { db: db as any, api, updates, calls: () => calls };
}

Deno.test('validate: "not found" just after the check-in is asked again after a wait', async () => {
  const f = fakes([404, 'ok']);
  assertEquals(await validateCheckin(f.db, f.api, 'c1', 'u1', [1]), true);
  assertEquals(f.calls(), 2);
  assertEquals(f.updates.length, 1);
  assertEquals(f.updates[0].validate_error, null);
});

Deno.test('validate: gives up after the waits, keeping the error for the sync to retry', async () => {
  const f = fakes([404, 404, 404]);
  assertEquals(await validateCheckin(f.db, f.api, 'c1', 'u1', [1, 1]), false);
  assertEquals(f.calls(), 3);
  assertEquals(String(f.updates[0].validate_error).startsWith('404:'), true);
});

Deno.test('validate: other errors and staff checks are not retried here', async () => {
  const f = fakes([400]);
  assertEquals(await validateCheckin(f.db, f.api, 'c1', 'u1', [1]), false);
  assertEquals(f.calls(), 1);
  const g = fakes([404]);
  assertEquals(await validateCheckin(g.db, g.api, 'c1', 'u1'), false);
  assertEquals(g.calls(), 1);
});

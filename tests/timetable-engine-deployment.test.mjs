import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { buildPresetValidationPush } from '../src/features/academic/timetable-validation-engine/preset-push.ts';
import { op, presetCases } from './fixtures/schedule-engine-data.mjs';

test('dashboard does not host the engine receiver', () => {
  assert.equal(existsSync(new URL('../src/app/api/internal/timetable-engine/validate/route.ts', import.meta.url)), false);
});

test('the deployment artifact works without Next, node_modules, or a database', { timeout: 15000 }, async t => {
  const root = mkdtempSync(join(tmpdir(), 'timetable-deployment-'));
  const dest = join(root, 'app');
  t.after(() => rmSync(root, { force: true, recursive: true }));
  execFileSync(process.execPath, ['scripts/package-timetable-validator.mjs', dest]);
  for (const path of ['node_modules', 'src/app', '.env', 'supabase']) assert.equal(existsSync(join(dest, path)), false);
  const token = 'isolated-synthetic-test-token-not-a-secret';
  const child = spawn(process.execPath, ['--experimental-strip-types', 'scripts/run-timetable-validator.mjs'], {
    cwd: dest, env: { PORT: '0', TIMETABLE_VALIDATION_RECEIVER_TOKEN: token }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  const lines = createInterface({ input: child.stdout });
  try {
    const [line] = await Promise.race([once(lines, 'line'), once(child, 'exit').then(() => ['exited'])]);
    const port = /^timetable-validator-listening (\d+)$/.exec(line)?.[1];
    assert.ok(port, line);
    const url = 'http://127.0.0.1:' + port + '/api/v1/timetable/validate';
    const teacherConflict = presetCases.find(([name]) => name === 'same-teacher')[1];
    for (const [input, expectedKinds] of [[buildPresetValidationPush(teacherConflict), ['teacher']], [op(), []]]) {
      const res = await fetch(url, { method: 'POST', body: JSON.stringify(input), headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' } });
      assert.equal(res.status, 200);
      const result = await res.json();
      assert.deepEqual(Object.keys(result).sort(), ['checkedAt', 'conflicts']);
      assert.deepEqual(result.conflicts.map(conflict => conflict.kind), expectedKinds);
      assert.equal(new Date(result.checkedAt).toISOString(), result.checkedAt);
    }
    const res = await fetch(url, { method: 'POST', body: '{}' });
    assert.equal(res.status, 401);
  } finally {
    lines.close();
    if (child.exitCode === null) { child.kill(); await once(child, 'exit'); }
  }
});

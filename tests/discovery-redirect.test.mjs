import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { redirect, unstable_rethrow } = require('next/navigation');
const source = readFileSync(new URL('../lib/actions/discovery.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
function actions(failure) {
  const imports = {
    'next/cache': { revalidatePath() { throw new Error('Unexpected mutation'); } },
    'next/navigation': { unstable_rethrow },
    '@/lib/ai/schemas': { DiscoveryAccountSchema: { parse: x => x }, DiscoveryPersonSchema: { parse: x => x } },
    '@/lib/icp-scoring': {},
    '@/lib/workspace': { requireWorkspace: async () => { throw failure; } },
    '@/lib/google-sheet-crm': {},
  };
  const exports = {};
  vm.runInNewContext(compiled, { exports, Error, require: name => { assert.ok(imports[name], name); return imports[name]; } });
  return exports;
}
let redirectSignal;
try { redirect('/auth/login'); } catch (error) { redirectSignal = error; }
for (const [name, argument] of [
  ['saveRecommendedAccount', {}],
  ['saveRecommendedAccountsBulk', []],
  ['saveRecommendedProspect', { account: {}, person: {} }],
  ['saveRecommendedProspectsBulk', []],
]) {
  test(`${name} preserves Next.js login redirect instead of returning NEXT_REDIRECT`, async () => {
    await assert.rejects(actions(redirectSignal)[name](argument), error => error === redirectSignal);
  });
  test(`${name} still returns ordinary workspace errors`, async () => {
    const result = await actions(new Error('Workspace unavailable'))[name](argument);
    assert.equal(result.error, 'Workspace unavailable');
  });
}

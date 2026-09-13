import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { z } from 'zod';
import { createDiscoveryDeadline, DiscoveryDeadlineError } from '../lib/discovery-deadline.ts';

const source = readFileSync(new URL('../app/api/ai/discover/route.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;

function route(parse, budget = 1000) {
  const calls = [];
  const query = data => {
    const chain = { then: resolve => Promise.resolve({ data }).then(resolve) };
    for (const method of ['select', 'eq', 'order', 'limit', 'maybeSingle', 'abortSignal']) chain[method] = () => chain;
    return chain;
  };
  const schemas = {
    DiscoveryOutputSchema: z.object({}), OPENAI_WEB_MODEL: 'unchanged-model',
    getOpenAI: () => ({ responses: { parse: (body, options) => { calls.push({ body, options }); return parse(body, options, calls.length); } } }),
  };
  const imports = {
    'next/server': { NextResponse: { json: (body, options) => ({ body, status: options?.status ?? 200 }) } },
    zod: { z }, 'openai/helpers/zod': { zodTextFormat: () => ({}) },
    '@/lib/ai/schemas': schemas,
    '@/lib/workspace': { requireWorkspace: async () => ({ workspace: { id: 'test' }, supabase: { from: table => query(table === 'icp_profiles' ? { description: 'saved ICP' } : []) } }) },
    '@/lib/icp-scoring': { normalizeFramework: x => x, normalizeDiscoveredAccount: x => x },
    '@/lib/discovery-deadline': { DiscoveryDeadlineError, createDiscoveryDeadline: signal => createDiscoveryDeadline(signal, budget, () => {}) },
  };
  const exports = {};
  vm.runInNewContext(compiled, { exports, require: name => { assert.ok(imports[name], name); return imports[name]; }, console });
  return { post: exports.POST, calls };
}
const candidate = { company_name: 'Example', website: 'https://example.com', evidence_urls: ['https://example.com'] };

test('successful route keeps the two AI stages and returns existing response shape', async () => {
  const { post, calls } = route(async (_, options, number) => {
    assert.equal(options.maxRetries, 0);
    assert.equal(options.signal.aborted, false);
    return number === 1
      ? { output_parsed: { candidates: [candidate] } }
      : { model: 'unchanged-model', output_parsed: { scoring_framework: [], accounts: [{ ...candidate, criterion_scores: [] }] } };
  });
  const result = await post(new Request('https://app.test/api/ai/discover', { method: 'POST' }));
  assert.equal(result.status, 200);
  assert.equal(result.body.output.icp_used, 'saved ICP');
  assert.equal(result.body.candidates_considered, 1);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].options.signal, calls[1].options.signal);
  assert.equal(calls[0].body.tools[0].type, 'web_search');
  assert.equal(calls[1].body.tools, undefined);
  assert.equal(calls[0].body.max_output_tokens, 4500);
  assert.equal(calls[1].body.max_output_tokens, 7500);
});

for (const stage of ['candidates', 'ranking']) {
  test(`returns stage-specific 504 and aborts SDK requests when ${stage} hangs`, async () => {
    const { post, calls } = route(async (_, options, number) => {
      if (stage === 'ranking' && number === 1) return { output_parsed: { candidates: [candidate] } };
      return new Promise((_, reject) => options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true }));
    }, 20);
    const result = await post(new Request('https://app.test/api/ai/discover', { method: 'POST' }));
    assert.equal(result.status, 504);
    assert.equal(result.body.stage, stage);
    assert.equal(calls.length, stage === 'candidates' ? 1 : 2);
    assert.equal(calls.at(-1).options.signal.aborted, true);
  });
}

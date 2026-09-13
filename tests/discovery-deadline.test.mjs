import test from 'node:test';
import assert from 'node:assert/strict';
import { createDiscoveryDeadline, DiscoveryDeadlineError } from '../lib/discovery-deadline.ts';

const quiet = () => {};

test('successful sequential stages return their results and emit only timing metadata', async () => {
  const logs = [];
  const deadline = createDiscoveryDeadline(new AbortController().signal, 1000, entry => logs.push(entry));
  try {
    assert.equal(await deadline.run('candidates', async () => 'private result'), 'private result');
    assert.equal(await deadline.run('ranking', async () => 42), 42);
    assert.deepEqual(logs.map(x => x.stage), ['candidates', 'ranking']);
    for (const entry of logs) {
      assert.deepEqual(Object.keys(entry).sort(), ['duration_ms', 'outcome', 'stage']);
      assert.equal(entry.outcome, 'success');
    }
  } finally { deadline.dispose(); }
});

test('deadline aborts a hung dependency and prevents the next AI stage', async () => {
  const deadline = createDiscoveryDeadline(new AbortController().signal, 15, quiet);
  let rankingCalled = false;
  try {
    await assert.rejects(deadline.run('candidates', () => new Promise(() => {})), error =>
      error instanceof DiscoveryDeadlineError && error.stage === 'candidates');
    assert.equal(deadline.signal.aborted, true);
    await assert.rejects(deadline.run('ranking', async () => { rankingCalled = true; }));
    assert.equal(rankingCalled, false);
  } finally { deadline.dispose(); }
});

test('ranking receives the remaining shared budget, not a fresh deadline', async () => {
  const deadline = createDiscoveryDeadline(new AbortController().signal, 40, quiet);
  try {
    await deadline.run('candidates', () => new Promise(resolve => setTimeout(resolve, 10)));
    await assert.rejects(deadline.run('ranking', () => new Promise(() => {})), error =>
      error instanceof DiscoveryDeadlineError && error.stage === 'ranking');
  } finally { deadline.dispose(); }
});

test('client disconnect cancels in-flight work', async () => {
  const request = new AbortController();
  const deadline = createDiscoveryDeadline(request.signal, 1000, quiet);
  const result = deadline.run('ranking', () => new Promise(() => {}));
  request.abort();
  await assert.rejects(result, /cancelled/);
  assert.equal(deadline.signal.aborted, true);
  deadline.dispose();
});

test('already cancelled requests never start dependencies', async () => {
  const request = new AbortController();
  request.abort();
  const deadline = createDiscoveryDeadline(request.signal, 1000, quiet);
  let called = false;
  await assert.rejects(deadline.run('context', async () => { called = true; }));
  assert.equal(called, false);
  deadline.dispose();
});

test('upstream errors are preserved and disposal removes timer and listener', async () => {
  const request = new AbortController();
  const deadline = createDiscoveryDeadline(request.signal, 10, quiet);
  const error = new Error('upstream failure');
  await assert.rejects(deadline.run('data', async () => { throw error; }), x => x === error);
  deadline.dispose();
  request.abort();
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(deadline.signal.aborted, false);
});

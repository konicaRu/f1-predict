const test = require('node:test');
const assert = require('node:assert/strict');
const { createLlm, parseJsonText } = require('./llm');

const ok = (body) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) });
const fail = (status) => ({ ok: false, status, text: async () => 'quota' });
const gem = (obj) => ok({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] });

test('parseJsonText снимает ```json```', () => {
  assert.deepEqual(parseJsonText('```json\n{"a":1}\n```'), { a: 1 });
});

test('первая модель ответила — primary', async () => {
  const llm = createLlm({ geminiKey: 'k', fetchImpl: async () => gem({ x: 1 }) });
  assert.deepEqual(await llm.ask(['gemini:a', 'gemini:b'], 'p'), { x: 1 });
  assert.equal(llm.stats.primary, 1);
  assert.equal(llm.stats.fallback, 0);
});

test('429 у первой → вторая Gemini → затем GitHub Models; счётчики фолбэка', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url.includes('/a:')) return fail(429);
    if (url.includes('/b:')) return fail(503);
    return ok({ choices: [{ message: { content: '{"y":2}' } }] });
  };
  const llm = createLlm({ geminiKey: 'k', githubToken: 't', fetchImpl });
  assert.deepEqual(await llm.ask(['gemini:a', 'gemini:b', 'github:openai/gpt-4.1-mini'], 'p'), { y: 2 });
  assert.equal(calls.length, 3);
  assert.equal(llm.stats.fallback, 1);
  assert.deepEqual(Object.keys(llm.stats.fallbackReasons), ['a: HTTP 429: quota', 'b: HTTP 503: quota']);
});

test('все упали → ошибка с причинами, failed++', async () => {
  const llm = createLlm({ geminiKey: 'k', fetchImpl: async () => fail(429) });
  await assert.rejects(llm.ask(['gemini:a', 'github:m'], 'p'), /все модели недоступны.*a: HTTP 429.*m: нет GITHUB_TOKEN/);
  assert.equal(llm.stats.failed, 1);
});

test('200 с не-JSON телом → понятная ошибка с тем, что пришло', async () => {
  const fetchImpl = async () => ({ ok: true, status: 200, headers: { get: () => 'text/plain' }, text: async () => 'OK' });
  const llm = createLlm({ githubToken: 't', fetchImpl });
  await assert.rejects(llm.ask(['github:m'], 'p'), /m: ответ не JSON \(HTTP 200, text\/plain\): OK/);
});

test('причины фолбэка копятся по прогону', async () => {
  const fetchImpl = async (url) => (url.includes('/a:') ? fail(429) : gem({ ok: 1 }));
  const llm = createLlm({ geminiKey: 'k', fetchImpl });
  await llm.ask(['gemini:a', 'gemini:b'], 'p');
  await llm.ask(['gemini:a', 'gemini:b'], 'p');
  assert.deepEqual(llm.stats.fallbackReasons, { 'a: HTTP 429: quota': 2 });
});

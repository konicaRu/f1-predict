// Клиент нейросети с цепочкой запасных вариантов (D2): модели Gemini по очереди (у каждой своя
// бесплатная квота), затем GitHub Models через встроенный GITHUB_TOKEN Actions.
// Ответ — всегда JSON. Счётчики вызовов идут в отчёт о прогоне.

const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
const GH_MODELS_URL = 'https://models.github.ai/inference/chat/completions';
const TIMEOUT_MS = 60000;

// Временное: квота, перегрузка, таймаут, сеть — пробуем следующего в цепочке.
// Постоянное (400 — кривой запрос) — тоже следующий: другая модель может принять.
class LlmError extends Error {}

async function postJson(url, headers, body, fetchImpl) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: ac.signal,
    });
    const text = await res.text();
    const snippet = text.replace(/\s+/g, ' ').slice(0, 160);
    if (!res.ok) throw new LlmError(`HTTP ${res.status}: ${snippet}`);
    try {
      return JSON.parse(text);
    } catch {
      // Живьём 2026-12-09: GitHub Models вернул 200 и тело «OK» — показываем, что пришло на самом деле.
      throw new LlmError(`ответ не JSON (HTTP ${res.status}, ${res.headers?.get?.('content-type') || '?'}): ${snippet}`);
    }
  } catch (e) {
    if (e instanceof LlmError) throw e;
    throw new LlmError(e.name === 'AbortError' ? 'таймаут' : `сеть: ${e.cause?.code || e.message}`);
  } finally {
    clearTimeout(timer);
  }
}

// Модель иногда оборачивает JSON в ```json … ``` — снимаем.
function parseJsonText(text) {
  if (!text) throw new LlmError('пустой ответ');
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return JSON.parse(t);
  } catch {
    throw new LlmError(`невалидный JSON: ${t.slice(0, 120)}`);
  }
}

async function callGemini(model, prompt, { apiKey, fetchImpl }) {
  const data = await postJson(
    `${GEMINI_URL}/${model}:generateContent`,
    { 'x-goog-api-key': apiKey },
    { contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.2 } },
    fetchImpl,
  );
  const parts = data?.candidates?.[0]?.content?.parts || [];
  return parseJsonText(parts.map((p) => p.text || '').join(''));
}

async function callGithubModels(model, prompt, { token, fetchImpl }) {
  const data = await postJson(
    GH_MODELS_URL,
    { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    { model, messages: [{ role: 'user', content: prompt }], temperature: 0.2, response_format: { type: 'json_object' } },
    fetchImpl,
  );
  return parseJsonText(data?.choices?.[0]?.message?.content);
}

// chain: ['gemini:gemini-3.5-flash-lite', 'gemini:gemini-3.1-flash-lite', 'github:openai/gpt-4.1-mini']
// Первое звено — «основное», остальные — фолбэк (для счётчиков отчёта).
function createLlm({ geminiKey, githubToken, fetchImpl = fetch }) {
  // fallbackReasons: «модель: причина» → сколько раз из-за неё ушли к следующему звену (для отчёта).
  const stats = { primary: 0, fallback: 0, failed: 0, errors: [], fallbackReasons: {} };

  async function ask(chain, prompt) {
    const errs = [];
    for (let i = 0; i < chain.length; i++) {
      const [provider, model] = chain[i].split(/:(.*)/s);
      try {
        let out;
        if (provider === 'gemini') {
          if (!geminiKey) throw new LlmError('нет GEMINI_API_KEY');
          out = await callGemini(model, prompt, { apiKey: geminiKey, fetchImpl });
        } else if (provider === 'github') {
          if (!githubToken) throw new LlmError('нет GITHUB_TOKEN');
          out = await callGithubModels(model, prompt, { token: githubToken, fetchImpl });
        } else throw new LlmError(`неизвестный провайдер ${provider}`);
        i === 0 ? stats.primary++ : stats.fallback++;
        for (const e of errs) stats.fallbackReasons[e] = (stats.fallbackReasons[e] || 0) + 1;
        return out;
      } catch (e) {
        if (!(e instanceof LlmError)) throw e;
        // Тело ошибки сокращаем до сути: у Gemini 429 — длинный JSON, хватает начала.
        errs.push(`${model}: ${e.message.slice(0, 120)}`);
      }
    }
    stats.failed++;
    const msg = errs.join(' | ');
    if (!stats.errors.includes(msg)) stats.errors.push(msg);
    throw new LlmError(`все модели недоступны — ${msg}`);
  }

  return { ask, stats };
}

module.exports = { createLlm, parseJsonText, LlmError };

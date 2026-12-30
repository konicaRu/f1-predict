// Задания локальной видеостудии YUZU (http://127.0.0.1:8700, должна быть запущена):
//   node year-review-2026/yuzu.cjs image <out.png> <промпт.txt> <Ш>x<В> <seed>
//   node year-review-2026/yuzu.cjs edit  <out.png> <промпт.txt> <Ш>x<В> <seed> <фото[,фото…]>
//   node year-review-2026/yuzu.cjs turn  <out.mp4> <промпт.txt> <Ш>x<В> <seed> <последний кадр>
//   node year-review-2026/yuzu.cjs live  <out.mp4> <промпт.txt> <Ш>x<В> <seed> <первый кадр[,последний]> (один кадр — и первый, и последний)
const fs = require('fs');
const path = require('path');

const BASE = 'http://127.0.0.1:8700';
async function call(url, options) {
  const res = await fetch(BASE + url, options); const text = await res.text();
  if (!res.ok) throw new Error(`${url}: ${res.status} ${text.slice(0, 500)}`);
  return JSON.parse(text);
}
async function upload(file) {
  const form = new FormData(); form.append('files', new File([fs.readFileSync(file)], path.basename(file), { type: /\.jpe?g$/i.test(file) ? 'image/jpeg' : 'image/png' }));
  return (await call('/api/uploads', { method: 'POST', body: form }))[0].id;
}

async function main() {
  const [mode, out, promptFile, size, seed, source] = process.argv.slice(2);
  if (!['image', 'edit', 'turn', 'live'].includes(mode) || !size || (mode !== 'image' && !source)) throw new Error('параметры — в начале файла');
  const [width, height] = size.split('x').map(Number);
  const params = { prompt: fs.readFileSync(promptFile, 'utf8').trim(), seed: Number(seed), style: 'none' };
  const ids = []; for (const file of source ? source.split(',') : []) ids.push(await upload(file));
  const [id, last = id] = ids;
  const body = {
    image: () => ({ tab: 'image', kind: 'h3image.t2i', params: { ...params, width, height } }),
    edit: () => ({ tab: 'image', kind: 'h3image.edit', params: { ...params, width, height, references: ids } }),
    turn: () => ({ tab: 'video', kind: 'h3.fl2va', params: { ...params, seconds: 5, resolution: size, first_image: null, last_image: id } }),
    live: () => ({ tab: 'video', kind: 'h3.fl2va', params: { ...params, seconds: 5, resolution: size, first_image: id, last_image: last } }),
  }[mode]();
  let job = await call('/api/jobs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  while (!['completed', 'failed', 'cancelled'].includes(job.status)) {
    await new Promise((r) => setTimeout(r, 3000)); job = await call(`/api/jobs/${job.id}`);
  }
  if (job.status !== 'completed') throw new Error(`${job.id}: ${job.status} ${job.error || ''}`);
  const gallery = await call('/api/gallery?limit=20');
  const list = Array.isArray(gallery) ? gallery : gallery.items || gallery.outputs;
  const made = (job.outputs || job.output_ids || []).map((o) => o.id || o);
  const rec = list.find((o) => made.includes(o.id)) || list.find((o) => o.job_id === job.id);
  if (!rec) throw new Error(`${job.id}: результата нет в галерее`);
  fs.writeFileSync(out, Buffer.from(await (await fetch(BASE + rec.url)).arrayBuffer()));
  console.log(out);
}
main().catch((e) => { console.error(e.message); process.exitCode = 1; });

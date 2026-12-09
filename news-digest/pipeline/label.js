// Метка достоверности истории — чистый код по правилам PLAN.md (D6), не нейросеть.
// items: [{ source_id, tier, refers_to, is_denial }], publisherOf(source_id) → издатель
// (у Autosport, Motorsport.com, Motorsport.com DE и Formel1.de один владелец — это не независимые источники).

const LABELS = {
  confirmed: '🟢 Подтверждено',
  trusted: '🟡 Надёжный инсайд',
  rumour: '🟠 Слух',
  denied: '🔴 Опровергнуто',
};
const EMOJI = { confirmed: '🟢', trusted: '🟡', rumour: '🟠', denied: '🔴' };

// → { label: 'confirmed'|'trusted'|'rumour'|'denied', publishable: boolean }
// publishable=false — только signal-источники (Reddit, PlanetF1): повод, а не источник.
function computeLabel(items, publisherOf = (id) => id) {
  const real = items.filter((i) => i.tier !== 'signal');
  if (!real.length) return { label: 'rumour', publishable: false };
  // Опровержение команды/пилота/FIA, о котором пишет официальный или надёжный источник.
  if (real.some((i) => i.is_denial && (i.tier === 'official' || i.tier === 'trusted'))) return { label: 'denied', publishable: true };
  if (real.some((i) => i.tier === 'official')) return { label: 'confirmed', publishable: true };
  // Независимые = разные издатели, и запись не пересказывает чужой материал («по данным X»).
  const independent = new Set(real.filter((i) => i.tier === 'trusted' && !i.refers_to).map((i) => publisherOf(i.source_id)));
  if (independent.size >= 2) return { label: 'confirmed', publishable: true };
  if (real.some((i) => i.tier === 'trusted')) return { label: 'trusted', publishable: true };
  return { label: 'rumour', publishable: true };
}

module.exports = { computeLabel, LABELS, EMOJI };

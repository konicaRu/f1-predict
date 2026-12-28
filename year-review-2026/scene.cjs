// Зимний фон: небо, горы, ели, гирлянда, наряженная ёлка, снег и поребрик. Всё в SVG, без внешних файлов.
function rng(seed) { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }

function fir(x, y, h, dark, snow = true) {
  const w = h * 0.52; let out = '';
  for (let i = 0; i < 4; i += 1) {
    const top = y - h + i * h * 0.2; const bw = w * (0.4 + i * 0.2); const bh = h * 0.36;
    out += `<path d="M${x} ${top} L${x + bw / 2} ${top + bh} Q${x} ${top + bh * 1.12} ${x - bw / 2} ${top + bh}Z" fill="${dark}"/>`;
    if (snow) out += `<path d="M${x} ${top} L${x + bw * 0.27} ${top + bh * 0.54} Q${x + bw * 0.12} ${top + bh * 0.42} ${x + bw * 0.03} ${top + bh * 0.58} Q${x - bw * 0.1} ${top + bh * 0.4} ${x - bw * 0.27} ${top + bh * 0.54}Z" fill="#f4f9ff" opacity=".92"/>`;
  }
  return out;
}

function bigTree(cx, base, h) {
  const tiers = 5; let out = `<rect x="${cx - 22}" y="${base - 30}" width="44" height="62" rx="6" fill="#6b3f22"/>`;
  const balls = ['#ff2e63', '#ffc83d', '#00d5f0', '#ff7a3d', '#e9f3ff'];
  const deco = [];
  for (let i = tiers - 1; i >= 0; i -= 1) {
    const top = base - h + (i * h) / 6.4; const bw = 130 + i * 72; const bh = h * 0.33; const y = top + bh;
    const scallop = Array.from({ length: 6 }, (_, k) => {
      const x1 = cx + bw / 2 - ((k + 1) * bw) / 6; return `Q${x1 + bw / 12} ${y + 26} ${x1} ${y}`;
    }).join(' ');
    out += `<path d="M${cx} ${top} Q${cx + bw * 0.16} ${top + bh * 0.62} ${cx + bw / 2} ${y} ${scallop} Q${cx - bw * 0.16} ${top + bh * 0.62} ${cx} ${top}Z" fill="url(#fir)" stroke="#0a4a35" stroke-opacity=".35"/>`;
    out += `<path d="M${cx + bw / 2} ${y} ${scallop}" fill="none" stroke="#fff" stroke-width="11" stroke-linecap="round" stroke-linejoin="round" opacity=".95"/>`;
    const gy = top + bh * 0.66; const gw = bw * 0.3;
    deco.push(`<path d="M${cx - gw} ${gy - 8} Q${cx} ${gy + 38} ${cx + gw} ${gy - 8}" fill="none" stroke="#ffe08a" stroke-width="2.5" opacity=".8"/>`);
    for (let k = 0; k <= 6; k += 1) {
      const t = k / 6; const x = cx - gw + 2 * gw * t; const yy = gy - 8 + 4 * t * (1 - t) * 23;
      deco.push(`<circle cx="${x}" cy="${yy}" r="9" fill="#ffd968" opacity=".35"/><circle cx="${x}" cy="${yy}" r="4" fill="#fff4c4"/>`);
    }
    for (let k = 0; k < i + 1; k += 1) {
      const x = cx + (k - i / 2) * (bw / (i + 2.2)); const c = balls[(i * 2 + k) % balls.length];
      deco.push(`<circle cx="${x}" cy="${y - 20}" r="14" fill="${c}"/><circle cx="${x - 5}" cy="${y - 25}" r="4" fill="#fff" opacity=".75"/>`);
    }
  }
  const star = Array.from({ length: 10 }, (_, k) => {
    const r = k % 2 ? 17 : 40; const a = (Math.PI * k) / 5 - Math.PI / 2; return `${cx + r * Math.cos(a)},${base - h - 8 + r * Math.sin(a)}`;
  }).join(' ');
  return `${out}${deco.join('')}<circle cx="${cx}" cy="${base - h - 8}" r="80" fill="url(#glow)"/><polygon points="${star}" fill="#ffd23f" stroke="#fff3b8" stroke-width="3"/>`;
}

function garland(w) {
  const colors = ['#00e5ff', '#ff2e63', '#ffc83d', '#7dff8a', '#ff8ae2']; let wire = 'M-20 34'; let bulbs = ''; const step = 82;
  for (let i = 0, x = -20; x < w; i += 1, x += step) {
    wire += ` Q${x + step / 2} ${i % 2 ? 62 : 84} ${x + step} ${i % 2 ? 34 : 46}`;
    const c = colors[i % colors.length]; const bx = x + step / 2; const by = i % 2 ? 60 : 76;
    bulbs += `<circle cx="${bx}" cy="${by}" r="30" fill="${c}" opacity=".22"/><rect x="${bx - 5}" y="${by - 16}" width="10" height="10" rx="2" fill="#e8eef9"/><ellipse cx="${bx}" cy="${by + 4}" rx="9" ry="12" fill="${c}"/><ellipse cx="${bx - 3}" cy="${by}" rx="3" ry="5" fill="#fff" opacity=".8"/>`;
  }
  return `<path d="${wire}" fill="none" stroke="#eaf2ff" stroke-width="3"/>${bulbs}`;
}

function scene(w, h, seed = 2026) {
  const r = rng(seed); let snow = ''; let far = ''; let near = '';
  for (let i = 0; i < 260; i += 1) snow += `<circle cx="${(r() * w).toFixed(1)}" cy="${(r() * h).toFixed(1)}" r="${(0.8 + r() * 3).toFixed(1)}" fill="#fff" opacity="${(0.25 + r() * 0.6).toFixed(2)}"/>`;
  for (let i = 0; i < 26; i += 1) far += fir((i * w) / 25 + r() * 26, h * 0.62 + r() * 30, 130 + r() * 90, '#2f5f95');
  for (let i = 0; i < 8; i += 1) near += fir(i % 2 ? w - r() * 330 : r() * 120, h * 0.72 + r() * 60, 240 + r() * 130, '#1c5a6b');
  const kerb = Array.from({ length: Math.ceil(w / 70) }, (_, i) => `<path d="M${i * 70} ${h - 34} h70 l-22 34 h-70z" fill="${i % 2 ? '#fff' : '#ff2e4d'}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0c3fa8"/><stop offset=".32" stop-color="#2f7fe0"/><stop offset=".52" stop-color="#a9cdf5"/><stop offset=".62" stop-color="#ffd9b8"/><stop offset="1" stop-color="#dbeaff"/></linearGradient>
<linearGradient id="fir" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2fa36b"/><stop offset="1" stop-color="#0f6044"/></linearGradient>
<linearGradient id="hill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#b9d5fb"/></linearGradient>
<radialGradient id="glow"><stop offset="0" stop-color="#ffe9a0" stop-opacity=".9"/><stop offset="1" stop-color="#ffe9a0" stop-opacity="0"/></radialGradient></defs>
<rect width="${w}" height="${h}" fill="url(#sky)"/>
<path d="M0 ${h * 0.6} L${w * 0.16} ${h * 0.47} L${w * 0.3} ${h * 0.58} L${w * 0.5} ${h * 0.44} L${w * 0.7} ${h * 0.57} L${w * 0.88} ${h * 0.46} L${w} ${h * 0.55} V${h} H0Z" fill="#7fb0ea" opacity=".7"/>
${far}<path d="M0 ${h * 0.63} Q${w * 0.25} ${h * 0.57} ${w * 0.52} ${h * 0.63} T${w} ${h * 0.6} V${h} H0Z" fill="url(#hill)"/>
${near}<path d="M0 ${h * 0.8} Q${w * 0.3} ${h * 0.73} ${w * 0.62} ${h * 0.8} T${w} ${h * 0.77} V${h} H0Z" fill="url(#hill)"/>
${bigTree(w - 168, h * 0.86, h * 0.5)}
<g transform="translate(${w - 318} ${h * 0.86 - 48})"><rect width="92" height="78" rx="6" fill="#ff2e63"/><rect x="38" width="16" height="78" fill="#ffd23f"/><path d="M46 0 C16 -44 -8 -8 46 0 C100 -8 76 -44 46 0" fill="none" stroke="#ffd23f" stroke-width="9"/></g>
<path d="M0 ${h * 0.92} Q${w * 0.4} ${h * 0.86} ${w} ${h * 0.89} V${h} H0Z" fill="#eef5ff"/>${kerb}${snow}${garland(w)}</svg>`;
}
module.exports = { scene };

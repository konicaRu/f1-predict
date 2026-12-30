// Титры поверх ролика с разворотом: node year-review-2026/video.cjs <слаг> <клип.mp4> [начало, с] [скорость] [титры, с] [длина, с] → out/<слаг>.mp4
// Клип делает локальная студия YUZU (MiniMax-H3, FL2VA: фото — последний кадр). Нужны ffmpeg и playwright из scripts/telegram.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { esc, plural } = require('./card.cjs');

const [W, H] = process.argv[2] === 'l-group' ? [1920, 1080] : [768, 1344]; const FPS = 24;
const read = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, 'data', f), 'utf8'));
const clamp = (v) => Math.min(1, Math.max(0, v));
const ease = (v) => 1 - (1 - clamp(v)) ** 3;

const html = (u, w, place, color) => `<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box;margin:0}body{width:${W}px;height:${H}px;overflow:hidden;position:relative;background:transparent;color:#fff;font-family:Bahnschrift,sans-serif}
#shade{position:absolute;left:0;right:0;bottom:0;height:540px;background:linear-gradient(180deg,#0000,#08080eee 62%)}
#top{position:absolute;left:0;top:56px;display:flex;height:58px;line-height:58px}#top b{background:#e10600;padding:0 46px 0 40px;font-size:30px;font-style:italic;clip-path:polygon(0 0,100% 0,calc(100% - 24px) 100%,0 100%)}#top span{padding-left:16px;font-size:23px;letter-spacing:2px}
#who{position:absolute;left:40px;bottom:236px;display:flex;align-items:center;gap:24px}#who i{font:italic 700 176px/.86 Bahnschrift;color:${color}}#who small{display:block;font-size:22px;letter-spacing:2px;color:#d5d5de}#who h1{font-size:92px;line-height:1;font-style:italic;text-transform:uppercase}
#bar{position:absolute;left:40px;right:40px;bottom:84px;height:126px;background:#0c0c13;border-left:12px solid ${color};display:flex;align-items:center;padding-left:24px;font:italic 700 38px/1.1 Bahnschrift;text-transform:uppercase}
#bar span{max-width:400px}#pts{position:absolute;right:40px;bottom:84px;width:236px;height:126px;background:#e10600;clip-path:polygon(34px 0,100% 0,100% 100%,0 100%);text-align:right;padding:12px 24px 0 0}#pts b{display:block;font:italic 700 70px/1 Bahnschrift}#pts span{font-size:23px}</style>
<div id="shade"></div><div id="top"><b>F1 PREDICT</b><span>ИТОГИ 2026 ГОДА</span></div>
<div id="who"><i>${place}</i><div><small>МЕСТО В ЛИГЕ ПРОРОКОВ</small><h1>${esc(u.name)}</h1></div></div>
<div id="bar"><span>${esc(w.title)}</span></div><div id="pts"><b></b><span>${plural(u.points, 'очко', 'очка', 'очков')}</span></div>`;

// Общий ролик 16:9: те же id, что у личного, поэтому движение титров одно и то же.
const groupHtml = (d) => `<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box;margin:0}body{width:${W}px;height:${H}px;overflow:hidden;position:relative;background:transparent;color:#fff;font-family:Bahnschrift,sans-serif}
#shade{position:absolute;left:0;right:0;bottom:0;height:430px;background:linear-gradient(180deg,#0000,#08080ef2 58%)}
#top{position:absolute;left:0;top:48px;display:flex;height:62px;line-height:62px}#top b{background:#e10600;padding:0 50px 0 60px;font-size:32px;font-style:italic;clip-path:polygon(0 0,100% 0,calc(100% - 26px) 100%,0 100%)}#top span{padding-left:18px;font-size:25px;letter-spacing:2px}
#who{position:absolute;left:0;right:0;bottom:104px;text-align:center;font:italic 700 124px/1 Bahnschrift;text-transform:uppercase}
#bar{position:absolute;left:50%;margin-left:-520px;width:1040px;bottom:36px;height:54px;line-height:54px;background:#e10600;text-align:center;font:italic 700 28px/54px Bahnschrift;letter-spacing:2px}#pts{display:none}</style>
<div id="shade"></div><div id="top"><b>F1 PREDICT</b><span>ИТОГИ 2026 ГОДА</span></div>
<div id="who">Мы — Лига Пророков</div><div id="bar">СЕЗОН 2026 · ${d.races} ${plural(d.races, 'ГОНКА', 'ГОНКИ', 'ГОНОК')}</div><div id="pts"><b></b></div>`;

function frame(t, points, TITLE) {
  const who = ease((t - TITLE) / 0.4); const bar = ease((t - TITLE - 0.2) / 0.4); const pts = ease((t - TITLE - 0.4) / 0.35);
  return { shade: ease((t - TITLE + 0.3) / 0.5), top: ease(t / 0.4), who, bar, pts, count: Math.round(points * ease((t - TITLE - 0.45) / 0.8)) };
}

async function main() {
  const [slug, clip, from = '1.1', speed = '1.3', title = '1.7', length = '4'] = process.argv.slice(2);
  const TITLE = Number(title); const LEN = Number(length); // плашка вылетает, когда разворот почти закончен
  const d = read('league.json'); const t = read('league-texts.json').people;
  const group = slug === 'l-group';
  const u = group ? { points: 0 } : d.users.find((x) => t[x.name].slug === slug);
  if (!u || !clip) throw new Error('нужны слаг из data/league-texts.json и клип');
  const { chromium } = require('../scripts/telegram/node_modules/playwright');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prophet-'));
  const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
  const browser = await chromium.launch(fs.existsSync(chrome) ? { executablePath: chrome } : {});
  try {
    const page = await browser.newPage({ viewport: { width: W, height: H } });
    await page.setContent(group ? groupHtml(d) : html(u, t[u.name], d.users.indexOf(u) + 1, t[u.name].clipColor || d.colors[u.firstTeams[0][0]] || '#8a8a99'));
    for (let i = 0; i < LEN * FPS; i++) {
      await page.evaluate((f) => {
        const s = (id) => document.getElementById(id).style;
        s('shade').opacity = f.shade; s('top').transform = `translateX(${-620 * (1 - f.top)}px)`;
        s('who').transform = `translateX(${-120 * (1 - f.who)}px)`; s('who').opacity = f.who;
        s('bar').clipPath = `inset(0 ${100 * (1 - f.bar)}% 0 0)`; s('pts').transform = `translateX(${120 * (1 - f.pts)}px)`; s('pts').opacity = f.pts;
        document.querySelector('#pts b').textContent = f.count;
      }, frame(i / FPS, u.points, TITLE));
      await page.screenshot({ path: path.join(dir, `${String(i).padStart(3, '0')}.png`), omitBackground: true });
    }
  } finally { await browser.close(); }
  const out = path.join(__dirname, 'out', `${slug}.mp4`);
  // Последний кадр — настоящее фото: держим его, пока читают титры.
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', from, '-i', clip, '-framerate', String(FPS), '-i', path.join(dir, '%03d.png'), '-filter_complex',
    `[0:v]setpts=(PTS-STARTPTS)/${speed},fps=${FPS},scale=${W}:${H}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${H},tpad=stop_mode=clone:stop_duration=${LEN}[v];[v][1:v]overlay=format=auto,format=yuv420p[o];[0:a]asetpts=PTS-STARTPTS,atempo=${speed},apad,afade=t=out:st=${LEN - 0.5}:d=0.5[a]`,
    '-map', '[o]', '-map', '[a]', '-t', String(LEN), '-c:v', 'libx264', '-crf', '18', '-preset', 'slow', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', out]);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`out/${slug}.mp4`);
}
main().catch((e) => { console.error(e.message); process.exitCode = 1; });

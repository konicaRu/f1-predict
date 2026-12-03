"""Собирает статические ассеты баннеров для Edge Function admin-notify.

Запуск (из корня репо, нужен Pillow):
    python3 scripts/banner/make-assets.py

Что делает (результат — supabase/functions/admin-notify/banner-assets.ts, base64-строки,
чтобы ассеты гарантированно попали в бандл `supabase functions deploy`):
  1. THANKS_TEXT — блок текста «СПАСИБО ЗА ПРОГНОЗ! / THANK YOU… / OBRIGADO…» на прозрачном
     фоне, по одному на каждый региональный шрифт из supabase/functions/_shared/banner-fonts.json.
     Edge Function вписывает его в пустой картуш, который нарисовала модель. Текст рисуем МЫ:
     бесплатные модели путают кириллицу (проверено 2026-11-27).
  2. OVERLAY — запасной слой 1536x512: кремовая панель справа с тем же текстом классическим
     шрифтом. Им накрываем сцену, если модель так и не нарисовала пустой картуш.

Шрифты — системные URW base35 с кириллицей (AGPL с font exception, см. fonts/COPYRIGHT-urw-base35.txt),
скопированы в scripts/banner/fonts/. Строка на языке страны (поле `local` в banner-fonts.json) —
DejaVu Sans Bold (свободная лицензия, fonts/COPYRIGHT-dejavu.txt); Pillow должен быть собран с raqm.
Для арабского региона главный шрифт — Nimbus Sans Bold Italic: прежний каллиграфический Z003
читался плохо (2026-12-03).
"""
import base64
import io
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
FONTS = HERE / 'fonts'
CONFIG = json.loads((ROOT / 'supabase/functions/_shared/banner-fonts.json').read_text(encoding='utf-8'))
OUT_TS = ROOT / 'supabase/functions/admin-notify/banner-assets.ts'
PREVIEW = HERE / 'preview'

W, H = 1536, 512
CREAM = (246, 236, 212)
GREEN = (28, 72, 45)
GOLD = (184, 140, 52)


def font(key, size):
    return ImageFont.truetype(str(FONTS / CONFIG[key]['file']), size)


def fit(draw, text, key, max_w, size):
    while size > 10:
        f = font(key, size)
        if draw.textlength(text, font=f) <= max_w:
            return f
        size -= 2
    return f


def draw_lines(d, key, cx, rows, ink, max_w):
    """rows: [(text, y, size, color|None)] — color None = ink. Светлый ореол вокруг букв
    гарантирует читаемость, даже если под текстом окажется фактура бумаги."""
    for text, y, size, color in rows:
        f = fit(d, text, key, max_w, size)
        d.text((cx, y), text, font=f, fill=color or ink, anchor='mm', stroke_width=max(2, size // 22), stroke_fill=CREAM)


def make_thanks_block(key) -> bytes:
    # Пропорции ~1.6:1 — под картуш в правой половине баннера (≈0.3×0.6 картинки).
    bw, bh = 1200, 760
    im = Image.new('RGBA', (bw, bh), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    ink = tuple(CONFIG[key]['ink'])
    cx, max_w = bw // 2, bw - 40
    draw_lines(d, key, cx, [
        ('СПАСИБО', 120, 190, None),
        ('ЗА ПРОГНОЗ!', 300, 170, None),
    ], ink, max_w)
    # Главное — русская строка: второстепенные не шире её, иначе широкий шрифт (Z003) растягивает
    # блок по английской строке, и при вписывании в картуш «СПАСИБО» становится мелким.
    ru_w = max(d.textlength(t, font=fit(d, t, key, max_w, sz)) for t, sz in (('СПАСИБО', 190), ('ЗА ПРОГНОЗ!', 170)))
    d.line([(cx - 330, 420), (cx + 330, 420)], fill=GOLD, width=8)
    local = CONFIG[key].get('local')
    if local:
        # Одна строка на языке страны гонки (Абу-Даби — арабский, 2026-12-03). Арабице нужна
        # сборка Pillow с raqm: без неё буквы не соединяются и идут слева направо.
        size = 110
        while size > 10:
            f = ImageFont.truetype(str(FONTS / local['file']), size, layout_engine=ImageFont.Layout.RAQM)
            opts = dict(font=f, direction=local.get('dir'), language=local.get('lang'))
            if d.textlength(local['text'], **opts) <= ru_w:
                break
            size -= 2
        d.text((cx, 590), local['text'], fill=GREEN, anchor='mm', stroke_width=max(2, size // 22), stroke_fill=CREAM, **opts)
    else:
        draw_lines(d, key, cx, [
            ('THANK YOU FOR YOUR PREDICTION!', 525, 80, GREEN),
            ('OBRIGADO PELO PALPITE!', 660, 80, GREEN),
        ], ink, ru_w)
    im = im.crop(im.getbbox())
    # Картуш на баннере не шире ~0.42×1536 ≈ 650 px — больше хранить незачем (размер бандла).
    if im.width > 700:
        im = im.resize((700, round(im.height * 700 / im.width)), Image.LANCZOS)
    # Палитра на 64 цвета с альфой: текст в 2-3 цветах, а полноцветный RGBA раздувал бандл в разы.
    im = im.quantize(colors=64, method=Image.Quantize.FASTOCTREE)
    buf = io.BytesIO()
    im.save(buf, 'PNG', optimize=True)
    return buf.getvalue()


def make_overlay() -> bytes:
    panel_x, fade = 640, 140
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    px = im.load()
    for x in range(panel_x, W):
        # Непрозрачная: если модель всё же написала на сцене свой текст, он не должен просвечивать.
        a = 255 if x >= panel_x + fade else int(255 * (x - panel_x) / fade)
        for y in range(H):
            px[x, y] = (*CREAM, a)
    block = Image.open(io.BytesIO(make_thanks_block('classic'))).convert('RGBA')
    box_w, box_h = W - (panel_x + fade // 2) - 60, H - 80
    scale = min(box_w / block.width, box_h / block.height)
    block = block.resize((int(block.width * scale), int(block.height * scale)), Image.LANCZOS)
    x = panel_x + fade // 2 + (box_w - block.width) // 2 + 30
    im.alpha_composite(block, (x, (H - block.height) // 2))
    im = im.quantize(colors=128, method=Image.Quantize.FASTOCTREE)
    buf = io.BytesIO()
    im.save(buf, 'PNG', optimize=True)
    return buf.getvalue()


def main():
    PREVIEW.mkdir(exist_ok=True)
    b64 = lambda b: base64.b64encode(b).decode()
    blocks = {}
    for key in CONFIG:
        png = make_thanks_block(key)
        (PREVIEW / f'thanks-{key}.png').write_bytes(png)
        blocks[key] = png
    overlay = make_overlay()
    (PREVIEW / 'overlay.png').write_bytes(overlay)
    for key, png in blocks.items():
        print(f'  {key}: {len(png) // 1024} КБ')
    print(f'  overlay: {len(overlay) // 1024} КБ')
    lines = [
        '// СГЕНЕРИРОВАНО scripts/banner/make-assets.py — не править руками.',
        '// THANKS_TEXT: блок текста «Спасибо за прогноз» по региональным шрифтам (banner-fonts.json);',
        '// OVERLAY: запасной слой 1536x512 (кремовая панель + текст), если пустого картуша не нашлось.',
        'export const THANKS_TEXT_B64: Record<string, string> = {',
        *[f'  {k}: "{b64(v)}",' for k, v in blocks.items()],
        '};',
        f'export const OVERLAY_PNG_B64 = "{b64(overlay)}";',
        '',
    ]
    OUT_TS.write_text('\n'.join(lines), encoding='utf-8')
    total = sum(len(v) for v in blocks.values()) + len(overlay)
    print(f'{len(blocks)} блоков текста + overlay, {total // 1024} КБ -> {OUT_TS.relative_to(ROOT)}')


if __name__ == '__main__':
    main()

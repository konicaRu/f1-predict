import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { buildMessage, isQuietHours, toBase64 } from './format.ts';

Deno.test('buildMessage: registration', () => {
  const text = buildMessage({ event_type: 'registration', display_name: 'Дима' });
  assertEquals(text, '🆕 Новый участник: Дима');
});

Deno.test('buildMessage: prediction', () => {
  const text = buildMessage({
    event_type: 'prediction',
    display_name: 'Дима',
    race_name: 'Belgian Grand Prix',
  });
  assertEquals(text, '📝 Дима поставил прогноз на Belgian Grand Prix');
});

Deno.test('buildMessage: result', () => {
  const text = buildMessage({ event_type: 'result', race_name: 'Belgian Grand Prix' });
  assertEquals(text, '🏁 Результат гонки Belgian Grand Prix занесён в систему');
});

Deno.test('buildMessage: registration — экранирует HTML в display_name', () => {
  const text = buildMessage({ event_type: 'registration', display_name: '<b>Дима</b> & co' });
  assertEquals(text, '🆕 Новый участник: &lt;b&gt;Дима&lt;/b&gt; &amp; co');
});

Deno.test('buildMessage: prediction — экранирует HTML в display_name и race_name', () => {
  const text = buildMessage({
    event_type: 'prediction',
    display_name: '<script>Дима</script>',
    race_name: 'Belgian & Dutch Grand Prix',
  });
  assertEquals(
    text,
    '📝 &lt;script&gt;Дима&lt;/script&gt; поставил прогноз на Belgian &amp; Dutch Grand Prix',
  );
});

Deno.test('isQuietHours: 09:59 МСК (06:59 UTC) -> тихо', () => {
  assertEquals(isQuietHours(new Date('2026-08-06T06:59:00Z')), true);
});

Deno.test('isQuietHours: 10:00 МСК (07:00 UTC) -> не тихо', () => {
  assertEquals(isQuietHours(new Date('2026-08-06T07:00:00Z')), false);
});

Deno.test('isQuietHours: 20:59 МСК (17:59 UTC) -> не тихо', () => {
  assertEquals(isQuietHours(new Date('2026-08-06T17:59:00Z')), false);
});

Deno.test('isQuietHours: 21:00 МСК (18:00 UTC) -> тихо', () => {
  assertEquals(isQuietHours(new Date('2026-08-06T18:00:00Z')), true);
});

Deno.test('isQuietHours: 00:00 МСК (21:00 UTC предыдущего дня) -> тихо', () => {
  assertEquals(isQuietHours(new Date('2026-08-05T21:00:00Z')), true);
});

Deno.test('buildMessage: pool_change — добавлен в состав', () => {
  const text = buildMessage({
    event_type: 'pool_change',
    race_name: 'Italian Grand Prix',
    driver_code: 'TSU',
    driver_name: 'Yuki Tsunoda',
    action: 'added',
  });
  assertEquals(text, '🔄 Italian Grand Prix: Yuki Tsunoda (TSU) добавлен в состав.');
});

Deno.test('buildMessage: pool_change — добавлен в состав, с причиной', () => {
  const text = buildMessage({
    event_type: 'pool_change',
    race_name: 'Italian Grand Prix',
    driver_code: 'TSU',
    driver_name: 'Yuki Tsunoda',
    action: 'added',
    reason: 'заменяет Аджара',
  });
  assertEquals(text, '🔄 Italian Grand Prix: Yuki Tsunoda (TSU) добавлен в состав — заменяет Аджара.');
});

Deno.test('buildMessage: pool_change — не участвует, с причиной', () => {
  const text = buildMessage({
    event_type: 'pool_change',
    race_name: 'Italian Grand Prix',
    driver_code: 'HAD',
    driver_name: 'Isack Hadjar',
    action: 'out',
    reason: 'Травма запястья',
  });
  assertEquals(text, '🔄 Italian Grand Prix: Isack Hadjar (HAD) отмечен как не участвует — Травма запястья.');
});

Deno.test('buildMessage: pool_change — не участвует, без причины', () => {
  const text = buildMessage({
    event_type: 'pool_change',
    race_name: 'Italian Grand Prix',
    driver_code: 'HAD',
    driver_name: 'Isack Hadjar',
    action: 'out',
  });
  assertEquals(text, '🔄 Italian Grand Prix: Isack Hadjar (HAD) отмечен как не участвует.');
});

Deno.test('buildMessage: pool_change — экранирует HTML в причине', () => {
  const text = buildMessage({
    event_type: 'pool_change',
    race_name: 'Italian Grand Prix',
    driver_code: 'HAD',
    driver_name: 'Isack Hadjar',
    action: 'out',
    reason: '<b>травма</b>',
  });
  assertEquals(text, '🔄 Italian Grand Prix: Isack Hadjar (HAD) отмечен как не участвует — &lt;b&gt;травма&lt;/b&gt;.');
});

Deno.test('buildMessage: pool_change — экранирует HTML в имени/коде/гонке', () => {
  const text = buildMessage({
    event_type: 'pool_change',
    race_name: 'Belgian & Dutch Grand Prix',
    driver_code: '<X>',
    driver_name: '<script>Тест</script>',
    action: 'added',
  });
  assertEquals(
    text,
    '🔄 Belgian &amp; Dutch Grand Prix: &lt;script&gt;Тест&lt;/script&gt; (&lt;X&gt;) добавлен в состав.',
  );
});

Deno.test('toBase64: картинка больше одного куска восстанавливается без потерь', () => {
  const bytes = Uint8Array.from({ length: 100_000 }, (_, i) => i % 256);
  assertEquals(Uint8Array.from(atob(toBase64(bytes)), (c) => c.charCodeAt(0)), bytes);
});

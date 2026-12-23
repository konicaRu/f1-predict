// supabase/functions/admin-notify/index.ts
import { withSupabase } from 'npm:@supabase/server';
import { buildMessage, isQuietHours, toBase64 } from './format.ts';
import type { ResolvedEvent } from './format.ts';
import { generateScene, makeThanksImage } from './banner.ts';

const ADMIN_CHAT_ID = Deno.env.get('TELEGRAM_ADMIN_CHAT_ID');

// Возвращает JPEG баннера «Спасибо за прогноз»; null — когда рисовать не положено (прогноза нет
// в БД, событие выдумано, баннер на эту пару уже заказывали). Любой настоящий сбой бросает
// исключение: вызывающий код гасит его, чтобы не потерять само уведомление, но пишет в пульс —
// сторож сообщит админу.
async function makeBanner(
  supabaseAdmin: any,
  userId: string,
  raceId: number,
  raceName: string,
  warnings: string[],
): Promise<Uint8Array | null> {
  const accountId = Deno.env.get('CLOUDFLARE_ACCOUNT_ID');
  const token = Deno.env.get('CLOUDFLARE_API_TOKEN');
  if (!accountId || !token) throw new Error('CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN не настроены в секретах Supabase');

  // Антизлоупотребление. Эндпоинт намеренно открыт под публичным anon-ключом (см. комментарий
  // у export default), поэтому событие может быть выдуманным. Нет реального прогноза в БД —
  // нет и обращения к модели.
  const { data: pred, error: predError } = await supabaseAdmin
    .from('predictions')
    .select('race_id')
    .eq('user_id', userId)
    .eq('race_id', raceId)
    .maybeSingle();
  if (predError) throw new Error(`проверка прогноза: ${predError.message}`);
  if (!pred) {
    console.warn(`admin-notify: прогноза (user=${userId}, race=${raceId}) нет в БД, баннер пропущен`);
    return null;
  }

  // Заявка до генерации: первичный ключ (user_id, race_id) пускает только один заказ на пару.
  // Триггер на predictions срабатывает только на INSERT, так что второй вызов с той же парой —
  // это повтор извне, и жечь на него бесплатную квоту Workers AI незачем. Промпт допишем после.
  const { error: claimError } = await supabaseAdmin
    .from('prediction_banners')
    .insert({ user_id: userId, race_id: raceId, prompt: '' });
  if (claimError) {
    if (claimError.code === '23505') {
      console.warn(`admin-notify: баннер (user=${userId}, race=${raceId}) уже заказывали, повтор пропущен`);
      return null;
    }
    throw new Error(`prediction_banners: ${claimError.message}`);
  }

  try {
    const banner = await makeThanksImage(raceName, (prompt, deadline) => generateScene(prompt, accountId, token, { deadline }));
    if (banner.fallback) warnings.push(`баннер для ${raceName}: пустого картуша нет ни на одной из ${banner.scenes} сцен, наложена запасная панель`);
    await supabaseAdmin.from('prediction_banners')
      .update({ prompt: banner.prompt }).eq('user_id', userId).eq('race_id', raceId);
    return banner.jpeg;
  } catch (e) {
    // Снимаем заявку: иначе после разового сбоя эту пару уже никогда не перерисовать вручную.
    await supabaseAdmin.from('prediction_banners').delete().eq('user_id', userId).eq('race_id', raceId);
    throw e;
  }
}

async function sendPhoto(botToken: string, chatId: string, photo: Uint8Array, caption: string): Promise<any> {
  const form = new FormData();
  form.append('chat_id', chatId);
  form.append('caption', caption);
  form.append('parse_mode', 'HTML');
  form.append('photo', new Blob([new Uint8Array(photo)], { type: 'image/jpeg' }), 'banner.jpg');
  const res = await fetch(`https://api.telegram.org/bot${botToken}/sendPhoto`, { method: 'POST', body: form });
  return await res.json();
}

// Пишет в пульс только проблемы: admin-notify дёргается на каждое событие, а сторожу нужны лишь
// сбои (ok=false) и проглоченные ошибки — их он покажет разовым предупреждением.
async function sendText(botToken: string, chatId: string, text: string): Promise<any> {
  const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML' }),
  });
  return await res.json();
}

async function recordProblems(db: any, ok: boolean, errors: string[]): Promise<void> {
  if (ok && errors.length === 0) return;
  const { error } = await db.from('job_runs').insert({ job: 'admin-notify', ok, errors: errors.map((e) => e.slice(0, 500)) });
  if (error) console.error(`admin-notify: не удалось записать пульс: ${error.message}`);
}

// Запрос от залогиненного админа? Токен из Authorization проверяет Supabase Auth (подпись, срок),
// флаг is_admin читаем из public.users. Публичный ключ вместо токена пользователя -> false.
async function isAdminRequest(req: Request, supabaseAdmin: any): Promise<boolean> {
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return false;
  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data?.user) return false;
  const { data: row } = await (supabaseAdmin.from('users') as any)
    .select('is_admin').eq('id', data.user.id).maybeSingle();
  return row?.is_admin === true;
}

async function handle(req: Request, ctx: any, warnings: string[]): Promise<Response> {
  const botToken = Deno.env.get('TELEGRAM_BOT_TOKEN');
  if (!botToken) {
    return Response.json({ error: 'TELEGRAM_BOT_TOKEN не настроен' }, { status: 500 });
  }
  if (!ADMIN_CHAT_ID) {
    return Response.json({ error: 'TELEGRAM_ADMIN_CHAT_ID не настроен' }, { status: 500 });
  }

  let body: { event_type?: string; payload?: Record<string, unknown> };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'некорректный JSON' }, { status: 400 });
  }

  const { supabaseAdmin } = ctx;
  const usersTable = supabaseAdmin.from('users') as any;
  const racesTable = supabaseAdmin.from('races') as any;
  let resolved: ResolvedEvent;
  let banner: Uint8Array | null = null;

  if (body.event_type === 'registration') {
    const displayName = body.payload?.display_name;
    resolved = {
      event_type: 'registration',
      display_name: typeof displayName === 'string' ? displayName : '(без имени)',
    };
  } else if (body.event_type === 'prediction') {
    const { data: user, error: userError } = await usersTable
      .select('display_name')
      .eq('id', body.payload?.user_id)
      .maybeSingle();
    if (userError) {
      console.error(`admin-notify: ошибка lookup users (id=${body.payload?.user_id}):`, userError.message);
    }
    const { data: race, error: raceError } = await racesTable
      .select('name')
      .eq('id', body.payload?.race_id)
      .maybeSingle();
    if (raceError) {
      console.error(`admin-notify: ошибка lookup races (id=${body.payload?.race_id}):`, raceError.message);
    }
    const displayName = user?.display_name ?? '(неизвестный участник)';
    const raceNameText = race?.name ?? '(неизвестная гонка)';

    // Баннер — украшение, а не суть события. Любой сбой (нет ключа, Workers AI лежит, исчерпана
    // дневная квота, таймаут) гасим здесь и уходим с сухим текстом: админ обязан узнать о прогнозе.
    if (race?.name) {
      try {
        banner = await makeBanner(supabaseAdmin, String(body.payload?.user_id), Number(body.payload?.race_id), race.name, warnings);
      } catch (e) {
        console.warn(`admin-notify: баннер не сгенерирован: ${(e as Error).message}`);
        warnings.push(`баннер для ${displayName} не сгенерирован: ${(e as Error).message}`);
      }
    }

    resolved = {
      event_type: 'prediction',
      display_name: displayName,
      race_name: raceNameText,
    };
  } else if (body.event_type === 'result') {
    const { data: race, error: raceError } = await racesTable
      .select('name')
      .eq('id', body.payload?.race_id)
      .maybeSingle();
    if (raceError) {
      console.error(`admin-notify: ошибка lookup races (id=${body.payload?.race_id}):`, raceError.message);
    }
    resolved = { event_type: 'result', race_name: race?.name ?? '(неизвестная гонка)' };
  } else if (body.event_type === 'pool_change') {
    // pool_change уходит в ОБЩИЙ чат лиги сразу и без журнала повторов, поэтому его, в отличие от
    // событий из триггеров, может слать только залогиненный админ (браузер шлёт его access token в
    // Authorization). Иначе любой с публичным anon-ключом засыпал бы общий чат (ревью 2026-11-30).
    if (!(await isAdminRequest(req, supabaseAdmin))) {
      return Response.json({ error: 'pool_change: только для администратора' }, { status: 403 });
    }
    const driversTable = supabaseAdmin.from('drivers') as any;
    const poolTable = supabaseAdmin.from('race_driver_pool') as any;
    const { data: race, error: raceError } = await racesTable
      .select('name')
      .eq('id', body.payload?.race_id)
      .maybeSingle();
    if (raceError) {
      console.error(`admin-notify: ошибка lookup races (id=${body.payload?.race_id}):`, raceError.message);
    }
    const { data: driver, error: driverError } = await driversTable
      .select('code, name')
      .eq('id', body.payload?.driver_id)
      .maybeSingle();
    if (driverError) {
      console.error(`admin-notify: ошибка lookup drivers (id=${body.payload?.driver_id}):`, driverError.message);
    }
    // Не доверяем action/reason из payload напрямую — сообщение может описывать только то, что
    // РЕАЛЬНО сейчас в БД, иначе кто угодно с публичным anon-ключом мог бы разослать в общий чат
    // произвольный выдуманный текст под видом настоящей замены пилота.
    const { data: poolRow, error: poolError } = await poolTable
      .select('out_reason, added_reason')
      .eq('race_id', body.payload?.race_id)
      .eq('driver_id', body.payload?.driver_id)
      .maybeSingle();
    if (poolError) {
      console.error(`admin-notify: ошибка lookup race_driver_pool (race_id=${body.payload?.race_id}, driver_id=${body.payload?.driver_id}):`, poolError.message);
    }
    if (!poolRow) {
      return Response.json({ error: 'pool_change: пилот не найден в пуле этой гонки' }, { status: 404 });
    }
    const action = poolRow.out_reason ? 'out' : 'added';
    const reason = (action === 'out' ? poolRow.out_reason : poolRow.added_reason) ?? undefined;
    resolved = {
      event_type: 'pool_change',
      race_name: race?.name ?? '(неизвестная гонка)',
      driver_code: driver?.code ?? '?',
      driver_name: driver?.name ?? '(неизвестный пилот)',
      action,
      reason,
    };
  } else {
    return Response.json({ error: `неизвестный event_type: ${body.event_type}` }, { status: 400 });
  }

  const text = buildMessage(resolved);

  // Ночью в общий чат тоже не пишем (решение пользователя 2026-12-23, для всех сообщений): кладём
  // в очередь с chat='general', утром её разошлёт adminflush (scripts/telegram/notify.js).
  const quiet = isQuietHours(new Date());
  const queue = (row: { text: string; photo_b64: string | null; chat: 'admin' | 'general' }) =>
    (supabaseAdmin.from('admin_notification_queue') as any).insert(row);

  // pool_change — важное для игроков сообщение (замена/травма пилота): днём сразу, ночью в очередь.
  if (resolved.event_type === 'pool_change' && quiet) {
    const { error } = await queue({ text, photo_b64: null, chat: 'general' });
    if (error) warnings.push(`замена пилота не легла в очередь общего чата: ${error.message}`);
  } else if (resolved.event_type === 'pool_change') {
    const generalChatId = Deno.env.get('TELEGRAM_CHAT_ID');
    if (!generalChatId) {
      return Response.json({ error: 'TELEGRAM_CHAT_ID не настроен' }, { status: 500 });
    }
    const generalRes = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: generalChatId, text, parse_mode: 'HTML' }),
    });
    const generalData = await generalRes.json();
    if (!generalData.ok) {
      // Не прерываем запрос — реальное изменение пула уже произошло, и админ должен узнать
      // о нём независимо от того, ушло ли сообщение в общий чат игрокам.
      console.error(`admin-notify: Telegram API error (общий чат): ${JSON.stringify(generalData)}`);
      warnings.push(`замена пилота не ушла в общий чат: ${JSON.stringify(generalData)}`);
    }
  }

  // «Спасибо за прогноз» (баннер, а без него — текст) уходит в ОБЩИЙ чат лиги: днём сразу,
  // ночью в очередь на утро. Только при готовом
  // баннере: он гарантирует, что прогноз реально есть в БД (эндпоинт открыт под anon-ключом, и
  // выдуманное событие не должно попасть в общий чат). Сорвалась генерация — общий чат молчит,
  // админ получает текст, сторож — предупреждение. Содержимого прогноза
  // в сообщении нет — только имя и гонка, слепой прогноз не страдает. Админу остаётся текст.
  // Повтор извне не задублирует баннер: makeBanner() пускает один заказ на пару (user, race).
  if (resolved.event_type === 'prediction' && banner && quiet) {
    const { error } = await queue({ text, photo_b64: toBase64(banner), chat: 'general' });
    if (error) warnings.push(`«Спасибо за прогноз» не легло в очередь общего чата: ${error.message}`);
  } else if (resolved.event_type === 'prediction' && banner) {
    const generalChatId = Deno.env.get('TELEGRAM_CHAT_ID');
    if (!generalChatId) {
      warnings.push('TELEGRAM_CHAT_ID не настроен — «Спасибо за прогноз» не ушло в общий чат');
    } else {
      let data = await sendPhoto(botToken, generalChatId, banner, text);
      if (!data.ok) {
        console.error(`admin-notify: sendPhoto в общий чат не прошёл: ${JSON.stringify(data)}`);
        warnings.push(`баннер не ушёл в общий чат: ${JSON.stringify(data).slice(0, 300)}`);
        data = await sendText(botToken, generalChatId, text);
        if (!data.ok) warnings.push(`«Спасибо за прогноз» не ушло в общий чат: ${JSON.stringify(data).slice(0, 300)}`);
      }
    }
  }

  if (quiet) {
    const { error } = await queue({ text, photo_b64: null, chat: 'admin' });
    if (error) {
      return Response.json({ error: `queue insert: ${error.message}` }, { status: 500 });
    }
    return Response.json({ queued: true, banner: !!banner });
  }

  const data = await sendText(botToken, ADMIN_CHAT_ID, text);
  if (!data.ok) {
    return Response.json({ error: `Telegram API error: ${JSON.stringify(data)}` }, { status: 500 });
  }
  return Response.json({ sent: true, banner: !!banner });
}

export default {
  // Намеренно без вторичной аутентификации сверх publishable-ключа (в отличие от
  // telegram-auth/index.ts, который добавляет HMAC-проверку поверх той же обёртки).
  // Любой, у кого есть anon-ключ (он и так публичный, зашит в бандл фронтенда),
  // может дёрнуть этот эндпоинт напрямую с произвольным event_type/payload.
  // Осознанный риск, принят на code review: худший случай — спам в личку админа
  // в Telegram (можно замьютить/заблокировать), утечки данных нет. Не оверсайт.
  fetch: withSupabase({ auth: 'publishable' }, async (req, ctx) => {
    const warnings: string[] = [];
    let res: Response;
    try {
      res = await handle(req, ctx, warnings);
    } catch (e) {
      res = Response.json({ error: (e as Error).message }, { status: 500 });
    }
    // 4xx (кривой JSON, неизвестный event_type, чужой пилот) — это запросы извне с anon-ключом,
    // а не наш сбой: в пульс не пишем, иначе любой желающий мог бы засыпать админа тревогами.
    if (res.status >= 500) {
      const body = await res.clone().json().catch(() => ({}));
      await recordProblems(ctx.supabaseAdmin, false, [String(body.error ?? `HTTP ${res.status}`), ...warnings]);
    } else {
      await recordProblems(ctx.supabaseAdmin, true, warnings);
    }
    return res;
  }),
};

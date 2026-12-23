export type ResolvedEvent =
  | { event_type: 'registration'; display_name: string }
  | { event_type: 'prediction'; display_name: string; race_name: string }
  | { event_type: 'result'; race_name: string }
  | {
      event_type: 'pool_change';
      race_name: string;
      driver_code: string;
      driver_name: string;
      action: 'added' | 'out';
      reason?: string;
    };

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function buildMessage(event: ResolvedEvent): string {
  switch (event.event_type) {
    case 'registration':
      return `🆕 Новый участник: ${escapeHtml(event.display_name)}`;
    case 'prediction':
      // С баннером этот текст уходит подписью к фото (одним сообщением: админ пересылает его
      // в общий чат штатным «Переслать», и пересылать удобнее что-то одно).
      return `📝 ${escapeHtml(event.display_name)} поставил прогноз на ${escapeHtml(event.race_name)}`;
    case 'result':
      return `🏁 Результат гонки ${escapeHtml(event.race_name)} занесён в систему`;
    case 'pool_change': {
      const driver = `${escapeHtml(event.driver_name)} (${escapeHtml(event.driver_code)})`;
      const reason = event.reason ? ` — ${escapeHtml(event.reason)}` : '';
      if (event.action === 'added') {
        return `🔄 ${escapeHtml(event.race_name)}: ${driver} добавлен в состав${reason}.`;
      }
      return `🔄 ${escapeHtml(event.race_name)}: ${driver} отмечен как не участвует${reason}.`;
    }
  }
}

// Тихие часы — 21:00-10:00 МСК, единые для всех уведомлений (решение пользователя 2026-12-23).
export function isQuietHours(date: Date): boolean {
  const formatted = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Moscow',
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(date);
  const mskHour = Number(formatted);
  return mskHour < 10 || mskHour >= 21;
}

// Картинка для очереди (admin_notification_queue.photo_b64). Кусками: у fromCharCode предел аргументов.
export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

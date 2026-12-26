export class TelegramError extends Error {
  constructor(method, code, description) {
    super(`Telegram ${method} 失敗 (${code}): ${description}`);
    this.code = code;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const createTelegram = (token, base = 'https://api.telegram.org') => {
  const call = async (method, body = {}, { signal, retries = 2 } = {}) => {
    const res = await fetch(`${base}/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: signal ?? AbortSignal.timeout(30000),
    });
    const data = await res.json();
    if (data.ok) return data.result;

    const wait = data.parameters?.retry_after;
    if (data.error_code === 429 && wait && retries > 0) {
      await sleep(wait * 1000);
      return call(method, body, { signal, retries: retries - 1 });
    }
    throw new TelegramError(method, data.error_code, data.description);
  };

  return {
    call,
    sendPhoto: (chatId, photo, caption, extra = {}) =>
      call('sendPhoto', { chat_id: chatId, photo, caption, parse_mode: 'HTML', ...extra }),
    sendMessage: (chatId, text, extra = {}) =>
      call('sendMessage', {
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
        ...extra,
      }),
  };
};

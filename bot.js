import { dislikeButton, escapeHtml, subLabel } from './format.js';
import { extractUrls, normalizeListUrl } from './url.js';

export const COMMANDS = [
  { command: 'add', description: '新增訂閱：/add 網址 [名稱]' },
  { command: 'list', description: '列出我的訂閱' },
  { command: 'remove', description: '刪除訂閱（可多選）' },
  { command: 'pause', description: '暫停通知：/pause 1 2' },
  { command: 'resume', description: '恢復通知：/resume 1 2' },
  { command: 'rename', description: '改名稱：/rename 1 新名稱' },
  { command: 'check', description: '立刻檢查一次' },
  { command: 'reset', description: '清除我的通知紀錄並重新推播' },
  { command: 'help', description: '使用說明' },
];

const HELP = [
  '<b>591 租屋訂閱</b>',
  '到 591 勾好條件，把網址直接貼給我就完成訂閱。',
  '每間房下方的「👎 不喜歡」可讓它之後不再出現。',
  '',
  ...COMMANDS.map((c) => `/${c.command} — ${escapeHtml(c.description)}`),
].join('\n');

// 選填的白名單（逗號分隔的 Telegram user id）；留空代表所有人都能 /start
export const parseAllowed = (value) =>
  new Set((value ?? '').split(',').map((s) => s.trim()).filter(Boolean));

export const createBot = ({ store, tg, checker, allowed, maxSubs = 10 }) => {
  const selections = new Map(); // chatId -> Set<subId>，/remove 多選用
  const checking = new Set(); // 避免連按 /check 塞爆佇列

  const isAllowed = (userId) => allowed.size === 0 || allowed.has(String(userId));

  // 「1 3」「1,3」都接受
  const parseIds = (args) =>
    [...new Set(args.split(/[\s,、]+/).map((s) => Number(s.replace('#', ''))))].filter(
      (n) => Number.isInteger(n) && n > 0
    );

  const add = async (chatId, text) => {
    const urls = extractUrls(text);
    if (urls.length === 0) {
      return tg.sendMessage(chatId, '請附上 591 的搜尋結果網址：\n/add 網址 [名稱]');
    }
    // 只有單一網址時，網址後面的文字當名稱
    const name =
      urls.length === 1
        ? text.slice(text.indexOf(urls[0]) + urls[0].length).trim().slice(0, 30)
        : '';

    for (const raw of urls) {
      const url = normalizeListUrl(raw);
      if (!url) {
        await tg.sendMessage(
          chatId,
          `❌ 不支援這個網址：${escapeHtml(raw.slice(0, 200))}\n只接受 rent.591.com.tw 帶有搜尋條件的列表頁。`
        );
        continue;
      }
      const subs = await store.listSubs(chatId);
      const dup = subs.find((s) => s.url === url);
      if (dup) {
        await tg.sendMessage(chatId, `這組條件已經訂閱過了：${subLabel(dup)}`);
        continue;
      }
      if (subs.length >= maxSubs) {
        return tg.sendMessage(chatId, `最多 ${maxSubs} 組訂閱，請先用 /remove 刪除。`);
      }
      const sub = await store.addSub(chatId, { url, name });
      await tg.sendMessage(chatId, `已新增 ${subLabel(sub)}，正在抓取第一次資料…`);
      // 不等待：爬取很慢，不能卡住其他指令
      checker.checkSub(chatId, sub.id);
    }
  };

  const list = async (chatId) => {
    const subs = await store.listSubs(chatId);
    if (subs.length === 0) return tg.sendMessage(chatId, '目前沒有訂閱，貼上 591 網址即可新增。');
    const lines = subs.map(
      (s) =>
        `${s.paused ? '⏸' : '▶️'} <b>${subLabel(s)}</b>\n<a href="${escapeHtml(s.url)}">查看搜尋條件</a>`
    );
    return tg.sendMessage(chatId, lines.join('\n\n'));
  };

  const keyboard = (subs, selected) => ({
    inline_keyboard: [
      ...subs.map((s) => [
        {
          text: `${selected.has(s.id) ? '☑️' : '⬜️'} #${s.id} ${s.name}`.trim(),
          callback_data: `rm:t:${s.id}`,
        },
      ]),
      [
        { text: `🗑 刪除所選 (${selected.size})`, callback_data: 'rm:ok' },
        { text: '取消', callback_data: 'rm:cancel' },
      ],
    ],
  });

  const remove = async (chatId, args) => {
    const ids = parseIds(args);
    if (ids.length > 0) {
      const n = await store.removeSubs(chatId, ids);
      return tg.sendMessage(chatId, n > 0 ? `已刪除 ${n} 組訂閱。` : '找不到這些編號，用 /list 查看。');
    }
    const subs = await store.listSubs(chatId);
    if (subs.length === 0) return tg.sendMessage(chatId, '目前沒有訂閱。');
    selections.set(chatId, new Set());
    return tg.sendMessage(chatId, '勾選要刪除的訂閱：', {
      reply_markup: keyboard(subs, new Set()),
    });
  };

  const setPaused = async (chatId, args, paused) => {
    const ids = parseIds(args);
    if (ids.length === 0) {
      return tg.sendMessage(chatId, `請指定編號，例如 /${paused ? 'pause' : 'resume'} 1 2`);
    }
    const done = [];
    for (const id of ids) {
      if (await store.updateSub(chatId, id, { paused, failures: 0 })) done.push(`#${id}`);
    }
    return tg.sendMessage(
      chatId,
      done.length ? `已${paused ? '暫停' : '恢復'} ${done.join(' ')}` : '找不到這些編號。'
    );
  };

  const rename = async (chatId, args) => {
    const match = args.match(/^#?(\d+)\s+(.+)$/s);
    if (!match) return tg.sendMessage(chatId, '用法：/rename 1 新名稱');
    const ok = await store.updateSub(chatId, Number(match[1]), {
      name: match[2].trim().slice(0, 30),
    });
    return tg.sendMessage(chatId, ok ? '已改名。' : '找不到這個編號。');
  };

  const check = async (chatId) => {
    if (checking.has(chatId)) return tg.sendMessage(chatId, '上一次檢查還在進行中。');
    const subs = (await store.listSubs(chatId)).filter((s) => !s.paused);
    if (subs.length === 0) return tg.sendMessage(chatId, '沒有啟用中的訂閱。');
    checking.add(chatId);
    await tg.sendMessage(chatId, `開始檢查 ${subs.length} 組訂閱…`);
    Promise.all(subs.map((s) => checker.checkSub(chatId, s.id)))
      .then((results) => {
        const count = results.reduce((sum, r) => sum + r.count, 0);
        const failed = results.filter((r) => r.status === 'failed').length;
        return tg.sendMessage(
          chatId,
          `檢查完成：${count} 筆新物件${failed ? `，${failed} 組抓取失敗` : ''}。`
        );
      })
      .catch((error) => console.error('check:', error.message))
      .finally(() => checking.delete(chatId));
  };

  const reset = async (chatId) => {
    if (checking.has(chatId)) return tg.sendMessage(chatId, '檢查還在進行中，完成後再試。');
    await checker.resetSeen(chatId);
    await tg.sendMessage(chatId, '已清除你的通知紀錄（訂閱與不喜歡標記保留）。');
    return check(chatId);
  };

  const onMessage = async ({ chat, from, text }) => {
    if (!text || chat.type !== 'private') return;
    const chatId = String(chat.id);
    if (!isAllowed(from.id)) {
      return tg.sendMessage(chatId, `尚未開放使用。你的 Telegram ID 是 <code>${from.id}</code>`);
    }

    const match = text.match(/^\/(\w+)(?:@\w+)?\s*([\s\S]*)$/);
    if (match?.[1] === 'start') {
      await store.register(from.id);
      return tg.sendMessage(chatId, HELP);
    }
    if (!(await store.isRegistered(from.id))) {
      return tg.sendMessage(chatId, '請先輸入 /start 啟用。');
    }
    if (!match) {
      return extractUrls(text).length > 0 ? add(chatId, text) : tg.sendMessage(chatId, HELP);
    }
    const [, command, args] = match;
    switch (command) {
      case 'add':
        return add(chatId, args);
      case 'list':
        return list(chatId);
      case 'remove':
        return remove(chatId, args);
      case 'pause':
        return setPaused(chatId, args, true);
      case 'resume':
        return setPaused(chatId, args, false);
      case 'rename':
        return rename(chatId, args);
      case 'check':
        return check(chatId);
      case 'reset':
        // 不等待：排隊可能要一陣子，不能卡住其他人的指令
        reset(chatId).catch((e) => console.error('reset:', e.message));
        return;
      default:
        return tg.sendMessage(chatId, HELP);
    }
  };

  const onCallback = async ({ id, from, message, data }) => {
    const answer = (text) =>
      tg.call('answerCallbackQuery', { callback_query_id: id, text });
    if (!message || !isAllowed(from.id) || !(await store.isRegistered(from.id))) {
      return answer();
    }
    const chatId = String(message.chat.id);

    const vote = data.match(/^(no|yes):(.+)$/);
    if (vote) {
      const [, action, houseId] = vote;
      const disliked = action === 'no';
      await store[disliked ? 'dislike' : 'undislike'](chatId, houseId);
      await answer(disliked ? '之後不再推播這間' : '已取消');
      return tg.call('editMessageReplyMarkup', {
        chat_id: chatId,
        message_id: message.message_id,
        reply_markup: dislikeButton(houseId, disliked),
      });
    }
    await answer();
    const edit = (text, extra = {}) =>
      tg.call('editMessageText', {
        chat_id: chatId,
        message_id: message.message_id,
        text,
        ...extra,
      });

    const selected = selections.get(chatId);
    if (!selected) return edit('這個選單已失效，請重新輸入 /remove');

    if (data === 'rm:cancel') {
      selections.delete(chatId);
      return edit('已取消。');
    }
    if (data === 'rm:ok') {
      if (selected.size === 0) return;
      const n = await store.removeSubs(chatId, [...selected]);
      selections.delete(chatId);
      return edit(`已刪除 ${n} 組訂閱。`);
    }
    const subId = Number(data.split(':')[2]);
    if (!selected.delete(subId)) selected.add(subId);
    return tg.call('editMessageReplyMarkup', {
      chat_id: chatId,
      message_id: message.message_id,
      reply_markup: keyboard(await store.listSubs(chatId), selected),
    });
  };

  const handleUpdate = async (update) => {
    if (update.message) await onMessage(update.message);
    else if (update.callback_query) await onCallback(update.callback_query);
  };

  // long polling：不需要公開網址或 webhook
  const start = async (signal) => {
    let offset = 0;
    let menuRegistered = false;
    while (!signal.aborted) {
      try {
        // 放在迴圈內：開機時網路還沒好也只是稍後重試，不會讓程式結束
        if (!menuRegistered) {
          await tg.call('setMyCommands', { commands: COMMANDS });
          menuRegistered = true;
        }
        const updates = await tg.call(
          'getUpdates',
          { offset, timeout: 30, allowed_updates: ['message', 'callback_query'] },
          { signal: AbortSignal.any([signal, AbortSignal.timeout(40000)]) }
        );
        for (const update of updates) {
          offset = update.update_id + 1;
          await handleUpdate(update).catch((e) => console.error('update:', e.message));
        }
      } catch (error) {
        if (signal.aborted) break;
        console.error('polling:', error.message);
        await new Promise((r) => setTimeout(r, 5000));
      }
    }
  };

  return { handleUpdate, start };
};

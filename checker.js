import {
  dislikeButton,
  fingerprint,
  formatHouse,
  subLabel,
  updateMinutes,
} from './format.js';

const FAILURE_ALERT = 3;
const PREVIEW_SIZE = 5;

export const createChecker = ({
  store,
  tg,
  fetchHouses,
  isAllowed = () => true,
  sendGapMs = 1100, // Telegram 同一聊天室約每秒一則
}) => {
  // 有圖就送圖片訊息；Telegram 抓不到圖時退回純文字，不能因此漏通知
  const sendHouse = async (chatId, house, title) => {
    const caption = formatHouse(house, title);
    const reply_markup = dislikeButton(house.id);
    await store.saveFingerprint(chatId, house.id, fingerprint(house));
    if (house.image) {
      try {
        await tg.sendPhoto(chatId, house.image, caption, { reply_markup });
        return;
      } catch (error) {
        if (error.code !== 400) throw error;
        console.error(`圖片傳送失敗 house=${house.id}:`, error.message);
      }
    }
    await tg.sendMessage(chatId, caption, { reply_markup });
  };

  // 每送成功一間就記錄，失敗的下一輪重送
  const sendHouses = async (chatId, houses, title) => {
    for (const house of houses) {
      await sendHouse(chatId, house, title);
      await store.addSeen(chatId, [house.id]);
      await new Promise((r) => setTimeout(r, sendGapMs));
    }
  };

  // 所有爬取工作排成一條隊伍，同一時間只開一個瀏覽器，也避免重複通知
  let tail = Promise.resolve();
  const enqueue = (job) => {
    const result = tail.then(job);
    tail = result.catch(() => {});
    return result;
  };

  // 回傳 { status: 'ok' | 'failed' | 'skipped', count }
  const checkSub = async (chatId, subId) => {
    let sub = await store.getSub(chatId, subId);
    if (!sub || sub.paused) return { status: 'skipped', count: 0 };

    let houses;
    try {
      houses = await fetchHouses(sub.url);
      if (houses.length === 0) throw new Error('解析到 0 筆');
    } catch (error) {
      console.error(`抓取失敗 chat=${chatId} sub=${subId}:`, error.message);
      const failures = sub.failures + 1;
      if (failures === FAILURE_ALERT) {
        await tg.sendMessage(
          chatId,
          `⚠️ 訂閱 ${subLabel(sub)} 已連續 ${failures} 次抓不到物件。\n可能是條件沒有任何結果、591 改版或暫時擋下請求。`
        );
      }
      if (failures === 1 && !sub.initialized) {
        await tg.sendMessage(
          chatId,
          `⏳ 訂閱 ${subLabel(sub)} 第一次抓取沒有拿到資料，下一輪排程會再試。`
        );
      }
      await store.updateSub(chatId, subId, { failures });
      return { status: 'failed', count: 0 };
    }
    if (sub.failures > 0) await store.updateSub(chatId, subId, { failures: 0 });

    // 抓取期間使用者可能已刪除或暫停
    sub = await store.getSub(chatId, subId);
    if (!sub || sub.paused) return { status: 'skipped', count: 0 };

    houses.sort((a, b) => updateMinutes(a.updateTime) - updateMinutes(b.updateTime));
    const unseen = await store.filterLiked(
      chatId,
      (await store.filterUnseen(chatId, houses)).map((h) => ({
        ...h,
        fingerprint: fingerprint(h),
      }))
    );

    if (!sub.initialized) {
      // 第一次只預覽最新幾筆，其餘當作已看過，避免洗版
      const preview = unseen.slice(0, PREVIEW_SIZE);
      await tg.sendMessage(
        chatId,
        `✅ 訂閱 ${subLabel(sub)} 已啟用，目前有 ${houses.length} 筆。先列出最新 ${preview.length} 筆，之後只通知新物件。`
      );
      await sendHouses(chatId, preview, `訂閱 ${subLabel(sub)}`);
      await store.addSeen(chatId, unseen.map((h) => h.id));
      await store.updateSub(chatId, subId, { initialized: true });
      return { status: 'ok', count: preview.length };
    }

    await sendHouses(chatId, unseen, `新物件 ${subLabel(sub)}`);
    return { status: 'ok', count: unseen.length };
  };

  const safeCheck = (chatId, subId) =>
    enqueue(() => checkSub(chatId, subId)).catch(async (error) => {
      console.error(`檢查失敗 chat=${chatId} sub=${subId}:`, error.message);
      // 使用者封鎖了機器人：暫停訂閱，不再白抓
      if (error.code === 403) await store.updateSub(chatId, subId, { paused: true });
      return { status: 'failed', count: 0 };
    });

  let roundRunning = false;
  const runAll = async () => {
    if (roundRunning) return;
    roundRunning = true;
    try {
      for (const chatId of await store.listUsers()) {
        // 事後加上白名單時，名單外帳號的訂閱也要停止抓取
        if (!isAllowed(chatId)) continue;
        for (const sub of await store.listSubs(chatId)) {
          if (!sub.paused) await safeCheck(chatId, sub.id);
        }
      }
    } finally {
      roundRunning = false;
    }
  };

  // 排進同一條隊伍，避免進行中的檢查在清除後又把紀錄寫回去
  const resetSeen = (chatId) => enqueue(() => store.resetSeen(chatId));

  return { checkSub: safeCheck, runAll, resetSeen };
};

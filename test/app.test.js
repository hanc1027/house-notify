import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import Redis from 'ioredis';
import { createStore } from '../store.js';
import { createChecker } from '../checker.js';
import { createBot, parseAllowed } from '../bot.js';
import { createCrawler } from '../crawler.js';
import { createTelegram, TelegramError } from '../telegram.js';
import { normalizeListUrl } from '../url.js';


const PORT = 6399;
const URL_A = 'https://rent.591.com.tw/list?region=1&price=16000$_20000$';
const URL_B = 'https://rent.591.com.tw/list?region=3';
const house = (id, title = `房 ${id}`) => ({
  id: String(id), title, tags: [], link: `https://rent.591.com.tw/${id}`, updateTime: '1分鐘內更新',
});

let server, redis, store;
before(async () => {
  server = spawn('redis-server', ['--port', PORT, '--save', '', '--bind', '127.0.0.1']);
  redis = new Redis({ port: PORT });
  redis.on('error', () => {});
  await redis.ping();
  store = createStore(redis);
});
after(async () => {
  await redis.quit();
  server.kill();
});
beforeEach(() => redis.flushall());

const setup = async ({ houses = [], allowed = '' } = {}) => {
  await store.register(1);
  await store.register(2);
  const world = { houses, sent: [], calls: [], failSend: null };
  const tg = {
    async sendPhoto(chatId, photo, text, extra) {
      if (world.failPhoto) throw new TelegramError('sendPhoto', 400, 'bad image');
      world.sent.push({ chatId, photo, text, extra });
    },
    async sendMessage(chatId, text, extra) {
      if (world.failSend?.(text)) throw new TelegramError('sendMessage', 400, 'bad');
      world.sent.push({ chatId, text, extra });
    },
    async call(method, body) {
      world.calls.push({ method, body });
    },
  };
  const checker = createChecker({ store, tg, fetchHouses: async () => [...world.houses], sendGapMs: 0 });
  const bot = createBot({ store, tg, checker, allowed: parseAllowed(allowed) });
  const say = (id, text) =>
    bot.handleUpdate({ message: { chat: { id, type: 'private' }, from: { id }, text } });
  const press = (id, data) =>
    bot.handleUpdate({
      callback_query: { id: 'q', from: { id }, data, message: { chat: { id }, message_id: 9 } },
    });
  const idle = () => checker.checkSub('0', 0); // 等佇列排空
  return { world, checker, say, press, idle };
};

test('只接受 591 列表頁，並改為最新發布排序', () => {
  assert.match(normalizeListUrl(URL_A + '&sort=money_asc&page=3'), /sort=posttime_desc$/);
  for (const bad of [
    'https://evil.com/list?a=1',
    'https://rent.591.com.tw.evil.com/list?a=1',
    'https://rent.591.com.tw@evil.com/list?a=1',
    'http://127.0.0.1/list?a=1',
    'https://rent.591.com.tw/12345',
  ]) assert.equal(normalizeListUrl(bad), null, bad);
});

test('新增、多組、列表，帳號之間隔離', async () => {
  const { world, say, idle } = await setup({ houses: [house(1)] });
  await say(1, `${URL_A} 台北套房`);
  await say(1, `/add ${URL_B}`);
  await say(2, URL_A);
  await idle();
  assert.deepEqual((await store.listSubs('1')).map((s) => s.name), ['台北套房', '']);
  assert.equal((await store.listSubs('2')).length, 1);
  world.sent.length = 0;
  await say(1, '/list');
  assert.match(world.sent[0].text, /台北套房/);
});

test('首次只預覽 5 筆；之後只通知新物件，重疊訂閱不重複', async () => {
  const houses = Array.from({ length: 8 }, (_, i) => house(i + 1));
  const { world, checker, say, idle } = await setup({ houses });
  await say(1, URL_A);
  await idle();
  assert.equal(world.sent.filter((m) => m.text.startsWith('🏠')).length, 5);

  await say(1, URL_B);
  world.houses.push(house(99));
  world.sent.length = 0;
  await checker.runAll();
  assert.equal(world.sent.filter((m) => m.text.includes('/99')).length, 1);
});

test('發送失敗不記錄，下一輪重送；HTML 有 escape', async () => {
  const { world, checker, say, idle } = await setup({ houses: [house(1)] });
  await say(1, URL_A);
  await idle();
  world.houses.push(house(2, '<限女> A&B'));
  world.failSend = () => true;
  await checker.runAll();
  assert.equal((await store.filterUnseen('1', world.houses)).length, 1);
  world.failSend = null;
  await checker.runAll();
  assert.match(world.sent.at(-1).text, /&lt;限女&gt; A&amp;B/);
  assert.equal((await store.filterUnseen('1', world.houses)).length, 0);
});

test('連續 3 次抓不到只警告一次', async () => {
  const { world, checker, say, idle } = await setup();
  await say(1, URL_A);
  await idle();
  for (let i = 0; i < 4; i++) await checker.runAll();
  assert.equal(world.sent.filter((m) => m.text.startsWith('⚠️')).length, 1);
});

test('多選刪除、指定編號刪除、暫停、改名', async () => {
  const { world, say, press, idle } = await setup({ houses: [house(1)] });
  for (const r of [1, 2, 3, 4]) await say(1, `https://rent.591.com.tw/list?region=${r}`);
  await idle();
  await say(1, '/remove');
  assert.equal(world.sent.at(-1).extra.reply_markup.inline_keyboard.length, 5);
  await press(1, 'rm:t:1');
  await press(1, 'rm:t:3');
  await press(1, 'rm:ok');
  assert.deepEqual((await store.listSubs('1')).map((s) => s.id), [2, 4]);
  await say(1, '/pause 2');
  await say(1, '/rename 4 新名字');
  const [a, b] = await store.listSubs('1');
  assert.equal(a.paused, true);
  assert.equal(b.name, '新名字');
  await say(1, '/remove 2,4');
  assert.equal((await store.listSubs('1')).length, 0);
});

test('不在名單的人不能使用', async () => {
  const { world, say } = await setup({ allowed: '1' });
  await say(7, URL_A);
  assert.match(world.sent[0].text, /尚未開放/);
  assert.equal((await store.listSubs('7')).length, 0);
});

test('要先 /start 註冊才能使用；白名單外的人不能註冊', async () => {
  const open = await setup();
  await open.say(7, URL_A);
  assert.match(open.world.sent.at(-1).text, /\/start/);
  assert.equal((await store.listSubs('7')).length, 0);
  await open.say(7, '/start');
  assert.equal(await store.isRegistered(7), true);
  await open.say(7, URL_A);
  await open.idle();
  assert.equal((await store.listSubs('7')).length, 1);

  const closed = await setup({ allowed: '1' });
  await closed.say(8, '/start');
  assert.equal(await store.isRegistered(8), false);
});

test('有圖送圖片；圖片失敗退回純文字', async () => {
  const { world, checker, say, idle } = await setup({ houses: [house(1)] });
  await say(1, URL_A);
  await idle();
  world.houses.push({ ...house(2), image: 'https://img.example/2.jpg' });
  await checker.runAll();
  assert.equal(world.sent.at(-1).photo, 'https://img.example/2.jpg');

  world.failPhoto = true;
  world.houses.push({ ...house(3), image: 'https://img.example/3.jpg' });
  await checker.runAll();
  assert.equal(world.sent.at(-1).photo, undefined);
  assert.match(world.sent.at(-1).text, /\/3/);
});

test('不喜歡的房子換了 ID 也不再推播，可取消', async () => {
  const same = { location: '板橋區', area: '8坪', floor: '3F/5F', contact: '王' };
  const { world, checker, say, press, idle } = await setup({
    houses: [{ ...house(1), ...same }],
  });
  await say(1, URL_A);
  await idle();
  await press(1, 'no:1');
  assert.equal(world.calls.at(-1).body.reply_markup.inline_keyboard[0][0].callback_data, 'yes:1');

  world.sent.length = 0;
  world.houses = [{ ...house(2), ...same }, { ...house(3), ...same, floor: '4F/5F' }];
  await checker.runAll();
  assert.deepEqual(world.sent.map((m) => m.extra.reply_markup.inline_keyboard[0][0].callback_data), ['no:3']);

  await press(1, 'yes:1');
  await checker.runAll();
  assert.equal(world.sent.length, 2);
});

test('/reset 只清自己的紀錄，重新推播但略過不喜歡的', async () => {
  const { world, say, press, idle } = await setup({ houses: [house(1), house(2)] });
  await say(1, URL_A);
  await say(2, URL_A);
  await idle();
  await press(1, 'no:2');
  world.sent.length = 0;
  await say(1, '/reset');
  // 等背景的清除與檢查跑完
  for (let i = 0; i < 100 && !world.sent.some((m) => m.text.startsWith('檢查完成')); i++) {
    await new Promise((r) => setTimeout(r, 10));
  }
  const pushed = world.sent.filter((m) => m.text.startsWith('🏠'));
  assert.deepEqual(pushed.map((m) => [m.chatId, m.extra.reply_markup.inline_keyboard[0][0].callback_data]), [['1', 'no:1']]);
  assert.equal((await store.filterUnseen('2', world.houses)).length, 0);
});

test('crawler 能在真的瀏覽器裡解析（使用仿造頁面）', async () => {
  const page = http.createServer((_, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end('<div class="item" data-id="5"><div class="image-list"><img data-src="https://img.example/a.jpg"><img data-src="https://img.example/b.jpg"></div><div class="item-info-title"><a class="link" title="測試" href="/5">測試</a></div></div>');
  });
  await new Promise((r) => page.listen(0, '127.0.0.1', r));
  try {
    const houses = await createCrawler({ executablePath: process.env.CHROMIUM_PATH || undefined })(`http://127.0.0.1:${page.address().port}/`);
    assert.equal(houses[0].title, '測試');
    assert.equal(houses[0].image, 'https://img.example/a.jpg');
  } finally {
    page.close();
  }
});

test('long polling 端到端（假的 Telegram API）', async () => {
  await store.register(1);
  const sent = [];
  const controller = new AbortController();
  let served = false;
  const api = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const method = req.url.split('/').pop();
      let result = true;
      if (method === 'getUpdates') {
        if (served) return; // 模擬 long polling 掛著
        served = true;
        result = [{ update_id: 1, message: { chat: { id: 1, type: 'private' }, from: { id: 1 }, text: '/help' } }];
      }
      if (method === 'sendMessage') {
        sent.push(JSON.parse(raw).text);
        setImmediate(() => controller.abort());
      }
      res.end(JSON.stringify({ ok: true, result }));
    });
  });
  await new Promise((r) => api.listen(0, '127.0.0.1', r));
  try {
    const tg = createTelegram('T', `http://127.0.0.1:${api.address().port}`);
    const bot = createBot({ store, tg, checker: {}, allowed: parseAllowed('1') });
    await bot.start(controller.signal);
    assert.match(sent[0], /租屋訂閱/);
  } finally {
    api.closeAllConnections();
    api.close();
  }
});

import 'dotenv/config';
import cron from 'node-cron';
import Redis from 'ioredis';
import { createStore } from './store.js';
import { createTelegram } from './telegram.js';
import { createCrawler } from './crawler.js';
import { createChecker } from './checker.js';
import { createBot, parseAllowed } from './bot.js';

const {
  TELEGRAM_BOT_TOKEN,
  ALLOWED_USER_IDS,
  CRON_SCHEDULE = '*/5 * * * *',
} = process.env;

if (!TELEGRAM_BOT_TOKEN) {
  console.error('缺少 TELEGRAM_BOT_TOKEN');
  process.exit(1);
}

const redis = new Redis({
  host: process.env.REDIS_HOST || 'localhost',
  port: process.env.REDIS_PORT || 6379,
});
const store = createStore(redis);
const tg = createTelegram(TELEGRAM_BOT_TOKEN);
const fetchHouses = createCrawler({
  userAgent: process.env.USER_AGENT || undefined,
  executablePath: process.env.CHROMIUM_PATH || undefined,
  itemSelector: process.env.TARGET_ITEM_ELEMENT || undefined,
  infoSelector: process.env.TARGET_ITEM_INFO_ELEMENT || undefined,
});
const allowed = parseAllowed(ALLOWED_USER_IDS);
const isAllowed = (userId) => allowed.size === 0 || allowed.has(String(userId));
const checker = createChecker({ store, tg, fetchHouses, isAllowed });
const bot = createBot({ store, tg, checker, allowed });

const controller = new AbortController();
const shutdown = async () => {
  console.log('Closing service');
  controller.abort();
  await redis.quit();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

const runAll = () => checker.runAll().catch((e) => console.error('round:', e.message));

console.log(`cron schedule: ${CRON_SCHEDULE}`);
cron.schedule(CRON_SCHEDULE, runAll);
runAll();
await bot.start(controller.signal);

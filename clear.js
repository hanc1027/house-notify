import 'dotenv/config';
import Redis from 'ioredis';
import { createStore } from './store.js';

// 只清除「已通知」紀錄，保留訂閱
const redis = new Redis({
  host: process.env.REDIS_HOST || 'localhost',
  port: process.env.REDIS_PORT || 6379,
});
try {
  const users = await createStore(redis).clearSeen();
  console.log(`已清除 ${users} 個帳號的通知紀錄`);
} catch (error) {
  console.error('Error: ', error.message);
} finally {
  await redis.quit();
}

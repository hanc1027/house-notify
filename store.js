// 所有 Redis 存取。資料以 Telegram chat id 區分，每個帳號各自獨立。
const USERS = 'users';
const REGISTERED = 'registered';
const subsKey = (chatId) => `user:${chatId}:subs`;
const seqKey = (chatId) => `user:${chatId}:subseq`;
const seenKey = (chatId) => `user:${chatId}:seen`;
const printsKey = (chatId) => `user:${chatId}:prints`;
const dislikedKey = (chatId) => `user:${chatId}:disliked`;

// 原子地合併欄位；訂閱已被刪除時不會把它寫回來
const PATCH_SUB = `
local v = redis.call('hget', KEYS[1], ARGV[1])
if not v then return 0 end
local o = cjson.decode(v)
for k, val in pairs(cjson.decode(ARGV[2])) do o[k] = val end
redis.call('hset', KEYS[1], ARGV[1], cjson.encode(o))
return 1
`;

export const createStore = (redis) => ({
  // 第一次 /start 時登記；重複呼叫不會覆蓋原本的時間
  async register(userId) {
    await redis.hsetnx(REGISTERED, String(userId), new Date().toISOString());
  },

  async isRegistered(userId) {
    return (await redis.hexists(REGISTERED, String(userId))) === 1;
  },

  async addSub(chatId, { url, name = '' }) {
    const id = await redis.incr(seqKey(chatId));
    const sub = { id, url, name, paused: false, initialized: false, failures: 0 };
    await redis.hset(subsKey(chatId), id, JSON.stringify(sub));
    await redis.sadd(USERS, String(chatId));
    return sub;
  },

  async listSubs(chatId) {
    const all = await redis.hvals(subsKey(chatId));
    return all.map((v) => JSON.parse(v)).sort((a, b) => a.id - b.id);
  },

  async getSub(chatId, id) {
    const v = await redis.hget(subsKey(chatId), id);
    return v ? JSON.parse(v) : null;
  },

  async updateSub(chatId, id, patch) {
    return (
      (await redis.eval(PATCH_SUB, 1, subsKey(chatId), id, JSON.stringify(patch))) === 1
    );
  },

  async removeSubs(chatId, ids) {
    if (ids.length === 0) return 0;
    return redis.hdel(subsKey(chatId), ...ids);
  },

  listUsers: () => redis.smembers(USERS),

  async filterUnseen(chatId, houses) {
    if (houses.length === 0) return [];
    const flags = await redis.smismember(seenKey(chatId), ...houses.map((h) => h.id));
    return houses.filter((_, i) => !flags[i]);
  },

  async addSeen(chatId, ids) {
    if (ids.length > 0) await redis.sadd(seenKey(chatId), ...ids);
  },

  // 送出前記下特徵，之後按「不喜歡」時才查得到
  async saveFingerprint(chatId, houseId, value) {
    if (value) await redis.hset(printsKey(chatId), houseId, value);
  },

  async dislike(chatId, houseId) {
    const value = await redis.hget(printsKey(chatId), houseId);
    await redis.hset(dislikedKey(chatId), houseId, value ?? '');
  },

  async undislike(chatId, houseId) {
    await redis.hdel(dislikedKey(chatId), houseId);
  },

  // houses: [{ id, fingerprint }]
  async filterLiked(chatId, houses) {
    const all = await redis.hgetall(dislikedKey(chatId));
    const prints = new Set(Object.values(all).filter(Boolean));
    return houses.filter(
      (h) => !Object.hasOwn(all, h.id) && !prints.has(h.fingerprint)
    );
  },

  // 只清除這個帳號的已通知紀錄
  async resetSeen(chatId) {
    await redis.del(seenKey(chatId));
  },

  async clearSeen() {
    const users = await redis.smembers(USERS);
    if (users.length > 0) await redis.del(...users.map(seenKey));
    return users.length;
  },
});

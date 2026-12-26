
# 新房源推播通知

> 本專案僅供**學術研究**與**個人學習**用途，不得用於任何商業目的。

## Preview
![demo image1](https://meee.com.tw/7CHSu3A.png)

## Start

```bash
npm install
npx playwright install chromium
cp .env.example .env   # 填入 TELEGRAM_BOT_TOKEN
docker compose up -d redis
npm start
```

## 在 Mac server 上執行（Docker）

需要 Docker Desktop 或 OrbStack，並設為登入時自動啟動。

```bash
git clone https://github.com/hanc1027/house-notify
cd house-notify
cp .env.example .env        # 填入 TELEGRAM_BOT_TOKEN
docker compose up -d --build
docker compose logs -f app  # 看 log
```

- 更新：`git pull && docker compose up -d --build`
- 停止：`docker compose down`（加 `-v` 會刪掉所有訂閱）
- 讓 Mac 不睡眠：`sudo pmset -a sleep 0`
- 重開機後要能自動恢復，需開啟 Mac 的自動登入（Docker 在登入後才啟動）
- 同一個 bot token 同時只能有一個程式在執行

## 訂閱資料

存在 Redis（Docker volume `redis-data`，已開啟 AOF）。

```bash
docker compose exec redis redis-cli smembers users
docker compose exec redis redis-cli hgetall user:<chatId>:subs
```

## Telegram 指令

第一次使用先輸入 `/start` 註冊（user ID 存進 Redis）。任何人都能註冊，要限制的話在 `.env` 設 `ALLOWED_USER_IDS`。

在 591 勾好條件後，把網址直接貼給機器人即可訂閱。每個 Telegram 帳號的訂閱彼此獨立。

| 指令 | 說明 |
|---|---|
| `/start` | 註冊並顯示說明 |
| `/add 網址 [名稱]` | 新增訂閱（直接貼網址也可以） |
| `/list` | 列出訂閱 |
| `/remove` | 勾選多組刪除；或 `/remove 1 3` |
| `/pause 1 2` | 暫停通知 |
| `/resume 1 2` | 恢復通知 |
| `/rename 1 名稱` | 改名稱 |
| `/check` | 立刻檢查 |
| `/reset` | 清除自己的通知紀錄並重新推播（保留訂閱與不喜歡標記，不影響他人） |
| `/help` | 使用說明 |

每間房一則訊息，附第一張照片與「👎 不喜歡」按鈕。按下後同一間房不再推播，即使下架重貼換了 ID（依地點、坪數、樓層、房型、聯絡人比對）；可再按一次取消。

每組訂閱只讀第一頁，並一律改為依最新發布排序。每個帳號最多 10 組。

管理者清除**所有帳號**的「已通知」紀錄（只清自己請用 `/reset`）：

```bash
npm run clear
```

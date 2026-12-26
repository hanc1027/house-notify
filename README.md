
# 新房源推播通知

> 本專案僅供**學術研究**與**個人學習**用途，不得用於任何商業目的。

## Preview
![demo image1](https://meee.com.tw/7CHSu3A.png)

## Start

```bash
npm install
npx playwright install chromium
cp .env.example .env   # 填入 TELEGRAM_BOT_TOKEN 與 TELEGRAM_CHAT_ID
docker-compose up -d   # redis
npm start
```

## Telegram 指令

在 591 勾好條件後，把網址直接貼給機器人即可訂閱。每個 Telegram 帳號的訂閱彼此獨立。

| 指令 | 說明 |
|---|---|
| `/add 網址 [名稱]` | 新增訂閱（直接貼網址也可以） |
| `/list` | 列出訂閱 |
| `/remove` | 勾選多組刪除；或 `/remove 1 3` |
| `/pause 1 2` | 暫停通知 |
| `/resume 1 2` | 恢復通知 |
| `/rename 1 名稱` | 改名稱 |
| `/check` | 立刻檢查 |
| `/help` | 使用說明 |

每組訂閱只讀第一頁，並一律改為依最新發布排序。每個帳號最多 10 組。

清除「已通知」紀錄（保留訂閱）：

```bash
npm run clear
```

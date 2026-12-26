export const escapeHtml = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

export const subLabel = (sub) => `#${sub.id}${sub.name ? ` ${escapeHtml(sub.name)}` : ''}`;

export const updateMinutes = (timeStr) => {
  if (!timeStr) return Infinity;
  if (timeStr.includes('剛剛')) return 0;
  if (timeStr.includes('今日')) return 60 * 12;
  if (timeStr.includes('昨日')) return 60 * 24;
  const match = timeStr.match(/(\d+)(分鐘|小時|天)/);
  if (!match) return Infinity;
  const unit = { 分鐘: 1, 小時: 60, 天: 60 * 24 }[match[2]];
  return Number(match[1]) * unit;
};

const formatHouse = (item, n) => {
  const e = escapeHtml;
  const topMark = item.isTop ? '【置頂】' : '';
  return [
    `${n}. 【${e(item.updateTime || '無時間')}】${topMark}\n${e(item.title)}`,
    `價格：${e(item.price)} 元/月`,
    `房型：${e(item.roomType)} | 坪數：${e(item.area)} | 樓層：${e(item.floor)}`,
    `地點：${e(item.location)}`,
    `捷運：${e(item.metroStation)} ${e(item.metroDistance)}`,
    `標籤：${item.tags.map(e).join(' | ')}`,
    `聯絡：${e(item.contact)} | ${e(item.viewCount)}`,
    `網址：<a href="${e(item.link)}">${e(item.link)}</a>`,
  ].join('\n');
};

const SEPARATOR = '\n\n━━━━━━━━━━━━━━━━\n\n';

// 依筆數與字數分批（Telegram 單則上限 4096 字元）
export const buildBatches = (houses, title, maxItems = 10, maxChars = 3500) => {
  const batches = [];
  let current = null;
  houses.forEach((house, i) => {
    const text = formatHouse(house, i + 1);
    if (
      !current ||
      current.ids.length >= maxItems ||
      current.text.length + SEPARATOR.length + text.length > maxChars
    ) {
      current = { ids: [house.id], text: `🏠 ${title}\n\n${text}` };
      batches.push(current);
    } else {
      current.ids.push(house.id);
      current.text += SEPARATOR + text;
    }
  });
  return batches;
};

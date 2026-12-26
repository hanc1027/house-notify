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

export const formatHouse = (item, title) => {
  const e = escapeHtml;
  const topMark = item.isTop ? '【置頂】' : '';
  return [
    `🏠 ${title}`,
    `【${e(item.updateTime || '無時間')}】${topMark}\n${e(item.title)}`,
    `價格：${e(item.price)} 元/月`,
    `房型：${e(item.roomType)} | 坪數：${e(item.area)} | 樓層：${e(item.floor)}`,
    `地點：${e(item.location)}`,
    `捷運：${e(item.metroStation)} ${e(item.metroDistance)}`,
    `標籤：${item.tags.map(e).join(' | ')}`,
    `聯絡：${e(item.contact)} | ${e(item.viewCount)}`,
    `網址：<a href="${e(item.link)}">${e(item.link)}</a>`,
  ].join('\n');
};

// 用來認出「下架重貼、換了 ID」的同一間房。刻意不含價格。
// 資料不齊時回傳空字串，寧可不比對也不要誤擋。
export const fingerprint = (item) => {
  const required = [item.location, item.area, item.floor];
  if (required.some((v) => !v)) return '';
  return [...required, item.roomType, item.contact].join('|');
};

export const dislikeButton = (houseId, disliked = false) => ({
  inline_keyboard: [
    [
      disliked
        ? { text: '↩️ 取消不喜歡', callback_data: `yes:${houseId}` }
        : { text: '👎 不喜歡', callback_data: `no:${houseId}` },
    ],
  ],
});

const HOST = 'rent.591.com.tw';

export const extractUrls = (text) => text.match(/https?:\/\/\S+/g) ?? [];

// 只接受 591 租屋的列表頁，避免機器人被拿來讀取任意網址（SSRF）。
// 一律改為依最新發布排序，因為程式只讀第一頁。
export const normalizeListUrl = (raw) => {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const isList = url.pathname === '/' || url.pathname === '/list';
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.hostname !== HOST ||
    url.port ||
    url.username ||
    url.password ||
    !isList ||
    !url.search
  ) {
    return null;
  }
  url.protocol = 'https:';
  url.hash = '';
  url.searchParams.delete('page');
  url.searchParams.delete('firstRow');
  url.searchParams.set('sort', 'posttime_desc');
  return url.toString();
};

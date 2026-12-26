const LINK = /https?:\/\/[^\s<>"'，。！？、；：（）【】“”‘’《》\u4e00-\u9fff,;()[\]{}]+/gi;
const DOUYIN_HOST = /(^|\.)(?:douyin|iesdouyin)\.com$/;
const XHS_HOST = /(^|\.)(?:xiaohongshu|xhslink)\.com$/;

function shareLink(raw) {
  let url;
  try {
    url = new URL(raw.replace(/[.!?]+$/, ''));
  } catch {
    return null;
  }
  const douyin = DOUYIN_HOST.test(url.hostname);
  if ((!douyin && !XHS_HOST.test(url.hostname)) || url.username || url.password || url.port) return null;
  if (douyin) {
    const id = url.searchParams.get('modal_id') || url.searchParams.get('aweme_id');
    if (id && /^\d+$/.test(id)) {
      return { url: 'https://www.douyin.com/video/' + id, title: '抖音分享' };
    }
  }
  // Keep short links intact. Never retain the sender's tracking query or fragment.
  if (url.pathname === '/') return null;
  return { url: url.origin + url.pathname, title: douyin ? '抖音分享' : '小红书分享' };
}

function withoutSender(line) {
  return line
    .replace(/^\S{1,32}\s+(?:\d{4}[-/.]\d\d?[-/.]\d\d?\s+)?\d\d?:\d\d(?::\d\d)?\s*$/, '')
    .replace(/^[\[【]?(?:\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?\s*)?(?:上午|下午)?\d{1,2}:\d{2}(?::\d{2})?[\]】]?\s*/, '')
    .replace(/^(?!标题[：:])[^：:\n]{1,32}[：:]\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function shareTitle(prefix) {
  // Ordinary chat text surrounding a link may be private. Only take an explicit title.
  const bracket = prefix.match(/【([^【】]{1,160})】\s*([^【】]*)$/);
  if (bracket) {
    if (!/的作品$/.test(bracket[1])) return bracket[1].trim();
    return bracket[2].replace(/\s*#.*$/, '').trim().slice(0, 120);
  }
  const title = prefix.match(/(?:标题[：:]\s*|\[)([^\[\]]{1,120})(?:\]\s*\()?\s*$/);
  return title?.[1]?.trim() || '';
}

/** Extract only user-supplied shares in paste order. Plain-text notes require opt-in. */
export function parseChat(text, { includeText = false } = {}) {
  const items = [];
  let pendingTitle = '';
  const lines = String(text ?? '').split(/\r\n?|\n/);
  for (const [index, raw] of lines.entries()) {
    const line = raw.replace(/[\u200b\ufeff]/g, '').trim();
    if (!line) {
      pendingTitle = '';
      continue;
    }
    let offset = 0;
    for (const match of line.matchAll(LINK)) {
      const share = shareLink(match[0]);
      const prefix = withoutSender(line.slice(offset, match.index));
      if (share) items.push({ title: shareTitle(prefix) || pendingTitle || share.title, url: share.url });
      pendingTitle = '';
      offset = match.index + match[0].length;
    }
    if (offset) continue;
    const note = withoutSender(line);
    pendingTitle = /^\s*https?:\/\//i.test(lines[index + 1] || '') ? shareTitle(note) : '';
    if (!includeText || !note || pendingTitle || /:\/\//.test(line)) continue;
    if (/^(?:点击链接|复制打开抖音|复制此条|打开小红书)/.test(note)) continue;
    items.push({ title: note.slice(0, 500), url: '' });
  }
  return items;
}

/** Count unique returned works, including works that already exist in the library. */
export async function collectFavorites({ limit, fetchPage, onProgress, isCancelled }) {
  if (limit !== null && (!Number.isSafeInteger(limit) || limit < 1)) {
    throw new RangeError('收藏数量请填写正整数，或选择全部。');
  }
  function checkCancelled() {
    if (isCancelled?.()) {
      const error = new Error('已取消读取收藏。');
      error.name = 'AbortError';
      throw error;
    }
  }

  const target = limit ?? Infinity;
  const items = [];
  const ids = new Set();
  const cursors = new Set();
  let cursor = '';
  let stalled = 0;
  while (items.length < target) {
    checkCancelled();
    const count = Math.min(30, target - items.length);
    const page = await fetchPage({ count, cursor });
    checkCancelled();
    if (!Array.isArray(page?.items)) throw new Error('抖音没有返回有效的收藏列表，请重试。');
    const previous = items.length;
    for (const item of page.items) {
      const id = String(item?.id ?? '').trim();
      if (!id) throw new Error('收藏缺少作品编号，请重试。');
      if (ids.has(id)) continue;
      ids.add(id);
      items.push(item);
      if (items.length === target) break;
    }
    onProgress?.(items.length);
    checkCancelled();
    cursor = String(page.cursor ?? '');
    if (!cursor || cursor === '0') return { items, exhausted: true };
    if (items.length === target) break;
    stalled = items.length === previous ? stalled + 1 : 0;
    if (cursors.has(cursor) || stalled >= 8) {
      throw new Error('收藏翻页未能继续，请稍后重试或减少读取数量。');
    }
    cursors.add(cursor);
  }
  return { items, exhausted: false };
}

/**
 * Records are prepended by the store. Keep duplicates together at their first
 * position in the preview, so a later chat link cannot move a new favorite.
 */
export function importOrder(rows) {
  const groups = new Map();
  for (const row of rows) {
    let key;
    if (row.id) key = 'dy:' + row.id;
    else if (row.url) {
      const url = new URL(row.url);
      const id = DOUYIN_HOST.test(url.hostname) &&
        url.pathname.match(/\/(?:video|note)\/(\d{15,22})(?:\/|$)/)?.[1];
      key = id ? 'dy:' + id : 'url:' + url.hostname + url.pathname.replace(/\/+$/, '');
    } else key = 'text:' + row.title;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return Array.from(groups.values()).reverse().flat();
}

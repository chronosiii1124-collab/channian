const HASHTAG_RE = /#([^\s#@]+)/g;
const MENTION_RE = /@([^\s#@]+)/g;

/**
 * Split raw Douyin/XHS titles into a clean magazine headline and extracted hashtags.
 * Preserves leading topic words if removing them would leave the headline empty.
 */
export function parseTitle(raw = '') {
  const text = String(raw || '').trim();
  if (!text) return { headline: '未命名念想', hashtags: [], mentions: [] };

  const hashtags = [];
  for (const match of text.matchAll(HASHTAG_RE)) {
    const tag = match[1].trim();
    if (tag && !hashtags.includes(tag)) hashtags.push(tag);
  }
  const mentions = [];
  for (const match of text.matchAll(MENTION_RE)) {
    const name = match[1].trim();
    if (name && !mentions.includes(name)) mentions.push(name);
  }

  // Keep a leading #Topic as plain text if followed by body text, strip trailing/inline hashtags and mentions.
  let cleaned = text.replace(/^#([^\s#@]+)\s+/, '$1 · ');
  cleaned = cleaned
    .replace(HASHTAG_RE, ' ')
    .replace(MENTION_RE, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s·\-—，,。.!！]+|[\s·\-—]+$/g, '')
    .trim();

  if (cleaned.length < 4) {
    cleaned = text.replace(/#/g, '').replace(/\s+/g, ' ').trim();
  }

  return {
    headline: cleaned || text,
    hashtags: hashtags.slice(0, 6),
    mentions: mentions.slice(0, 3),
  };
}

/**
 * Extract the first cooking duration mentioned in a recipe step (in seconds).
 * Matches forms like "5分钟", "10-15分钟", "30秒", "1小时", "半小时".
 */
export function parseStepDuration(step = '') {
  const text = String(step || '');
  if (/半\s*(?:个)?\s*小时/.test(text)) {
    return { seconds: 1800, label: '30 分钟' };
  }
  const hourMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:[-~到至]\s*\d+(?:\.\d+)?)?\s*(?:个)?\s*小时/);
  if (hourMatch) {
    const hours = parseFloat(hourMatch[1]);
    if (hours > 0 && hours <= 6) {
      const mins = Math.round(hours * 60);
      return { seconds: mins * 60, label: `${hourMatch[1]} 小时` };
    }
  }
  const minMatch = text.match(/(\d+)\s*(?:[-~到至]\s*\d+)?\s*(?:分钟|分种|min)/i);
  if (minMatch) {
    const mins = parseInt(minMatch[1], 10);
    if (mins > 0 && mins <= 240) {
      return { seconds: mins * 60, label: `${mins} 分钟` };
    }
  }
  const secMatch = text.match(/(\d+)\s*(?:[-~到至]\s*\d+)?\s*(?:秒钟|秒)/);
  if (secMatch) {
    const secs = parseInt(secMatch[1], 10);
    if (secs >= 5 && secs <= 300) {
      return { seconds: secs, label: `${secs} 秒` };
    }
  }
  return null;
}

export function formatClock(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

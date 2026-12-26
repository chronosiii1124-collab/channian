import assert from 'node:assert/strict';
import test from 'node:test';
import { collectFavorites, parseChat, importOrder } from './src/importTools.js';

test('默认提取作品，去掉发送者、私聊上下文和追踪参数', () => {
  const rows = parseChat([
    '小王 2026-01-01 18:15:06',
    '私人消息',
    '小王：4.25 复制打开抖音，看看【某位作者的作品】街边炸串 #美食 https://v.douyin.com/Ab-c/?share_source=msg。',
    '[09:08] 小王：私聊内容 https://www.xiaohongshu.com/explore/abc?ref=msg#fragment 明天见',
    '【番茄鸡蛋】',
    'https://www.iesdouyin.com/share/video/123456789012345/，',
  ].join('\r\n'));
  assert.deepEqual(rows, [
    { title: '街边炸串', url: 'https://v.douyin.com/Ab-c/' },
    { title: '小红书分享', url: 'https://www.xiaohongshu.com/explore/abc' },
    { title: '番茄鸡蛋', url: 'https://www.iesdouyin.com/share/video/123456789012345/' },
  ]);
});

test('同一行多个链接、重复作品和弹窗作品定位按顺序保留', () => {
  const link = 'https://www.douyin.com/video/123';
  const text = '【烧饼】https://www.douyin.com/user/sample?src=1&modal_id=123、' +
    '[拉面](https://xhslink.com/a/test) https://www.douyin.com/?aweme_id=123！';
  assert.deepEqual(parseChat(text), [
    { title: '烧饼', url: link },
    { title: '拉面', url: 'https://xhslink.com/a/test' },
    { title: '抖音分享', url: link },
  ]);
});

test('过滤未知域名、站点首页及含用户信息的 URL，纯文字需要主动勾选', () => {
  const input = [
    'https://v.douyin.com.example.org/video/123',
    'https://www.douyin.com/',
    'https://name@v.douyin.com/id',
    'https://foo.example.com/abc',
    '某用户 12:30:01',
    '[2026-01-01 12:30] 某用户：豆花饭',
    '   ',
    '  苏州    汤包 ',
  ].join('\n');
  assert.deepEqual(parseChat(input), []);
  assert.deepEqual(parseChat(input, { includeText: true }), [
    { title: '豆花饭', url: '' }, { title: '苏州 汤包', url: '' },
  ]);
});

test('收藏按指定条数分页，已入库作品也占用名额', async () => {
  const calls = [];
  const progress = [];
  const rows = Array.from({ length: 30 }, (_, i) => ({ id: String(i), existing: !i }));
  const result = await collectFavorites({
    limit: 32,
    fetchPage: async (req) => {
      calls.push(req);
      return calls.length === 1
        ? { items: rows, cursor: '989' }
        : { items: [{ id: '30' }, { id: '31' }], cursor: '800' };
    },
    onProgress: (n) => progress.push(n),
  });
  assert.deepEqual(calls, [{ count: 30, cursor: '' }, { count: 2, cursor: '989' }]);
  assert.deepEqual(progress, [30, 32]);
  assert.equal(result.items.length, 32);
  assert.equal(result.items[0].existing, true);
  assert.equal(result.exhausted, false);
});

test('跨页重合时仅补足缺额，保留第一次出现的内容', async () => {
  const requests = [];
  const pages = [
    { items: [{ id: '1' }, { id: '2' }], cursor: '11' },
    { items: [{ id: '2', duplicate: true }], cursor: '7' },
    { items: [{ id: '3' }], cursor: '' },
  ];
  const result = await collectFavorites({
    limit: 3, fetchPage: async ({ count }) => { requests.push(count); return pages.shift(); },
  });
  assert.deepEqual(requests, [3, 1, 1]);
  assert.deepEqual(result, { items: [{ id: '1' }, { id: '2' }, { id: '3' }], exhausted: true });
});

test('全部模式跨越空页和短页直到平台结束', async () => {
  const pages = [
    { items: [], cursor: '123' },
    { items: [{ id: '1' }], cursor: '100' },
    { items: [{ id: '2' }], cursor: '' },
  ];
  const result = await collectFavorites({
    limit: null, fetchPage: async ({ count }) => { assert.equal(count, 30); return pages.shift(); },
  });
  assert.deepEqual(result, { items: [{ id: '1' }, { id: '2' }], exhausted: true });
});

test('非法数量不发起请求，循环游标、连续无进展或接口报错时中断', async () => {
  for (const limit of [0, -1, 1.2, undefined, '30', NaN, Infinity]) {
    await assert.rejects(collectFavorites({ limit, fetchPage: assert.fail }), RangeError);
  }
  let n = 0;
  for (const next of [() => '9', () => String(++n)]) {
    await assert.rejects(collectFavorites({
      limit: null, fetchPage: async () => ({ items: [], cursor: next() }),
    }), /翻页/);
  }
  await assert.rejects(collectFavorites({
    limit: 20, fetchPage: async () => { throw new Error('测试读取失败'); },
  }), /测试读取失败/);
});

test('取消后不会继续请求或把未完成的结果当成完成', async () => {
  let stop = false;
  await assert.rejects(collectFavorites({
    limit: null, isCancelled: () => stop, onProgress: assert.fail,
    fetchPage: async () => { stop = true; return { items: [{ id: '1' }], cursor: '8' }; },
  }), { name: 'AbortError' });
  await assert.rejects(collectFavorites({
    limit: 3, isCancelled: () => true, fetchPage: assert.fail,
  }), { name: 'AbortError' });
});

test('同一条分享出现在两个来源时以首次预览位置为准，最新收藏仍排第一', () => {
  const a = { id: '111111111111111111' };
  const b = { id: '222222222222222222' };
  const alsoA = { url: 'https://www.douyin.com/video/' + a.id };
  const xhs = { url: 'https://www.xiaohongshu.com/video/' + a.id };
  const note = { title: '一碗热汤', url: '' };
  const rows = [a, b, alsoA, xhs, note, { ...note }];
  assert.deepEqual(importOrder(rows), [note, note, xhs, b, a, alsoA]);
  assert.equal(rows[0], a);
});

test('较长的聊天文字不在 180 字时中断，预览和入库上限一致', () => {
  const rows = parseChat('面'.repeat(600), { includeText: true });
  assert.equal(rows[0].title, '面'.repeat(500));
});

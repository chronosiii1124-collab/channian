import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Bookmark, Check, FileText, Loader2, MessageCircle, QrCode } from 'lucide-react';
import { collectFavorites, parseChat, importOrder } from './importTools';
import './import.css';

const DY = '抖音收藏';
const CHAT = '聊天分享';
const GUIDE = 'https://lf3-cdn-tos.draftstatic.com/obj/ies-hotsoon-draft/microapp/86028a46-aa98-44d8-96eb-7b6add11cbe9.html';

async function request(action, args = {}) {
  const response = await fetch('/api/douyin/favorites', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...args, action }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.ok) throw new Error(result?.error || '请检查本地馋念服务是否已启动。');
  return result;
}

function countOf(range) {
  if (range.mode === '全部') return null;
  const value = Number(range.mode === '自定义' ? range.input : range.mode);
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

function RangePicker({ name, value, onChange }) {
  return <div className="imp-range" role="group" aria-label={name + '数量'}>
    {['10', '30', '100', '自定义', '全部'].map((mode) =>
      <button type="button" key={mode} aria-pressed={value.mode === mode}
        onClick={() => onChange({ ...value, mode })}>
        {Number(mode) ? mode + ' 条' : mode}
      </button>
    )}
    {value.mode === '自定义' && <label className="imp-count">
      {name}条数
      <input type="number" min="1" step="1" inputMode="numeric" placeholder="正整数"
        value={value.input} onChange={(e) => onChange({ ...value, input: e.target.value })} />
    </label>}
  </div>;
}

function RowList({ rows, omitted, setOmitted, disabled }) {
  const [shown, setShown] = useState(50);
  function toggle(key) {
    setOmitted((prev) => {
      const next = new Set(prev);
      if (prev.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }
  return <div className="imp-list">
    {rows.slice(0, shown).map((item) => <label key={item.key}>
      <input type="checkbox" checked={!omitted.has(item.key)} disabled={disabled}
        onChange={() => toggle(item.key)} />
      <span><strong>{item.title || item.url}</strong>
        <small>{item.source}{item.existing ? ' · 已有记录' : ''}{item.url ? ' · ' + item.url : ''}</small>
      </span>
    </label>)}
    {rows.length > shown && <button className="ghost small" onClick={() => setShown((n) => n + 50)}>继续查看</button>}
  </div>;
}

export default function ImportPanel({ onImported, onBatchDone, onView, onBusy }) {
  const [dy, setDy] = useState(true);
  const [chat, setChat] = useState(false);
  const [dyRange, setDyRange] = useState({ mode: '30', input: '' });
  const [chatRange, setChatRange] = useState({ mode: '10', input: '' });
  const [foodOnly, setFoodOnly] = useState(false);
  const [incremental, setIncremental] = useState(false);
  const [chatText, setChatText] = useState('');
  const [includeText, setIncludeText] = useState(false);
  const [fromEnd, setFromEnd] = useState(false);
  const [meta, setMeta] = useState(null);
  const [qr, setQr] = useState('');
  const [auth, setAuth] = useState('');
  const [error, setError] = useState('');
  const [progress, setProgress] = useState('');
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [omitted, setOmitted] = useState(new Set());
  const [review, setReview] = useState([]);
  const stop = useRef(false);
  const file = useRef(null);
  const panel = useRef(null);
  useEffect(() => {
    panel.current?.closest('.detail-scroll')?.scrollTo({ top: 0 });
  }, [preview, result]);
  const working = Boolean(progress);
  const dyLimit = countOf(dyRange);
  const chatLimit = countOf(chatRange);
  const chatItems = useMemo(() => chat ? parseChat(chatText, { includeText }) : [], [chat, chatText, includeText]);
  const chosenChat = useMemo(() => {
    const ordered = fromEnd ? [...chatItems].reverse() : chatItems;
    return chatLimit === null ? ordered : ordered.slice(0, chatLimit);
  }, [fromEnd, chatItems, chatLimit]);
  const useSync = dy && foodOnly && incremental;
  const invalid = (!dy && !chat) || (dy && (!meta?.cliReady || qr || (!useSync && dyLimit === 0)
    || (foodOnly && !meta?.visionReady))) || (chat && !chosenChat.length);

  useEffect(() => {
    let alive = true;
    request('status').then((data) => { if (alive) setMeta(data); })
      .catch(() => { if (alive) setError('本地服务未响应，请重新启动馋念。'); });
    return () => { alive = false; stop.current = true; };
  }, []);

  async function run(label, job) {
    if (working) return;
    stop.current = false;
    setProgress(label);
    setError('');
    onBusy(true);
    try {
      await job();
    } catch (err) {
      setError(err.name === 'AbortError' ? '已停止读取，未写入收藏。' : err.message || '导入失败，请重试。');
    } finally {
      setProgress('');
      onBusy(false);
    }
  }

  function connect(action) {
    run('正在连接抖音…', async () => {
      const data = await request(action);
      if (data.authorized) {
        setQr('');
        setAuth('已连接。确认范围后再读取收藏。');
      } else if (data.qr) {
        setQr(data.qr);
        setAuth('用抖音扫一扫，在手机上确认授权。');
      } else setAuth('尚未确认，请完成手机授权后重试。');
    });
  }

  async function readFile(e) {
    const selected = e.target.files?.[0];
    e.target.value = '';
    if (!selected) return;
    await run('正在本机读取文本…', async () => {
      const text = await selected.text();
      if (text.includes('\u0000')) throw new Error('请选择 UTF-8 纯文本聊天记录。');
      setChatText((old) => old ? old + '\n' + text : text);
    });
  }

  function prepare(cursor = '') {
    run('正在整理预览…', async () => {
      let items = [], batch = null;
      if (dy) {
        if (useSync) {
          batch = await request('sync', { incremental: !cursor, cursor, maxPages: cursor ? 1 : 5 });
          items = batch.items;
        } else {
          const data = await collectFavorites({
            limit: dyLimit, fetchPage: (args) => request('list_page', args),
            isCancelled: () => stop.current,
            onProgress: (n) => setProgress('已读取 ' + n + ' 条抖音收藏…'),
          });
          items = data.items;
        }
      }
      if (stop.current) throw new DOMException('已取消读取', 'AbortError');
      const chats = cursor ? [] : chosenChat;
      const rows = [
        ...items.map((item, i) => ({ ...item, source: DY, key: 'dy-' + i })),
        ...chats.map((item, i) => ({ ...item, source: CHAT, key: 'chat-' + i })),
      ];
      setPreview({ rows, batch, favorites: items.length, chats: chats.length });
      setResult(null);
      setOmitted(new Set());
      setReview([]);
    });
  }

  function save(rows, manual = false) {
    run('正在保存…', async () => {
      const selected = rows.filter((row) => !omitted.has(row.key));
      const stats = { added: 0, existing: 0, merged: 0, skipped: 0, checked: 0, failed: 0 };
      const pending = [];
      let problem = '';
      for (const row of importOrder(selected)) {
        if (stop.current) break;
        const analyze = !manual && row.source === DY && foodOnly;
        setProgress((analyze ? '检查画面 ' : '保存中 ') + (stats.checked + 1) + ' / ' + selected.length + ' · 已加入 ' + stats.added + ' 条');
        try {
          const { id, source, title, url, author, coverUrl } = row;
          const res = manual
            ? await request('manual_import', { id, title, author, coverUrl, cover: row.cover, destination: row.destination })
            : await request(analyze ? 'analyze' : 'save_item', { id, source, title, url, author, coverUrl });
          if (res.outcome === 'added') {
            stats.added++;
            onImported?.(res.record);
          } else if (res.outcome === 'merged') stats.merged++;
          else if (res.outcome === 'existing') stats.existing++;
          else if (['unavailable', 'unconfirmed'].includes(res.outcome)) {
            pending.unshift({ ...row, ...res.candidate });
          } else stats.skipped++;
          if (!manual && source === CHAT && res.record && pending.length) {
            const index = pending.findIndex((item) => item.id === res.record.id);
            if (index !== -1) {
              pending.splice(index, 1);
              stats.skipped++;
            }
          }
          if (manual) setReview((prev) => prev.filter((x) => x.key !== row.key));
        } catch (err) {
          stats.failed++;
          problem = err.message;
          if (err instanceof TypeError) break;
        } finally {
          stats.checked++;
        }
      }
      const batchId = preview.batch?.batchId;
      if (!manual && batchId && !stats.failed && !stop.current && !omitted.size) {
        try {
          const done = await request('finish', { batchId });
          setMeta((old) => ({ ...old, syncState: done.syncState }));
        } catch (err) { problem = err.message; }
      }
      if (!manual) setReview(pending);
      setResult((old) => manual
        ? { ...old, added: old.added + stats.added, existing: old.existing + stats.existing, merged: old.merged + stats.merged }
        : { ...stats, total: selected.length, stopped: stats.checked < selected.length });
      if (problem) setError(problem);
      await onBatchDone('新增 ' + stats.added + ' 条，合并来源 ' + stats.merged + ' 条');
    });
  }

  function reset() {
    setError('');
    setPreview(null);
    setReview([]);
    setResult(null);
  }

  return <section className="imp-panel" ref={panel}>
    {!preview ? <>
      <div className="imp-line"><strong>选择来源</strong><small>可多选 · 先预览，再确认导入</small></div>
      <div className="imp-sources">
        {[[DY, Bookmark, dy, setDy], [CHAT, MessageCircle, chat, setChat]].map(([label, Icon, active, toggle]) =>
          <button key={label} type="button" aria-pressed={active} disabled={working}
            onClick={() => { toggle(!active); setError(''); if (label === DY) { setQr(''); setAuth(''); } }}>
            <Icon size={17} />{label}<span>{active && <Check size={12} />}</span>
          </button>
        )}
      </div>
      <fieldset disabled={working}>
        {dy && <section className="imp-part">
          <div className="imp-line"><strong>抖音收藏</strong>
            <button type="button" className="imp-link" disabled={!meta?.cliReady} onClick={() => connect('authorize')}>
              <QrCode size={14} />{qr ? '重新获取二维码' : '连接抖音'}
            </button>
          </div>
          {meta && !meta.cliReady && <small>缺少抖音 CLI，请运行 python3 install.py --with-douyin 后重启。</small>}
          <small>扫码前请阅读<a href={GUIDE} target="_blank" rel="noreferrer">抖音 CLI 使用说明</a>。已有授权可以直接预览。</small>
          {qr && <div className="imp-qr"><img src={qr} alt="抖音登录二维码" width="174" height="174" />
            <button type="button" className="ghost small" onClick={() => connect('complete')}>我已扫码确认</button>
          </div>}
          {auth && <small role="status">{auth}</small>}
          {!useSync && <RangePicker name={DY} value={dyRange} onChange={setDyRange} />}
          {!useSync && dyLimit === null && <small>将逐页读取当前账号可访问的全部收藏，可随时停止。</small>}
          <div className="imp-method">
            <button type="button" aria-pressed={!foodOnly} onClick={() => setFoodOnly(false)}>全部收录</button>
            <button type="button" aria-pressed={foodOnly} onClick={() => setFoodOnly(true)}>只收美食</button>
          </div>
          {foodOnly && <label><input type="checkbox" checked={incremental} onChange={(e) => setIncremental(e.target.checked)} />
            增量同步新收藏（最多 5 页）</label>}
          <small>{foodOnly ? (!meta?.visionReady ? '自动筛选需要 Chrome 和 Mac 视觉工具。' :
            '文案不明确时抽帧检查。未确认的视频可手动补录。' + (meta.deepseekConfigured || meta.amapConfigured ? '将使用已配置的模型或高德服务。' : '')) :
            '从最新收藏开始。所选范围内全部收录，已有作品计入条数并去重。'}</small>
          {useSync && meta?.syncState?.lastSyncAt && <small>上次增量同步 {new Date(meta.syncState.lastSyncAt).toLocaleString('zh-CN')}</small>}
        </section>}
        {chat && <section className="imp-part">
          <div className="imp-line"><strong>聊天分享</strong>
            <button type="button" className="imp-link" onClick={() => file.current.click()}><FileText size={14} />导入文本</button>
            <input ref={file} type="file" hidden accept=".txt,.md,text/plain" aria-label="选择聊天文本文件" onChange={readFile} />
          </div>
          <small>粘贴聊天或导入 .txt、.md 文件。仅提取抖音和小红书链接，每个链接算一条。不会读取私信。</small>
          <textarea rows={3} aria-label="聊天记录" placeholder="在这里粘贴聊天记录或分享口令" value={chatText} onChange={(e) => setChatText(e.target.value)} />
          <label><input type="checkbox" checked={includeText} onChange={(e) => setIncludeText(e.target.checked)} />
            也收录纯文字（无链接时每行一条，最多 500 字）</label>
          <RangePicker name={CHAT} value={chatRange} onChange={setChatRange} />
          <div className="imp-line">
            <small>识别 {chatItems.length} 条 · 选取 {chosenChat.length} 条</small>
            <select aria-label="聊天顺序" value={fromEnd ? 'end' : 'start'} onChange={(e) => setFromEnd(e.target.value === 'end')}>
              <option value="start">从开头取</option><option value="end">从末尾取</option>
            </select>
          </div>
          {chatText.trim() && !chatItems.length && <small>未识别到支持的分享链接，可检查内容或勾选纯文字。</small>}
        </section>}
      </fieldset>
      {!dy && !chat && <small>请至少选择一个来源。</small>}
      {!working && <button className="primary imp-next" disabled={Boolean(invalid)} onClick={() => prepare()}>
        预览导入内容 <ArrowRight size={15} />
      </button>}
    </> : <>
      <div className="imp-line">
        <strong>{result ? '导入结果' : '确认导入'}</strong>
        <small>抖音收藏 {preview.favorites} 条 · 聊天分享 {preview.chats} 条</small>
      </div>
      {preview.batch && <small>已扫描 {preview.batch.total} 条，跳过已入库 {preview.batch.existingSkipped} 条。</small>}
      {!result && <>
        <small>仅保存勾选项。按作品 ID 或相同链接去重，已删除内容不会恢复。{dy && foodOnly ? '抖音收藏将筛选美食，聊天按勾选项保存。' : ''}</small>
        {preview.rows.length ? <>
          <div className="imp-line"><span>已选 {preview.rows.length - omitted.size} / {preview.rows.length}</span>
            <button className="imp-link" disabled={working} onClick={() => setOmitted(omitted.size ? new Set() : new Set(preview.rows.map((r) => r.key)))}>
              {omitted.size ? '全选' : '全不选'}
            </button>
          </div>
          <RowList rows={preview.rows} omitted={omitted} setOmitted={setOmitted} disabled={working} />
        </> : <p>这个范围内没有可导入的内容。</p>}
      </>}
      {result && <>
        <div className="imp-summary" role="status">
          <strong>{result.stopped ? '已停止 · ' : ''}新增 {result.added} 条收藏</strong>
          <small>已处理 {result.checked} / {result.total} · 合并来源 {result.merged} · 已有 {result.existing} · 待确认 {review.length} · 跳过 {result.skipped} · 失败 {result.failed}</small>
        </div>
        {review.length > 0 && <>
          <div className="imp-line"><strong>待确认</strong><button className="imp-link" disabled={working} onClick={() => save(review, true)}>全部补录</button></div>
          <small>这些作品还未加入收藏，离开面板前可手动补录。</small>
          <div className="imp-list">
            {review.map((item) => <div className="imp-review" key={item.key}>
              {item.cover && <img src={item.cover} alt="" />}
              <span><strong>{item.title}</strong><small>{item.note}</small></span>
              <button className="imp-link" disabled={working} onClick={() => save([item], true)}>补录</button>
            </div>)}
          </div>
        </>}
      </>}
      {!working && <div className="imp-actions">
        <button className="ghost" onClick={reset}>{result ? '继续导入' : '返回修改'}</button>
        {result ? <button className="primary" onClick={onView}>查看收藏</button> :
          <button className="primary" disabled={omitted.size === preview.rows.length} onClick={() => save(preview.rows)}>
            确认导入 {preview.rows.length - omitted.size} 条
          </button>}
      </div>}
      {preview.batch?.cursor && !working && <button className="imp-link" onClick={() => prepare(preview.batch.cursor)}>翻看更早收藏</button>}
    </>}
    {working && <div className="imp-line" role="status"><span><Loader2 size={15} className="spin" /> {progress}</span>
      <button className="imp-link" onClick={() => { stop.current = true; setProgress('正在停止…'); }}>停止</button>
    </div>}
    {error && <p role="alert" className="auth-error">{error}</p>}
  </section>;
}

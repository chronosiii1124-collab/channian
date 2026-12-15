import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Check,
  ClipboardPaste,
  Layers,
  Link2,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  Utensils,
  X,
} from 'lucide-react';

const URL_RE = /https?:\/\/[^\s<>"']+/i;
const SOURCES = ['自动识别', '抖音收藏', '抖音喜欢', '聊天分享', '小红书'];

function extractUrl(text) {
  const match = text.match(URL_RE);
  return match ? match[0].replace(/[),.!;，。！？]+$/, '') : '';
}

function extractVideoId(url) {
  const match = url.match(/\/(?:video|note|explore)\/(\d+)/) || url.match(/[?&](?:modal_id|aweme_id)=(\d+)/);
  return match ? match[1] : '';
}

function formatSyncTime(iso) {
  if (!iso) return '尚未同步';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function destLabel(dest) {
  if (dest === 'recipe') return '菜谱';
  if (dest === 'place') return '探店';
  if (dest === 'inspiration') return '灵感';
  return '待定';
}

function FavoriteImport({ onBatchDone }) {
  const [page, setPage] = useState(null);
  const [syncState, setSyncState] = useState(null);
  const [metaCaps, setMetaCaps] = useState({ amap: false, deepseek: false });
  const [progress, setProgress] = useState('');
  const [ready, setReady] = useState(null);
  const [qr, setQr] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [reviewList, setReviewList] = useState([]);
  const [importingId, setImportingId] = useState('');

  useEffect(() => {
    fetch('/api/douyin/favorites', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'status' }),
    })
      .then((r) => r.json())
      .then((data) => {
        if (data?.ok) {
          setReady({ cli: data.cliReady, vision: data.visionReady });
          setSyncState(data.syncState || null);
          setMetaCaps({
            amap: Boolean(data.amapConfigured),
            deepseek: Boolean(data.deepseekConfigured),
          });
        }
      })
      .catch(() => setMessage('无法读取本机服务状态，请重新启动馋念。'));
  }, []);

  async function request(action, fields = {}) {
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/api/douyin/favorites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...fields }),
      });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || '读取失败');
      if (action === 'sync' || action === 'preview') {
        const counts = { added: 0, fastTrack: 0, fallback: 0, existing: data.existingSkipped || 0, unavailable: 0, unconfirmed: 0, filtered: 0 };
        const pendingReview = [];
        setPage(null);
        let scanned = 0;
        try {
          for (const item of [...data.items].reverse()) {
            setProgress(`新候选 ${data.items.length} 条，封面/画面检查 ${++scanned}/${data.items.length}…`);
            const res = await fetch('/api/douyin/favorites', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                action: 'analyze',
                id: item.id,
                title: item.title,
                author: item.author || '',
                coverUrl: item.coverUrl || '',
              }),
            });
            const result = await res.json();
            if (!res.ok || !result.ok) throw new Error(result.error || '画面检查失败');
            counts[result.outcome] = (counts[result.outcome] || 0) + 1;
            if (result.fastTrack) counts.fastTrack++;
            if (result.fallback) counts.fallback++;
            if ((result.outcome === 'unconfirmed' || result.outcome === 'unavailable') && result.candidate) {
              pendingReview.push({ ...result.candidate, outcome: result.outcome });
            }
          }
          if (data.batchId) {
            const done = await fetch('/api/douyin/favorites', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'finish', batchId: data.batchId }),
            });
            const result = await done.json();
            if (!done.ok || !result.ok) throw new Error(result.error || '未能保存同步进度');
            setSyncState(result.syncState);
          }
        } finally {
          if (counts.added) await onBatchDone(`自动收藏了 ${counts.added} 条美食视频`);
          setProgress('');
        }
        setPage(data);
        if (pendingReview.length) {
          setReviewList((prev) => {
            const seen = new Set(prev.map((x) => x.id));
            return [...pendingReview.filter((x) => !seen.has(x.id)), ...prev];
          });
        }
        const fastNote = counts.fastTrack ? `（含封面秒过 ${counts.fastTrack} 条` + (counts.fallback ? `、封面兜底 ${counts.fallback} 条` : '') + '）' : (counts.fallback ? `（含封面兜底 ${counts.fallback} 条）` : '');
        const watermarkNote = data.reachedWatermark ? '已追平至上次同步点。' : '';
        setMessage(
          `${watermarkNote}本次扫描 ${data.pagesFetched || 1} 页共 ${data.total} 条收藏，待检查作品 ${data.items.length} 条；新增 ${counts.added} 条${fastNote}，已有跳过 ${counts.existing} 条，待人工确认 ${counts.unconfirmed + counts.unavailable} 条。`
        );
      } else if (data.qr) {
        setQr(data.qr);
        setMessage('请用抖音扫一扫，在手机确认后点「我已扫码确认」。');
      } else if (data.authorized) {
        setQr('');
        setMessage('已连接，可以同步抖音收藏。');
      } else {
        setMessage('尚未确认，请在抖音确认后重试。');
      }
    } catch (error) {
      setMessage(error.message || '请求失败，请重试。');
    } finally {
      setBusy(false);
    }
  }

  async function handleManualImport(candidate) {
    setImportingId(candidate.id);
    try {
      const res = await fetch('/api/douyin/favorites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'manual_import',
          id: candidate.id,
          title: candidate.title,
          author: candidate.author || '',
          cover: candidate.cover || '',
          coverUrl: candidate.coverUrl || '',
          destination: candidate.destination || '',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || '补录失败');
      setReviewList((prev) => prev.filter((item) => item.id !== candidate.id));
      await onBatchDone(`已手动补录「${candidate.title.slice(0, 18)}」`);
    } catch (error) {
      setMessage(error.message || '手动补录失败');
    } finally {
      setImportingId('');
    }
  }

  async function handleManualImportAll() {
    if (!reviewList.length || busy) return;
    setBusy(true);
    let added = 0;
    try {
      for (const candidate of [...reviewList]) {
        setImportingId(candidate.id);
        const res = await fetch('/api/douyin/favorites', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'manual_import',
            id: candidate.id,
            title: candidate.title,
            author: candidate.author || '',
            cover: candidate.cover || '',
            coverUrl: candidate.coverUrl || '',
            destination: candidate.destination || '',
          }),
        });
        const data = await res.json();
        if (res.ok && data.ok) {
          if (data.outcome === 'added') added++;
          setReviewList((prev) => prev.filter((item) => item.id !== candidate.id));
        }
      }
      if (added) await onBatchDone(`已批量补录 ${added} 条收藏`);
    } finally {
      setImportingId('');
      setBusy(false);
    }
  }

  return <section className="add-form">
    {ready && !ready.cli && <p role="alert">未找到官方抖音 CLI。请运行 python3 install.py --with-douyin 并重启服务。</p>}
    {ready && !ready.vision && <p role="alert">自动筛选需要 macOS、Chrome 和已编译的视觉工具。可先粘贴链接。</p>}
    <p>扫码授权前请阅读<a href="https://lf3-cdn-tos.draftstatic.com/obj/ies-hotsoon-draft/microapp/86028a46-aa98-44d8-96eb-7b6add11cbe9.html" target="_blank" rel="noreferrer">抖音 CLI 使用说明</a>。仅在此电脑上连接自己的账号。点击同步会读取最近最多 5 页收藏。</p>
    <p>同步新收藏时，凡是文案未明确指向美食的作品，都会抽取视频画面判断。画面证据不足或读取失败时留待确认。</p>
    <div className="fav-sync-meta">
      <span>上次同步：{formatSyncTime(syncState?.lastSyncAt)}</span>
      {metaCaps.deepseek && <span className="fav-cap-tag">AI 分类已就绪</span>}
      {metaCaps.amap && <span className="fav-cap-tag">高德找店已就绪</span>}
    </div>
    <div className="detail-actions">
      <button className="ghost" disabled={busy || !ready?.cli} onClick={() => request('authorize')}>{qr ? '重新获取二维码' : '连接抖音'}</button>
      <button className="primary" disabled={busy || !ready?.cli || !ready?.vision || !!qr} onClick={() => request('sync', { incremental: true, maxPages: 5 })}>一键同步新收藏</button>
      {page?.cursor && (
        <button className="ghost" disabled={busy} onClick={() => request('sync', { incremental: false, cursor: page.cursor, maxPages: 1 })}>
          翻看更早收藏
        </button>
      )}
    </div>
    {qr && <div className="fav-qr-box">
      <img src={qr} alt="请用抖音扫一扫确认授权" width="180" />
      <button className="ghost" disabled={busy} onClick={() => request('complete')}>我已扫码确认</button>
    </div>}
    <div role="status" className="fav-sync-status">{busy ? progress || '处理中…' : message}</div>
    {reviewList.length > 0 && (
      <div className="fav-review-box">
        <div className="fav-review-head">
          <strong>待人工确认 / 补录（{reviewList.length}）</strong>
          <button className="ghost" disabled={busy || Boolean(importingId)} onClick={handleManualImportAll}>全部手动入库</button>
        </div>
        <div className="fav-review-list">
          {reviewList.map((item) => (
            <div key={item.id} className="fav-review-card">
              {(item.cover || item.coverUrl) ? (
                <img className="fav-review-cover" src={item.cover || item.coverUrl} alt="" />
              ) : (
                <div className="fav-review-cover fav-review-cover-empty">无图</div>
              )}
              <div className="fav-review-info">
                <div className="fav-review-title">{item.title}</div>
                <div className="fav-review-badges">
                  <span className="fav-badge">{destLabel(item.destination)}</span>
                  {item.city && <span className="fav-badge">{item.city}</span>}
                  {item.place && <span className="fav-badge">{item.place}</span>}
                  {item.category && <span className="fav-badge">{item.category}</span>}
                  <span className="fav-badge fav-badge-warn">{item.note || (item.outcome === 'unavailable' ? '视频不可读' : '画面未确认')}</span>
                </div>
                {item.author && <div className="fav-review-author">作者：{item.author}</div>}
              </div>
              <button
                className="ghost fav-review-btn"
                disabled={busy || importingId === item.id}
                onClick={() => handleManualImport(item)}
              >
                {importingId === item.id ? '入库中…' : '手动入库'}
              </button>
            </div>
          ))}
        </div>
      </div>
    )}
  </section>;
}

export default function AddLinkModal({ initialMode, existingIds, onClose, onAdd, onBatchDone }) {
  const [mode, setMode] = useState(initialMode || 'batch');
  const [text, setText] = useState('');
  const [source, setSource] = useState('聊天分享');
  const [result, setResult] = useState(null);
  const [resolving, setResolving] = useState(false);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const [batchText, setBatchText] = useState('');
  const [parsedItems, setParsedItems] = useState([]);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [parsing, setParsing] = useState(false);
  const [runResolve, setRunResolve] = useState(true);
  const [runClassify, setRunClassify] = useState(false);
  const [deepseekReady, setDeepseekReady] = useState(false);
  const [ingesting, setIngesting] = useState(false);
  const [itemStatus, setItemStatus] = useState({});
  const [batchSummary, setBatchSummary] = useState('');

  const parsedUrl = useMemo(() => extractUrl(text), [text]);
  const parsedId = useMemo(() => extractVideoId(parsedUrl), [parsedUrl]);
  const isDuplicate = Boolean(parsedId && existingIds.has(parsedId));

  useEffect(() => {
    fetch('/api/models')
      .then((r) => r.json())
      .then((data) => {
        if (data?.ok) {
          setDeepseekReady(Boolean(data.models?.classification?.configured));
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (mode !== 'single') return undefined;
    if (!parsedUrl) {
      setResult(null);
      setResolving(false);
      setError('');
      return undefined;
    }
    if (!/^https?:\/\/([a-z0-9-]+\.)*(douyin|iesdouyin|xiaohongshu|xhslink)\.com\//i.test(parsedUrl)) {
      setError('请粘贴抖音或小红书分享链接');
      setResult(null);
      setResolving(false);
      return undefined;
    }

    const controller = new AbortController();
    let alive = true;
    const timer = setTimeout(async () => {
      setResolving(true);
      setError('');
      setResult(null);
      try {
        const response = await fetch(`/api/resolve?url=${encodeURIComponent(parsedUrl)}`, {
          signal: controller.signal,
        });
        const data = await response.json();
        if (!alive) return;
        if (!response.ok || !data.ok) {
          setError(data.error || '这条链接没识别出来，换一条试试');
          return;
        }
        setResult(data);
      } catch (err) {
        if (alive && err.name !== 'AbortError') setError('识别服务没有响应，请确认本机服务运行中');
      } finally {
        if (alive) setResolving(false);
      }
    }, 650);

    return () => {
      alive = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [mode, parsedUrl, reloadKey]);

  useEffect(() => {
    if (mode !== 'batch') return undefined;
    const trimmed = batchText.trim();
    if (!trimmed) {
      setParsedItems([]);
      setSelectedIds(new Set());
      setItemStatus({});
      setBatchSummary('');
      return undefined;
    }
    const controller = new AbortController();
    let alive = true;
    const timer = setTimeout(async () => {
      setParsing(true);
      setError('');
      try {
        const res = await fetch('/api/inbox/parse', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: trimmed, source }),
          signal: controller.signal,
        });
        const data = await res.json();
        if (!alive) return;
        if (!res.ok || !data.ok) {
          setError(data.error || '解析文案失败');
          return;
        }
        const items = data.items || [];
        setParsedItems(items);
        setSelectedIds(new Set(items.map((item) => item.tempId)));
        setItemStatus({});
        setBatchSummary('');
      } catch (err) {
        if (alive && err.name !== 'AbortError') setError('本机服务未响应，请确认使用本机版馋念');
      } finally {
        if (alive) setParsing(false);
      }
    }, 320);

    return () => {
      alive = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [mode, batchText, source]);

  async function pasteClipboard(targetMode) {
    setError('');
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip || !clip.trim()) {
        setError('剪贴板里暂时没有文字');
        return;
      }
      if (targetMode === 'single') setText(clip.trim());
      else setBatchText((prev) => (prev.trim() ? `${prev.trim()}\n${clip.trim()}` : clip.trim()));
    } catch {
      setError('未获得剪贴板权限，请直接长按粘贴到输入框');
    }
  }

  function submitSingle(event) {
    event.preventDefault();
    setError('');
    if (!parsedUrl) {
      setError('先粘贴一个链接');
      return;
    }
    if (!result) {
      setError(resolving ? '还在识别，等一下' : '先识别成功再加入');
      return;
    }
    const id = parsedId || `link-${Date.now()}`;
    onAdd({
      id,
      title: result.title || '新念想',
      author: '自动识别',
      url: result.url || parsedUrl,
      cover: result.cover || '',
      city: result.city || '',
      province: result.province || '',
      coord: result.coord || null,
      kind: 'place',
      source,
      sources: [source],
      place: '',
      date: new Date().toISOString().slice(0, 10),
    });
    onClose();
  }

  function togglePick(tempId) {
    if (ingesting) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(tempId)) next.delete(tempId);
      else next.add(tempId);
      return next;
    });
  }

  async function runBatchIngest() {
    const queue = parsedItems.filter((item) => selectedIds.has(item.tempId));
    if (!queue.length || ingesting) return;
    setIngesting(true);
    setError('');
    setBatchSummary('');
    let added = 0;
    let merged = 0;
    let classified = 0;
    let failed = 0;

    for (const item of queue) {
      setItemStatus((prev) => ({
        ...prev,
        [item.tempId]: { state: 'running', note: runResolve && item.url ? '正在识别并保存…' : '正在保存…' },
      }));
      try {
        const res = await fetch('/api/inbox/ingest', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            item: { ...item, source },
            runResolve: runResolve && Boolean(item.url),
            runClassify: runClassify && deepseekReady,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          throw new Error(data.error || '保存失败');
        }
        if (data.merged) merged += 1;
        else added += 1;
        if (data.classified) classified += 1;

        const parts = [data.merged ? '已合并来源' : '已保存'];
        if (data.classified) parts.push('已归类');
        else if (data.classifyError) parts.push('待归类');
        if (data.resolveError) parts.push('封面待补');

        setItemStatus((prev) => ({
          ...prev,
          [item.tempId]: { state: 'done', note: parts.join(' · ') },
        }));
      } catch (err) {
        failed += 1;
        setItemStatus((prev) => ({
          ...prev,
          [item.tempId]: { state: 'error', note: err?.message || '失败' },
        }));
      }
    }

    setIngesting(false);
    const summary = `已处理：新增 ${added} 条，合并 ${merged} 条${classified ? `，归类 ${classified} 条` : ''}${failed ? `，失败 ${failed} 条` : ''}`;
    setBatchSummary(summary);
    await onBatchDone?.(summary);
  }

  return (
    <motion.div className="sheet-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.section
        className="add-modal glass-strong"
        role="dialog"
        aria-modal="true"
        aria-label="收进馋念"
        initial={{ y: 30, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 20, opacity: 0 }}
        transition={{ type: 'spring', stiffness: 300, damping: 30 }}
        onClick={(event) => event.stopPropagation()}
      >
        <button className="detail-close" onClick={onClose} aria-label="关闭">
          <X size={17} />
        </button>

        <div className="detail-scroll">
          <div className="add-modal-inner">
            <h2>收进馋念</h2>

            <div className="inbox-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'batch'}
                className={mode === 'batch' ? 'active' : ''}
                onClick={() => { setMode('batch'); setError(''); }}
              >
                <Layers size={13} /> 批量粘贴
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'single'}
                className={mode === 'single' ? 'active' : ''}
                onClick={() => { setMode('single'); setError(''); }}
              >
                <Link2 size={13} /> 单条链接
              </button>
              <button type="button" role="tab" aria-selected={mode === 'favorites'} className={mode === 'favorites' ? 'active' : ''}
                onClick={() => setMode('favorites')}>抖音收藏</button>
            </div>

            {mode !== 'favorites' && <div className="add-source-row" role="group" aria-label="来源渠道">
              <span className="ca-dest-label">来源</span>
              <div className="ca-dest-pills">
                {SOURCES.map((item) => (
                  <button
                    key={item}
                    type="button"
                    className={`ca-pill ${source === item ? 'active' : ''}`}
                    onClick={() => setSource(item)}
                    disabled={ingesting}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>}

            {mode === 'favorites' ? <FavoriteImport onBatchDone={onBatchDone} /> : mode === 'batch' ? (
              <div className="inbox-batch">
                <div className="inbox-field-head">
                  <span>粘贴分享口令、聊天记录或想吃的店（支持多条）</span>
                  <button
                    type="button"
                    className="ghost small"
                    disabled={ingesting}
                    onClick={() => pasteClipboard('batch')}
                  >
                    <ClipboardPaste size={12} /> 粘贴
                  </button>
                </div>
                <textarea
                  value={batchText}
                  onChange={(event) => setBatchText(event.target.value)}
                  placeholder={'每行一条，支持直接粘贴：\n4.87 复制打开抖音，看看【杭州巷子里的东北菜】https://v.douyin.com/xxx/\n成都 玉林路老火锅 强推毛肚'}
                  rows={4}
                  disabled={ingesting}
                />

                <div className="inbox-options">
                  <label className="inbox-toggle">
                    <input
                      type="checkbox"
                      checked={runResolve}
                      onChange={(e) => setRunResolve(e.target.checked)}
                      disabled={ingesting}
                    />
                    <span>识别封面与标题</span>
                  </label>
                  <label className="inbox-toggle">
                    <input
                      type="checkbox"
                      checked={runClassify && deepseekReady}
                      onChange={(e) => setRunClassify(e.target.checked)}
                      disabled={ingesting || !deepseekReady}
                    />
                    <span>
                      入库后自动归类
                      {!deepseekReady ? '（需先配置模型）' : ''}
                    </span>
                  </label>
                </div>

                {parsing ? (
                  <p className="inbox-hint"><Loader2 size={13} className="spin" /> 正在拆分条目…</p>
                ) : parsedItems.length ? (
                  <div className="inbox-preview">
                    <div className="inbox-preview-head">
                      <span>识别出 {parsedItems.length} 条 · 已选 {selectedIds.size} 条</span>
                      <button
                        type="button"
                        className="random-loc-change"
                        disabled={ingesting}
                        onClick={() => setSelectedIds(
                          selectedIds.size === parsedItems.length
                            ? new Set()
                            : new Set(parsedItems.map((i) => i.tempId)),
                        )}
                      >
                        {selectedIds.size === parsedItems.length ? '全不选' : '全选'}
                      </button>
                    </div>
                    <div className="inbox-list">
                      {parsedItems.map((item) => {
                        const checked = selectedIds.has(item.tempId);
                        const st = itemStatus[item.tempId];
                        return (
                          <button
                            type="button"
                            key={item.tempId}
                            className={`inbox-item ${checked ? 'checked' : ''} ${st?.state ? `state-${st.state}` : ''}`}
                            onClick={() => togglePick(item.tempId)}
                            disabled={ingesting}
                          >
                            <span className={`list-check ${checked ? 'checked' : ''}`}>
                              {checked ? <Check size={11} /> : null}
                            </span>
                            <span className="inbox-item-body">
                              <strong>{item.title || item.url}</strong>
                              <small>
                                <span>{item.platform}</span>
                                {item.city ? <span><MapPin size={10} /> {item.city}</span> : null}
                                {item.exists ? <span className="inbox-merge-tag">已存在·合并来源</span> : null}
                                {st?.note ? <span className="inbox-state-note">{st.note}</span> : null}
                              </small>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {batchSummary ? <p className="inbox-summary" role="status">{batchSummary}</p> : null}
                {error ? <p className="auth-error">{error}</p> : null}

                <div className="add-actions">
                  <button type="button" className="ghost" onClick={onClose} disabled={ingesting}>
                    {batchSummary ? '完成' : '取消'}
                  </button>
                  <button
                    type="button"
                    className="primary"
                    disabled={!selectedIds.size || ingesting}
                    onClick={runBatchIngest}
                  >
                    {ingesting ? <Loader2 size={15} className="spin" /> : <Plus size={15} />}
                    {ingesting ? '正在整理…' : `整理并保存 (${selectedIds.size})`}
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={submitSingle} className="add-form">
                <div className="inbox-field-head">
                  <span>分享链接</span>
                  <button type="button" className="ghost small" onClick={() => pasteClipboard('single')}>
                    <ClipboardPaste size={12} /> 粘贴
                  </button>
                </div>
                <textarea
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  placeholder="粘贴“复制此链接，打开抖音…”整段也可以"
                  rows={3}
                  autoFocus
                />

                {parsedUrl ? (
                  <p className="add-parsed">
                    <Link2 size={13} />
                    {isDuplicate
                      ? `作品 ${parsedId} 已存在，保存后会合并来源「${source}」`
                      : `已识别 ${parsedId ? `作品 ${parsedId}` : '短链接'}`}
                  </p>
                ) : null}

                {resolving ? (
                  <div className="add-resolving">
                    <Loader2 size={16} className="spin" />
                    <div>
                      <strong>正在识别标题、城市和封面</strong>
                      <span>首次识别需稍等几秒</span>
                    </div>
                  </div>
                ) : null}

                {result ? (
                  <div className="add-result">
                    <div className="add-result-cover">
                      {result.cover ? <img src={result.cover} alt="" /> : <Utensils size={18} />}
                    </div>
                    <div className="add-result-body">
                      <strong>{result.title}</strong>
                      <p>
                        {result.city || '城市未识别'}
                        {result.province ? ` · ${result.province}` : ''}
                      </p>
                      <button type="button" className="add-retry" onClick={() => setReloadKey((value) => value + 1)}>
                        <RefreshCw size={12} /> 重新识别
                      </button>
                    </div>
                  </div>
                ) : null}

                {error ? <p className="auth-error">{error}</p> : null}

                <div className="add-actions">
                  <button type="button" className="ghost" onClick={onClose}>取消</button>
                  <button type="submit" className="primary" disabled={!result || resolving}>
                    <Plus size={15} /> {isDuplicate ? '合并来源' : '收进馋念'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </motion.section>
    </motion.div>
  );
}

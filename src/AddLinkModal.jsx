import ImportPanel from './ImportPanel';
import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Bookmark,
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

export default function AddLinkModal({ initialMode, existingIds, onClose, onAdd, onBatchDone, onImported, onView, onBusy }) {
  const [importing, setImporting] = useState(false);
  function lockImport(value) {
    setImporting(value);
    onBusy(value);
  }
  const [mode, setMode] = useState(initialMode || 'favorites');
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
    <motion.div className="sheet-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={importing ? undefined : onClose}>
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
        <button className="detail-close" disabled={importing} onClick={onClose} aria-label="关闭">
          <X size={17} />
        </button>

        <div className="detail-scroll">
          <div className="add-modal-inner">
            <h2>收进馋念</h2>

            <div className="inbox-tabs" role="tablist">
              {[
                ['favorites', '收藏与聊天', Bookmark],
                ['batch', '批量粘贴', Layers],
                ['single', '单条链接', Link2],
              ].map(([key, label, Icon]) => (
                <button key={key} type="button" role="tab" disabled={importing || ingesting}
                  aria-selected={mode === key} className={mode === key ? 'active' : ''}
                  onClick={() => { setMode(key); setError(''); }}>
                  <Icon size={13} /> {label}
                </button>
              ))}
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

            {mode === 'favorites' ? <ImportPanel onBatchDone={onBatchDone} onImported={onImported} onBusy={lockImport} onView={onView} /> : mode === 'batch' ? (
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

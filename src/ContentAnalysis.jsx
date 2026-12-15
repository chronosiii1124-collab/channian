import { useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Loader2, RefreshCw, SlidersHorizontal } from 'lucide-react';

export const DESTINATIONS = [
  { key: 'recipe', label: '在家做' },
  { key: 'place', label: '探店' },
  { key: 'inspiration', label: '灵感' },
  { key: 'pending', label: '待分类' },
];

export function destinationLabel(key) {
  return DESTINATIONS.find((item) => item.key === key)?.label || '未分类';
}

export default function ContentAnalysis({
  record,
  cachedRecipe,
  onAnalyze,
  onRetryClassify,
  onSetDestination,
}) {
  const analysis = record.analysis || null;
  const effectiveDest = analysis?.manualDestination || analysis?.destination || '';
  const [open, setOpen] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [hasFile, setHasFile] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef(null);

  async function submit(event) {
    event.preventDefault();
    const file = fileRef.current?.files?.[0] || null;
    setBusy(true);
    setError('');
    try {
      await onAnalyze(record, file, transcript);
      setTranscript('');
      if (fileRef.current) fileRef.current.value = '';
      setHasFile(false);
      setOpen(false);
    } catch (err) {
      setError(err?.message || '整理失败，请检查模型连接后重试');
    } finally {
      setBusy(false);
    }
  }

  async function retryClassify() {
    if (!onRetryClassify) return;
    setBusy(true);
    setError('');
    try {
      await onRetryClassify(record);
    } catch (err) {
      setError(err?.message || '重试归类失败，请检查模型配置');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="content-analysis" aria-label="归类与整理">
      <div className="content-analysis-head">
        <span className="content-analysis-status">
          <SlidersHorizontal size={13} />
          归类
          {effectiveDest ? (
            <em className="ca-state-text">
              {destinationLabel(effectiveDest)}
              {analysis?.manualDestination ? '（已手动）' : ''}
            </em>
          ) : null}
        </span>
        <button
          type="button"
          className="ca-link-btn"
          onClick={() => { setOpen((v) => !v); setError(''); }}
          disabled={busy}
        >
          {open ? (
            <>收起 <ChevronUp size={13} /></>
          ) : (
            <>{analysis ? '重新整理' : '自动整理 / 提菜谱'} <ChevronDown size={13} /></>
          )}
        </button>
      </div>

      {onSetDestination ? (
        <div className="ca-segment" role="group" aria-label="手动调整去向">
          {DESTINATIONS.map((item) => {
            const active = effectiveDest === item.key;
            return (
              <button
                key={item.key}
                type="button"
                className={active ? 'active' : ''}
                onClick={() => onSetDestination(record, item.key)}
                disabled={busy}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      ) : null}

      {analysis?.classificationError ? (
        <div className="ca-warn" role="alert">
          <span>
            {cachedRecipe ? '菜谱已保留，归类失败：' : '归类失败：'}
            {analysis.classificationError}
          </span>
          {onRetryClassify ? (
            <button type="button" className="ghost small" disabled={busy} onClick={retryClassify}>
              {busy ? <Loader2 size={12} className="spin" /> : <RefreshCw size={12} />}
              重试归类
            </button>
          ) : null}
        </div>
      ) : null}

      {analysis?.reason ? (
        <p className="ca-reason">{analysis.reason}</p>
      ) : null}

      {analysis?.tags?.length ? (
        <p className="ca-tags-inline">
          {analysis.tags.map((tag) => `#${tag}`).join('  ')}
        </p>
      ) : null}

      {open ? (
        <form className="ca-form" onSubmit={submit}>
          <label className="ca-field">
            <span>补充线索、聊天片段或口播文字（选填）</span>
            <textarea
              value={transcript}
              onChange={(event) => setTranscript(event.target.value)}
              rows={2}
              maxLength={8000}
              placeholder="不上传视频时，会结合标题、城市和这里的内容自动归类"
              disabled={busy}
            />
          </label>
          <label className="ca-field">
            <span>本地做菜视频（选填，上传后自动抽帧整理菜谱）</span>
            <input
              ref={fileRef}
              type="file"
              accept="video/*"
              onChange={(event) => setHasFile(Boolean(event.target.files?.[0]))}
              disabled={busy}
            />
          </label>
          <div className="ca-form-actions">
            <button type="submit" className="primary small" disabled={busy}>
              {busy ? <Loader2 size={13} className="spin" /> : null}
              {busy
                ? (hasFile ? '正在提取菜谱…' : '正在归类…')
                : (hasFile ? '提取菜谱并归类' : '开始自动归类')}
            </button>
          </div>
        </form>
      ) : null}

      {error ? <p className="ca-error" role="status">{error}</p> : null}
    </section>
  );
}

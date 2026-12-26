import { useState } from 'react';
import { motion } from 'framer-motion';
import ContentAnalysis, { destinationLabel } from './ContentAnalysis';
import { parseTitle } from './titleUtils';
import {
  Map as MapIcon,
  Bookmark,
  Compass,
  ChefHat,
  User,
  Search,
  X,
  ExternalLink,
  Smartphone,
  MapPin,
  Copy,
  Check,
  Navigation,
  ChevronRight,
  BookOpen,
  Utensils,
} from 'lucide-react';

export const TABS = [
  { id: 'map', label: '地图', icon: MapIcon },
  { id: 'saved', label: '收藏', icon: Bookmark },
  { id: 'inspiration', label: '灵感', icon: Compass },
  { id: 'recipe', label: '在家做', icon: ChefHat },
  { id: 'profile', label: '我的', icon: User },
];

function cardSourceLabel(record) {
  if (record.kind === 'recipe') return '在家做';
  const dest = record.analysis?.manualDestination || record.analysis?.destination;
  if (dest === 'pending') return '待分类';
  if (record.sources?.length > 1) return `${record.sources.length} 处来源`;
  return record.source || '收藏';
}

export function TiltCard({ record, onOpen, index = 0, pending = false, selectable = false, selected = false, onSelect }) {
  const [imgFailed, setImgFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const { headline } = parseTitle(record.title);

  return (
    <button
      className={`food-card ${selected ? 'selected' : ''}`}
      data-kind={record.kind || 'place'}
      data-cover={record.cover && !imgFailed ? 'image' : 'generated'}
      data-city={record.city ? 'yes' : 'no'}
      data-pending={pending ? 'yes' : 'no'}
      style={{ animationDelay: `${Math.min(index, 10) * 32}ms` }}
      onClick={() => (selectable ? onSelect?.(record.id) : onOpen(record))}
      aria-label={record.unread ? `未读，${headline}` : headline}
    >
      <div className={`card-media ${loaded || !record.cover || imgFailed ? 'loaded' : ''}`}>
        <span className="cover-skeleton" />
        {record.cover && !imgFailed ? (
          <img
            src={record.cover}
            alt=""
            loading="lazy"
            onLoad={() => setLoaded(true)}
            onError={() => { setImgFailed(true); setLoaded(true); }}
          />
        ) : (
          <div className="generated-cover">
            <span className="gen-kicker">{record.kind === 'recipe' ? '在家做' : record.city ? '探店记录' : '美食灵感'}</span>
            <strong>{record.city || '待定地点'}</strong>
            <span className="gen-title">{headline}</span>
          </div>
        )}
        {selectable ? (
          <span className={`card-check ${selected ? 'checked' : ''}`}>
            {selected ? <Check size={12} /> : null}
          </span>
        ) : null}
        {pending ? (
          <span className="card-corner-badge accent"><MapPin size={10} /> 选地点</span>
        ) : record.kind === 'recipe' ? (
          <span className="card-corner-badge">在家做</span>
        ) : null}
      </div>
      <div className="card-caption">
        <h3>{record.unread && <span className="favorite-unread" aria-hidden="true" />}{headline}</h3>
        <p className="card-meta-line">
          <span className="card-meta-city">{record.city || '地点待定'}</span>
          <span className="meta-dot">·</span>
          <span className="card-meta-author">{record.author || cardSourceLabel(record)}</span>
        </p>
      </div>
    </button>
  );
}

export function ListRow({ record, onOpen, selectable = false, selected = false, onSelect }) {
  const [imgFailed, setImgFailed] = useState(false);
  const { headline } = parseTitle(record.title);

  return (
    <button
      className={`list-row ${selected ? 'selected' : ''}`}
      onClick={() => (selectable ? onSelect?.(record.id) : onOpen(record))}
      aria-label={record.unread ? `未读，${headline}` : headline}
    >
      {selectable ? (
        <span className={`list-check ${selected ? 'checked' : ''}`}>
          {selected ? <Check size={12} /> : null}
        </span>
      ) : null}
      <span className="list-thumb">
        {record.cover && !imgFailed ? (
          <img src={record.cover} alt="" loading="lazy" onError={() => setImgFailed(true)} />
        ) : (
          <Utensils size={16} />
        )}
      </span>
      <span className="list-main">
        <strong>{record.unread && <span className="favorite-unread" aria-hidden="true" />}{headline}</strong>
        <span className="list-meta">
          <span className="list-city">{record.city || '地点待定'}</span>
          <span>·</span>
          <span>{record.author || '作者待补'}</span>
          <span>·</span>
          <span>{cardSourceLabel(record)}</span>
        </span>
      </span>
      <ChevronRight size={15} className="list-arrow" />
    </button>
  );
}

export function Dock({ page, onChange, badges = {} }) {
  return (
    <nav className="dock glass" aria-label="主导航">
      {TABS.map((tab) => {
        const Icon = tab.icon;
        const active = page === tab.id;
        return (
          <button
            key={tab.id}
            className={`dock-item ${active ? 'active' : ''}`}
            onClick={() => onChange(tab.id)}
            aria-current={active ? 'page' : undefined}
          >
            <span className="dock-icon">
              <Icon size={19} strokeWidth={active ? 2.2 : 1.7} />
            </span>
            <span>{tab.label}</span>
            {badges[tab.id] ? <span className="dock-badge">{badges[tab.id]}</span> : null}
          </button>
        );
      })}
    </nav>
  );
}

export function SearchBox({ value, onChange, placeholder = '搜城市、店名或标题', inputRef }) {
  return (
    <label className="search glass">
      <Search size={15} />
      <input ref={inputRef} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} />
      {value ? (
        <button type="button" onClick={() => onChange('')} aria-label="清空搜索">
          <X size={14} />
        </button>
      ) : null}
    </label>
  );
}

export function EmptyState({ title, text }) {
  return (
    <div className="empty">
      <div className="empty-icon"><Utensils size={22} /></div>
      <h3>{title}</h3>
      <p>{text}</p>
    </div>
  );
}

function isMobile() {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

function readAmapPoiId(input) {
  const value = input.trim();
  if (/^[A-Z0-9]{10}$/i.test(value)) return value.toUpperCase();
  try {
    const url = new URL(value);
    if (!/^https?:$/.test(url.protocol) || !/(^|\.)amap\.com$/.test(url.hostname)) return '';
    const id = url.searchParams.get('poiid') || url.searchParams.get('id')
      || url.pathname.match(/\/place\/([A-Z0-9]{10})\/?$/i)?.[1];
    return /^[A-Z0-9]{10}$/i.test(id || '') ? id.toUpperCase() : '';
  } catch {
    return '';
  }
}

function amapLink({ poiId, keyword, city }) {
  const url = new URL(poiId ? 'https://uri.amap.com/marker' : 'https://uri.amap.com/search');
  if (poiId) {
    url.searchParams.set('poiid', poiId);
  } else {
    url.searchParams.set('keyword', keyword);
    if (city) url.searchParams.set('city', city);
  }
  url.searchParams.set('src', 'channian');
  if (isMobile()) url.searchParams.set('callnative', '1');
  return url.href;
}

function PlaceLookup({ record, onSave, onClose }) {
  const [comments, setComments] = useState('');
  const [keyword, setKeyword] = useState(record.place?.trim() || '');
  const [city, setCity] = useState(record.city?.trim() || '');
  const [places, setPlaces] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [configuring, setConfiguring] = useState(false);
  const [keyInput, setKeyInput] = useState('');
  const [keyStatus, setKeyStatus] = useState('');
  const clues = [...new Set(comments.split('\n').map((line) => line.trim()).filter(
    (line) => line && /店名|地址|定位|分店|总店|\d+号|[路街巷]口|[市区县].{1,20}[店路街巷镇]|广场|商场/.test(line),
  ))].slice(0, 8);

  async function search(event) {
    event.preventDefault();
    if (!keyword.trim() || busy) return;
    setBusy(true);
    setError('');
    setPlaces(null);
    try {
      const response = await fetch('/api/amap/places', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keyword: keyword.trim(), city: city.trim() }),
      });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        setError(result.error || '查询失败，请稍后重试。');
        return;
      }
      setPlaces(result.places);
    } catch {
      setError('查询暂时不可用，可先去高德网页搜索。');
    } finally {
      setBusy(false);
    }
  }

  async function confirm(poiId) {
    setBusy(true);
    setError('');
    try {
      await onSave(record.id, poiId);
      onClose();
    } catch {
      setError('保存分店失败，请重试。');
    } finally {
      setBusy(false);
    }
  }

  async function saveKey() {
    if (!keyInput.trim() || busy) return;
    setBusy(true);
    setKeyStatus('');
    try {
      const response = await fetch('/api/amap/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: keyInput.trim() }),
      });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        setKeyStatus(result.error || '密钥验证失败，请重试。');
        return;
      }
      setKeyInput('');
      setConfiguring(false);
      setError('');
      setKeyStatus('高德 MCP 已验证并保存。');
    } catch {
      setKeyStatus('暂时无法验证密钥，请重试。');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="add-form" onSubmit={search}>
      <label>
        抖音评论（粘贴文本，每行一条）
        <textarea value={comments} onChange={(event) => setComments(event.target.value)} maxLength={5000} />
      </label>
      {comments.trim() ? (
        clues.length ? <ul aria-label="可能包含地址或分店的评论">{clues.map((line) => <li key={line}>{line}</li>)}</ul>
          : <p>暂未筛出含地址或分店的评论，可手动填写查找线索。</p>
      ) : null}
      <label>
        店名或地址
        <input value={keyword} onChange={(event) => { setKeyword(event.target.value); setPlaces(null); }} maxLength={100} disabled={busy} required />
      </label>
      <label>
        城市
        <input value={city} onChange={(event) => { setCity(event.target.value); setPlaces(null); }} maxLength={40} disabled={busy} />
      </label>
      <div className="detail-actions">
        <button className="primary" disabled={busy || !keyword.trim()}>{busy ? '处理中…' : '查高德候选'}</button>
        {keyword.trim() ? <a className="ghost" href={amapLink({ keyword: keyword.trim(), city: city.trim() })} target="_blank" rel="noreferrer">去高德网页搜索</a> : null}
        <button className="ghost" type="button" disabled={busy} onClick={onClose}>收起</button>
        <button className="ghost" type="button" disabled={busy} onClick={() => {
          setConfiguring(!configuring);
          setKeyInput('');
          setKeyStatus('');
        }}>{configuring ? '收起高德配置' : '配置高德 MCP'}</button>
      </div>
      {configuring ? (
        <label>
          高德 MCP 密钥
          <input type="password" value={keyInput} onChange={(event) => setKeyInput(event.target.value)}
            autoComplete="off" spellCheck={false} maxLength={256} disabled={busy}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                saveKey();
              }
            }} />
          <button className="ghost" type="button" disabled={busy || !keyInput.trim()} onClick={saveKey}>验证并保存</button>
        </label>
      ) : null}
      {keyStatus ? <p role="status">{keyStatus}</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {places?.length === 0 ? <p>没有找到候选，试试店名、分店名或路名。</p> : null}
      {places?.length ? (
        <ol aria-label="待确认的高德候选地点">
          {places.map((poi) => (
            <li key={poi.id}>
              <strong>{poi.name}</strong> {poi.address}
              <div className="detail-actions">
                <a className="ghost" href={amapLink({ poiId: poi.id })} target="_blank" rel="noreferrer">在高德查看</a>
                <button className="ghost" type="button" disabled={busy} onClick={() => confirm(poi.id)}>确认这家</button>
              </div>
            </li>
          ))}
        </ol>
      ) : null}
    </form>
  );
}

export function DetailSheet({
  record,
  onClose,
  onRelocate,
  onSaveAmapPoi,
  onAnalyzeRecipe,
  onAnalyzeContent,
  onRetryClassify,
  onSetDestination,
  recipeCached,
  cachedRecipe,
}) {
  const [copied, setCopied] = useState(false);
  const [editingBranch, setEditingBranch] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [branchInput, setBranchInput] = useState('');
  const [branchError, setBranchError] = useState('');
  const [savingBranch, setSavingBranch] = useState(false);
  if (!record) return null;
  const place = record.place?.trim();
  const city = record.city?.trim();
  const { headline, hashtags, mentions } = parseTitle(record.title);
  const sources = record.sources?.length ? record.sources : [record.source || '收藏'];
  const dest = record.analysis?.manualDestination || record.analysis?.destination;

  const numericId = /^\d+$/.test(String(record.id));
  const web = /^https?:\/\//i.test(record.url) ? record.url : numericId ? `https://www.douyin.com/video/${record.id}` : '';
  const douyin = /^https?:\/\/(?:[\w-]+\.)*(?:douyin|iesdouyin)\.com\//i.test(web);
  const xhs = /^https?:\/\/(?:[\w-]+\.)*(?:xiaohongshu|xhslink)\.com\//i.test(web);

  function openSource() {
    if (!douyin || !numericId || !isMobile()) {
      window.open(web, '_blank', 'noopener,noreferrer');
      return;
    }
    const scheme = `snssdk1128://aweme/detail/${record.id}`;
    let left = false;
    const timer = setTimeout(() => {
      if (!left) window.location.href = web;
    }, 1400);
    const onHide = () => {
      left = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onHide);
    };
    document.addEventListener('visibilitychange', onHide);
    window.location.href = scheme;
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(web);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  function openAmap(search = false) {
    const poiId = search ? '' : record.amapPoiId;
    window.open(amapLink({ poiId, keyword: place, city }), '_blank', 'noopener,noreferrer');
  }

  async function saveBranch(event) {
    event.preventDefault();
    if (savingBranch) return;
    const poiId = readAmapPoiId(branchInput);
    if (!poiId) {
      setBranchError('请输入高德地点详情链接或 10 位地点 ID。');
      return;
    }
    setSavingBranch(true);
    setBranchError('');
    try {
      await onSaveAmapPoi(record.id, poiId);
      setEditingBranch(false);
    } catch {
      setBranchError('保存失败，请稍后重试。');
    } finally {
      setSavingBranch(false);
    }
  }

  return (
    <motion.div className="sheet-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.article
        className="detail glass-strong"
        role="dialog"
        aria-modal="true"
        aria-label={headline}
        initial={{ y: 36, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 28, opacity: 0 }}
        transition={{ type: 'spring', stiffness: 300, damping: 30 }}
        onClick={(event) => event.stopPropagation()}
      >
        <button className="detail-close" onClick={onClose} aria-label="关闭">
          <X size={17} />
        </button>
        <div className="detail-scroll">
          <div className="detail-cover">
            {record.cover ? <img src={record.cover} alt="" /> : <div className="cover-fallback"><Utensils size={28} /></div>}
          </div>
          <div className="detail-body">
            <p className="detail-kicker">
              <span className="kicker-city"><MapPin size={12} /> {record.city || '地点待定'}</span>
              <span>·</span>
              <span>{sources.join(' / ')}</span>
              {dest ? (
                <>
                  <span>·</span>
                  <span>{destinationLabel(dest)}</span>
                </>
              ) : record.kind === 'recipe' ? (
                <>
                  <span>·</span>
                  <span>在家做</span>
                </>
              ) : null}
            </p>
            <h2>{headline}</h2>
            <p className="detail-author">
              {record.author || '作者待补'}
              {mentions.length ? ` · 提及 @${mentions.join(' @')}` : ''}
            </p>
            {hashtags.length ? (
              <p className="detail-hashtags-inline">
                {hashtags.map((tag) => `#${tag}`).join('  ')}
              </p>
            ) : null}
            {record.place ? (
              <p className="detail-address">
                <MapPin size={13} /> {record.place}
              </p>
            ) : null}

            {record.kind === 'recipe' && onAnalyzeRecipe ? (
              <button className="primary recipe-cta" onClick={() => onAnalyzeRecipe(record)}>
                <BookOpen size={15} />
                {recipeCached ? '查看文字菜谱' : '生成文字菜谱'}
              </button>
            ) : null}

            <div className="detail-actions">
              {web && <button className={record.kind === 'recipe' ? 'ghost' : 'primary'} onClick={openSource}>
                <ExternalLink size={15} />
                {douyin ? '去抖音看' : xhs ? '去小红书看' : '打开原链接'}
              </button>}
              {place || record.amapPoiId ? (
                <button className="ghost" onClick={() => openAmap()}>
                  <Navigation size={15} />
                  {record.amapPoiId ? '在高德查看' : '高德找店'}
                </button>
              ) : null}
              {onSaveAmapPoi && !lookingUp && !editingBranch ? (
                <button className="ghost" onClick={() => setLookingUp(true)}>从评论线索找店</button>
              ) : null}
              {(place || record.amapPoiId) && onSaveAmapPoi && !editingBranch && !lookingUp ? (
                <button className="ghost" onClick={() => {
                  setBranchInput(record.amapPoiId || '');
                  setBranchError('');
                  setEditingBranch(true);
                }}>
                  {record.amapPoiId ? '更换分店' : '确认分店'}
                </button>
              ) : null}
              {onRelocate ? (
                <button className="ghost" onClick={onRelocate}>
                  <MapPin size={15} />
                  改地点
                </button>
              ) : null}
              {web && <button className="ghost" onClick={copyLink}>
                {copied ? <Check size={15} /> : <Copy size={15} />}
                {copied ? '已复制' : '复制链接'}
              </button>}
            </div>
            {lookingUp ? <PlaceLookup record={record} onSave={onSaveAmapPoi} onClose={() => setLookingUp(false)} /> : null}
            {editingBranch ? (
              <form onSubmit={saveBranch}>
                <label>
                  高德地点详情链接或地点 ID
                  <input type="text" value={branchInput} onChange={(event) => setBranchInput(event.target.value)}
                    disabled={savingBranch} required />
                </label>
                <div className="detail-actions">
                  <button className="primary" type="submit" disabled={savingBranch}>{savingBranch ? '保存中…' : '保存分店'}</button>
                  {place && record.amapPoiId ? (
                    <button className="ghost" type="button" onClick={() => openAmap(true)}>重新搜索</button>
                  ) : null}
                  <button className="ghost" type="button" onClick={() => setEditingBranch(false)} disabled={savingBranch}>取消</button>
                </div>
                {branchError ? <p role="alert">{branchError}</p> : null}
              </form>
            ) : null}

            {onAnalyzeContent && (
              <ContentAnalysis
                record={record}
                cachedRecipe={cachedRecipe}
                onAnalyze={onAnalyzeContent}
                onRetryClassify={onRetryClassify}
                onSetDestination={onSetDestination}
              />
            )}

            {douyin && numericId && <p className="detail-hint">
              <Smartphone size={12} />
              手机端优先唤起抖音，打不开则切回网页版
            </p>}
          </div>
        </div>
      </motion.article>
    </motion.div>
  );
}

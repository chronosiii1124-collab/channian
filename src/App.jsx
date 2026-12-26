import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import {
  ArrowLeft,
  ArrowUpRight,
  ChevronRight,
  Compass,
  Database,
  Download,
  MapPin,
  Sparkles,
  Plus,
  UserRound,
  Search,
  Trash2,
  RotateCcw,
  LocateFixed,
  CircleHelp,
  Eye,
  EyeOff,
  Dices,
  LayoutGrid,
  List,
  MapPinned,
  Menu,
  X,
} from 'lucide-react';
import MapChart from './MapChart';
import { DetailSheet, Dock, EmptyState, ListRow, SearchBox, TiltCard } from './components';
import { parseTitle } from './titleUtils';
import { matchesUserCity } from './locationUtils';
import AddLinkModal from './AddLinkModal';
import LocationPicker from './LocationPicker';
import Onboarding from './Onboarding';
import Toast from './Toast';
import ModelConnections, { extractFrames, request as modelRequest } from './ModelConnections';
import RecipeSheet from './RecipeSheet';
import UserLocationSheet from './UserLocationSheet';
import RandomPickSheet from './RandomPickSheet';
import { RECIPE_STEPS } from './recipeData';
import { THEMES } from './themes';

const EXTRA_KEY = 'channian-extra-records-v1';
const CONTENT_ANALYSIS_KEY = 'channian-content-analysis-v1';
const SOURCE_MERGE_KEY = 'channian-source-merges-v1';
const LOCATION_KEY = 'channian-location-overrides-v1';
const USER_LOCATION_KEY = 'channian-user-location-v1';
const TRASH_KEY = 'channian-trash-v1';
const TOMBSTONE_KEY = 'channian-tombstones-v1';
const DEMO_MODE = import.meta.env.MODE === 'public';
const CONNECT_DOUYIN = !DEMO_MODE && new URLSearchParams(window.location.search).get('connect') === 'douyin';
const ASSET_BASE = import.meta.env.BASE_URL || '/';
const asset = (name) => `${ASSET_BASE}${String(name).replace(/^\/+/, '')}`;

function readStored(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}

const SHORT_PROVINCE = (name = '') =>
  name
    .replace('维吾尔自治区', '')
    .replace('壮族自治区', '')
    .replace('回族自治区', '')
    .replace('特别行政区', '')
    .replace('自治区', '')
    .replace(/省|市$/, '');

const PAGE_META = {
  saved: { title: '收藏', subtitle: '所有留下来的念想' },
  inspiration: { title: '灵感', subtitle: '还没有具体门店，但值得记住' },
  recipe: { title: '在家做', subtitle: '能自己复刻的那一口' },
};

function Splash() {
  return (
    <div className="splash">
      <div className="splash-mark">馋念</div>
      <div className="splash-line" />
      <p>正在摊开地图…</p>
    </div>
  );
}

function CardGrid({ records, onOpen, selectable = false, selectedIds, onSelect }) {
  return (
    <div className="card-grid">
      {records.map((record, index) => (
        <TiltCard
          key={record.id}
          record={record}
          onOpen={onOpen}
          index={index}
          selectable={selectable}
          selected={Boolean(selectedIds?.has(record.id))}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
}

function TrashPage({ trash, onBack, onRestore, onPurge, onEmpty }) {
  return (
    <main className="collection-page trash-page">
      <header className="page-head">
        <div>
          <button className="back-line" onClick={onBack}>
            <ArrowLeft size={13} /> 返回我的
          </button>
          <p className="eyebrow"><Trash2 size={13} /> 已删除</p>
          <h1>回收站</h1>
          <p className="muted">{trash.length} 条 · 恢复后会回到原来的城市/地图</p>
        </div>
        {trash.length ? (
          <button
            className="danger"
            onClick={() => { if (window.confirm('彻底删除回收站里的全部念想？')) onEmpty(); }}
          >
            <Trash2 size={15} /> 清空回收站
          </button>
        ) : null}
      </header>

      {trash.length ? (
        <div className="trash-grid">
          {trash.map(({ record, deletedAt }) => (
            <article className="trash-card glass" key={record.id}>
              <div className="trash-cover">
                {record.cover ? <img src={record.cover} alt="" loading="lazy" /> : <span>🍜</span>}
              </div>
              <div className="trash-body">
                <strong>{record.title}</strong>
                <p>{record.city || '地点待定'} · {deletedAt ? new Date(deletedAt).toLocaleDateString('zh-CN') : ''}</p>
                <div className="trash-actions">
                  <button className="ghost small" onClick={() => onRestore(record.id)}>
                    <RotateCcw size={13} /> 恢复
                  </button>
                  <button
                    className="danger small"
                    onClick={() => { if (window.confirm('彻底删除这条念想？')) onPurge(record.id); }}
                  >
                    <Trash2 size={13} /> 彻底删除
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <EmptyState icon="🧺" title="回收站是空的" text="在收藏或灵感页点“批量清除”，删除的念想会先来这里。" />
      )}
    </main>
  );
}

function SearchPage({ query, setQuery, records, recent = [], onRemember, onOpen, onBack }) {
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return records.filter((record) => (
      [record.title, record.author, record.city, record.place, record.province]
        .join(' ')
        .toLowerCase()
        .includes(q)
    ));
  }, [records, query]);

  const popular = useMemo(() => {
    const map = new Map();
    for (const record of records) {
      if (!record.city) continue;
      map.set(record.city, (map.get(record.city) || 0) + 1);
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  }, [records]);

  function open(record) {
    onRemember(query);
    onOpen(record);
  }

  return (
    <main className="collection-page search-page">
      <header className="page-head">
        <div>
          <button className="back-line" onClick={onBack}>
            <ArrowLeft size={13} /> 返回地图
          </button>
          <p className="eyebrow">
            <Search size={13} /> 全局搜索
          </p>
          <h1>找一条念想</h1>
          <p className="muted">
            {query.trim() ? `${results.length} 条结果` : '搜城市、店名、作者或标题'}
          </p>
        </div>
        <div className="page-actions">
          <SearchBox value={query} onChange={setQuery} placeholder="搜城市、店名或标题" />
        </div>
      </header>

      {!query.trim() ? (
        <div className="search-empty">
          {recent.length ? (
            <section>
              <h3>最近搜索</h3>
              <div className="search-chips">
                {recent.map((item) => <button key={item} onClick={() => setQuery(item)}>{item}</button>)}
              </div>
            </section>
          ) : null}
          <section>
            <h3>从城市开始</h3>
            <div className="search-chips">
              {popular.map(([name, count]) => (
                <button key={name} onClick={() => setQuery(name)}>
                  {name} <b>{count}</b>
                </button>
              ))}
            </div>
          </section>
        </div>
      ) : results.length ? (
        <CardGrid records={results} onOpen={open} />
      ) : (
        <EmptyState icon="🔍" title="没有找到" text="换个城市、店名或作者试试。" />
      )}
    </main>
  );
}

const IMPORT_HINT_KEY = 'channian-import-hint-dismissed-v1';

function FirstImport({ onStart, onDismiss }) {
  return (
    <section className="first-import glass-strong" aria-label="收藏导入提示">
      <button type="button" onClick={onStart}><Plus size={16} /> 导入我的收藏</button>
      <button type="button" aria-label="关闭导入提示" onClick={onDismiss}><X size={16} /></button>
    </section>
  );
}

function CollectionPage({
  page,
  records,
  query,
  setQuery,
  onOpen,
  filterLabel,
  onClearFilter,
  onAdd,
  onDismissHint,
  pendingRecords = [],
  onLocate,
  onBulkLocate,
  onBulkDelete,
  onBatchClassify,
  batchStatus = null,
  userLocation = null,
}) {
  const meta = PAGE_META[page];
  const [filter, setFilter] = useState('all');
  const [viewMode, setViewMode] = useState('grid'); // grid | city | list
  const [bulk, setBulk] = useState(false);
  const [picked, setPicked] = useState(new Set());
  const [manage, setManage] = useState(false);
  const [checked, setChecked] = useState(new Set());

  useEffect(() => {
    setFilter('all');
    setBulk(false);
    setPicked(new Set());
    setManage(false);
    setChecked(new Set());
  }, [page]);

  const searched = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return records;
    return records.filter((r) => [r.title, r.author, r.city, r.place, ...(r.analysis?.tags || [])].join(' ').toLowerCase().includes(q));
  }, [records, query]);

  const filters = [
    { key: 'all', label: '全部' },
    ...(!DEMO_MODE && page === 'saved' ? ['抖音收藏', '聊天分享']
      .filter((source) => records.some((r) => matches(r, source)))
      .map((source) => ({ key: source, label: source })) : []),
    ...(page === 'saved' && userLocation?.city ? [{ key: 'local', label: userLocation.city }] : []),
    { key: 'city', label: '有城市' },
    { key: 'pending', label: '地点待定' },
    ...(page === 'saved' ? [{ key: 'unclassified', label: '待分类' }] : []),
    { key: 'cover', label: '有封面' },
    { key: 'nocover', label: '缺封面' },
    ...(page === 'saved' ? [{ key: 'recipe', label: '菜谱' }] : []),
  ];

  function matches(record, key) {
    if (key === '抖音收藏' || key === '聊天分享') return record.source === key || record.sources?.includes(key);
    if (key === 'local') return matchesUserCity(record, userLocation);
    if (key === 'city') return Boolean(record.city);
    if (key === 'pending') return !record.city;
    if (key === 'unclassified') {
      const dest = record.analysis?.manualDestination || record.analysis?.destination;
      return dest === 'pending' || Boolean(record.analysis?.classificationError);
    }
    if (key === 'cover') return Boolean(record.cover);
    if (key === 'nocover') return !record.cover;
    if (key === 'recipe') return record.kind === 'recipe';
    return true;
  }

  const filtered = useMemo(
    () => searched.filter((record) => matches(record, filter)),
    [searched, filter],
  );

  const pendingIds = new Set(pendingRecords.map((record) => record.id));
  const showPending = !DEMO_MODE && page === 'inspiration' && !query.trim() && pendingRecords.length > 0 && (filter === 'all' || filter === 'pending');
  const otherRecords = showPending ? filtered.filter((record) => !pendingIds.has(record.id)) : filtered;

  const groupedByCity = useMemo(() => {
    if (viewMode !== 'city') return [];
    const groups = new Map();
    for (const record of otherRecords) {
      const key = record.city || '地点待定';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(record);
    }
    return [...groups.entries()].sort((a, b) => {
      if (a[0] === '地点待定') return 1;
      if (b[0] === '地点待定') return -1;
      return b[1].length - a[1].length;
    });
  }, [otherRecords, viewMode]);

  function togglePicked(id) {
    setPicked((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function locateBulk() {
    const chosen = pendingRecords.filter((record) => picked.has(record.id));
    if (!chosen.length) return;
    onBulkLocate?.(chosen);
    setBulk(false);
    setPicked(new Set());
  }

  function toggleChecked(id) {
    setChecked((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function bulkDelete() {
    const chosen = filtered.filter((record) => checked.has(record.id));
    if (!chosen.length) return;
    onBulkDelete?.(chosen);
    setManage(false);
    setChecked(new Set());
  }

  async function bulkClassify() {
    const chosen = filtered.filter((record) => checked.has(record.id));
    if (!chosen.length || !onBatchClassify) return;
    await onBatchClassify(chosen);
    setManage(false);
    setChecked(new Set());
  }

  return (
    <main className="collection-page">
      <header className="page-head">
        <div>
          <p className="eyebrow">{meta.subtitle}</p>
          <h1>{meta.title}</h1>
          {filterLabel ? (
            <button className="filter-chip" onClick={onClearFilter}>
              {filterLabel} <span>×</span>
            </button>
          ) : null}
          <p className="muted">{filtered.length} 条记录</p>
        </div>
        <div className="page-actions">
          <SearchBox value={query} onChange={setQuery} />
          {!DEMO_MODE && <button className="ghost small" onClick={() => { setManage((value) => !value); setChecked(new Set()); }}>
            {manage ? '完成' : '批量整理'}
          </button>}
          {onAdd ? (
            <button className="primary small" onClick={onAdd}>
              <Plus size={15} /> 加念想
            </button>
          ) : null}
        </div>
      </header>
      <div className="filter-toolbar">
        <div className="filter-bar">
          {filters.map((item) => (
            <button
              key={item.key}
              className={filter === item.key ? 'active' : ''}
              onClick={() => setFilter(item.key)}
            >
              {item.label}
              <b>{searched.filter((record) => matches(record, item.key)).length}</b>
            </button>
          ))}
        </div>
        <div className="view-switch glass" role="group" aria-label="切换展示视图">
          <button
            type="button"
            className={viewMode === 'grid' ? 'active' : ''}
            onClick={() => setViewMode('grid')}
            title="海报网格"
          >
            <LayoutGrid size={13} /> 网格
          </button>
          <button
            type="button"
            className={viewMode === 'city' ? 'active' : ''}
            onClick={() => setViewMode('city')}
            title="按城市分组"
          >
            <MapPinned size={13} /> 城市
          </button>
          <button
            type="button"
            className={viewMode === 'list' ? 'active' : ''}
            onClick={() => setViewMode('list')}
            title="精简列表"
          >
            <List size={13} /> 列表
          </button>
        </div>
      </div>
      {batchStatus ? (
        <div className="bulk-bar batch-status glass" role="status">
          <span>
            DeepSeek 批量分类：{batchStatus.done} / {batchStatus.total}
            {batchStatus.failed ? `（失败 ${batchStatus.failed} 条）` : ''}
          </span>
        </div>
      ) : null}
      {manage ? (
        <div className="bulk-bar manage-bar glass">
          <span>已选 {checked.size} 条</span>
          <button className="ghost small" onClick={() => setChecked(new Set(filtered.map((record) => record.id)))}>全选</button>
          <button className="ghost small" onClick={() => setChecked(new Set())}>清空</button>
          {onBatchClassify ? (
            <button className="primary small" disabled={!checked.size || Boolean(batchStatus)} onClick={bulkClassify}>
              自动归类
            </button>
          ) : null}
          <button className="danger small" disabled={!checked.size || Boolean(batchStatus)} onClick={bulkDelete}>移入回收站</button>
        </div>
      ) : null}
      {filtered.length ? (
        <>
          {showPending ? (
            <section className="pending-group">
              <div className="pending-head">
                <span className="pending-dot" />
                <div>
                  <h2>地点待定 <b>{pendingRecords.length}</b></h2>
                  <p>这些念想还没落到城市，点封面手动选一个地点。</p>
                </div>
                {!manage ? (
                  <button className="ghost small pending-bulk-toggle" onClick={() => { setBulk((value) => !value); setPicked(new Set()); }}>
                    {bulk ? '完成' : '批量选'}
                  </button>
                ) : null}
              </div>
              {bulk && !manage ? (
                <div className="bulk-bar glass">
                  <span>已选 {picked.size} 条</span>
                  <button className="ghost small" onClick={() => setPicked(new Set(pendingRecords.map((record) => record.id)))}>全选</button>
                  <button className="ghost small" onClick={() => setPicked(new Set())}>清空</button>
                  <button className="primary small" disabled={!picked.size} onClick={locateBulk}>批量定地点</button>
                </div>
              ) : null}
              <div className="card-grid pending-grid">
                {pendingRecords.map((record, index) => (
                  <TiltCard
                    key={record.id}
                    record={record}
                    onOpen={onLocate}
                    onSelect={manage ? toggleChecked : togglePicked}
                    selectable={manage || bulk}
                    selected={manage ? checked.has(record.id) : picked.has(record.id)}
                    index={index}
                    pending
                  />
                ))}
              </div>
            </section>
          ) : null}
          {otherRecords.length ? (
            viewMode === 'list' ? (
              <div className="list-stack">
                {otherRecords.map((record) => (
                  <ListRow
                    key={record.id}
                    record={record}
                    onOpen={onOpen}
                    selectable={manage}
                    selected={checked.has(record.id)}
                    onSelect={toggleChecked}
                  />
                ))}
              </div>
            ) : viewMode === 'city' ? (
              <div className="city-group-list">
                {groupedByCity.map(([cityName, groupRecords]) => (
                  <section key={cityName} className="city-group-section">
                    <div className="city-group-head">
                      <h2>
                        <MapPin size={15} /> {cityName}
                      </h2>
                      <span>{groupRecords.length} 条</span>
                    </div>
                    <CardGrid
                      records={groupRecords}
                      onOpen={onOpen}
                      selectable={manage}
                      selectedIds={checked}
                      onSelect={toggleChecked}
                    />
                  </section>
                ))}
              </div>
            ) : (
              <CardGrid
                records={otherRecords}
                onOpen={onOpen}
                selectable={manage}
                selectedIds={checked}
                onSelect={toggleChecked}
              />
            )
          ) : null}
        </>
      ) : (
        page === 'saved' && !records.length && !filterLabel && !query && onAdd
          ? (onDismissHint
            ? <FirstImport onStart={onAdd} onDismiss={onDismissHint} />
            : <EmptyState title="还没有收藏" text="随时点「加念想」导入抖音收藏或聊天分享。" />)
          : <EmptyState title="这里还是空的" text="去地图上点一个省份，或者换个关键词试试。" />
      )}
    </main>
  );
}

function ProfilePage({ records, onOpen, onConnect, theme, onTheme, online, dbOnline = false, onInstall, trashCount = 0, onOpenTrash, userLocation, onOpenUserLocation }) {
  const stats = useMemo(() => {
    const cities = new Set(records.map((r) => r.city).filter(Boolean));
    const provinces = new Set(records.map((r) => r.province).filter(Boolean));
    const covers = records.filter((r) => r.cover).length;
    const recipes = records.filter((r) => r.kind === 'recipe').length;
    return { cities: cities.size, provinces: provinces.size, covers, recipes };
  }, [records]);

  function exportData() {
    const blob = new Blob([JSON.stringify({ version: 1, records }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `馋念备份-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  return (
    <main className="collection-page profile-page">
      <header className="page-head">
        <div>
          <p className="eyebrow">
            <Compass size={13} /> 我的地图
          </p>
          <h1>我的</h1>
          <p className="muted">{DEMO_MODE ? '公开样例' : '收藏保存在本机数据库'}</p>
        </div>
      </header>
      {!DEMO_MODE && <section className="account glass">
        <div className="account-info">
          <h3>收藏与聊天</h3>
          <p>选择要导入的内容，分别设置条数。</p>
        </div>
        <button className="primary small" onClick={onConnect}>选择导入</button>
      </section>}

      <section className="stat-grid">
        <div className="stat glass">
          <strong>{records.length}</strong>
          <span>个念想</span>
        </div>
        <div className="stat glass">
          <strong>{stats.cities}</strong>
          <span>个城市</span>
        </div>
        <div className="stat glass">
          <strong>{stats.provinces}</strong>
          <span>个省份</span>
        </div>
        <div className="stat glass">
          <strong>{stats.covers}</strong>
          <span>张封面</span>
        </div>
      </section>

      <section className="theme-box glass">
        <div className="theme-head">
          <div>
            <h3>主题</h3>
            <p>换材质与纹理，文字始终可读</p>
          </div>
          <span className="theme-current">{THEMES.find((item) => item.key === theme)?.name || '夜食绿'}</span>
        </div>
        <div className="theme-grid">
          {THEMES.map((item) => (
            <button
              key={item.key}
              className={`theme-card ${theme === item.key ? 'active' : ''}`}
              onClick={() => onTheme(item.key)}
              data-theme-preview={item.key}
            >
              <span className="theme-dots">
                {item.swatches.map((color) => <i key={color} style={{ background: color }} />)}
              </span>
              <strong>{item.name}</strong>
              <span>{item.desc}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="settings glass">
        <div className="settings-row">
          <div>
            <h3>我的定位</h3>
            <p>
              {userLocation?.city
                ? `${userLocation.city}${userLocation.province ? ` · ${userLocation.province}` : ''}（今天吃什么优先抽同城）`
                : '未设置 · 设置后「今天吃什么」优先从你所在城市抽取'}
            </p>
          </div>
          <button className="ghost" onClick={onOpenUserLocation}>
            <LocateFixed size={16} /> {userLocation?.city ? '切换' : '去定位'}
          </button>
        </div>
        {!DEMO_MODE && <>
        <div className="settings-row install-row">
          <div>
            <h3>安装到主屏幕</h3>
            <p>支持安装的浏览器可创建快捷方式，使用时仍需启动本机服务。</p>
          </div>
          <button className="ghost" onClick={onInstall}>
            <Download size={16} /> 安装
          </button>
        </div>
        <div className="settings-row">
          <div>
            <h3>本机状态</h3>
            <p>
              <span className={`status-pill ${online ? '' : 'offline'}`}>{online ? '在线' : '离线'}</span>
              {' '}
              {dbOnline ? 'SQLite 本地库已连接 · 仅此电脑' : '数据只在本机浏览器 · 云同步未开启'}
            </p>
          </div>
        </div>
        <div className="settings-row">
          <div>
            <h3>回收站</h3>
            <p>{trashCount ? `${trashCount} 条已删除，可恢复或彻底删除` : '暂无删除的念想'}</p>
          </div>
          <button className="ghost" onClick={onOpenTrash}>
            <Trash2 size={16} /> 打开
          </button>
        </div>
        <div className="settings-row">
          <div>
            <h3>导出收藏</h3>
            <p>导出当前收藏列表，完整备份请在服务停止后复制数据库。</p>
          </div>
          <button className="primary" onClick={exportData}>
            <Download size={16} /> 导出 JSON
          </button>
        </div>
        </>}
        <div className="settings-row">
          <div>
            <h3>数据说明</h3>
            <p>{DEMO_MODE ? '这里展示公开样例。安装本地版后，使用自己的抖音收藏。' : '封面、标题和链接来自本机采集。城市来自文字线索，门店坐标需核实。'}</p>
          </div>
          <Database size={20} className="muted-icon" />
        </div>
        <div className="settings-row">
          <div>
            <h3>关于收藏的 {records.length} 条</h3>
            <p>
              {DEMO_MODE
                ? '你可以浏览城市、地点待定和在家做。自动识别需要本地版。'
                : '首次使用时可连接抖音，也可以粘贴单条或批量链接。'}
            </p>
          </div>
          <button className="ghost" disabled={!records.length} onClick={() => onOpen(records[0])}>
            看一条 <ArrowUpRight size={15} />
          </button>
        </div>
        {!DEMO_MODE && <ModelConnections />}
      </section>
    </main>
  );
}

function useIsMobile() {
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 760px)').matches);
  useEffect(() => {
    const query = window.matchMedia('(max-width: 760px)');
    const onChange = (event) => setMobile(event.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return mobile;
}

export default function App() {
  const [data, setData] = useState(null);
  const [chinaGeo, setChinaGeo] = useState(null);
  const [page, setPage] = useState(() => {
    const wanted = new URLSearchParams(window.location.search).get('page');
    return ['map', 'saved', 'inspiration', 'recipe', 'profile'].includes(wanted) ? wanted : 'map';
  });
  const [province, setProvince] = useState(null);
  const [provinceZoomed, setProvinceZoomed] = useState(false);
  const [mapResetKey, setMapResetKey] = useState(0);
  const [mapDirty, setMapDirty] = useState(false);
  const [mapFocus, setMapFocus] = useState(false);
  const [mapMenuOpen, setMapMenuOpen] = useState(false);
  const mapMenuRef = useRef(null);
  const [city, setCity] = useState(null);
  const [pageFilter, setPageFilter] = useState(null);
  const [query, setQuery] = useState('');
  const [recentSearches, setRecentSearches] = useState(() => readStored('channian-recent-searches', []));
  const [installEvent, setInstallEvent] = useState(null);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [selected, setSelected] = useState(null);
  const lastDetail = useRef(null);
  useEffect(() => {
    const previous = lastDetail.current;
    lastDetail.current = selected;
    if (DEMO_MODE || !previous?.unread || previous.id === selected?.id) return;
    async function markRead() {
      await modelRequest('/api/records/patch', { id: previous.id, fields: { unread: false } });
      const mark = (row) => row.id === previous.id ? { ...row, unread: false } : row;
      setData((rows) => rows?.map(mark));
      setExtraRecords((rows) => rows.map(mark));
    }
    markRead().catch(() => notify('已读状态未保存，请稍后再打开这条收藏。'));
  }, [selected]);

  const [recipeCache, setRecipeCache] = useState(() => readStored('channian-recipe-cache-v1', {}));
  const [contentAnalysis, setContentAnalysis] = useState(() => readStored(CONTENT_ANALYSIS_KEY, {}));
  const [sourceMerges, setSourceMerges] = useState(() => readStored(SOURCE_MERGE_KEY, {}));
  const [batchStatus, setBatchStatus] = useState(null);
  const [hoveredCity, setHoveredCity] = useState(null);
  const [randomOpen, setRandomOpen] = useState(false);
  const [userLocation, setUserLocation] = useState(() => readStored(USER_LOCATION_KEY, null));
  const [userLocOpen, setUserLocOpen] = useState(false);
  const [dbOnline, setDbOnline] = useState(false);
  const [recipeView, setRecipeView] = useState(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [extraRecords, setExtraRecords] = useState(() => readStored(EXTRA_KEY, []));
  const [locationOverrides, setLocationOverrides] = useState(() => readStored(LOCATION_KEY, {}));
  const [locating, setLocating] = useState(null);
  const [bulkTargets, setBulkTargets] = useState([]);
  const [trash, setTrash] = useState(() => readStored(TRASH_KEY, []));
  const [tombstones, setTombstones] = useState(() => readStored(TOMBSTONE_KEY, []));
  const [theme, setTheme] = useState(() => {
    const stored = localStorage.getItem('channian-theme-v3');
    const alias = { ivory: 'mist', night: 'charcoal', matte: 'charcoal', ember: 'grain', tide: 'charcoal', dusk: 'charcoal' };
    if (['mist', 'charcoal', 'paper', 'grain'].includes(stored)) return stored;
    return alias[stored] || 'mist';
  });
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);
  const [hintDismissed, setHintDismissed] = useState(() => readStored(IMPORT_HINT_KEY, false));
  function dismissHint() {
    setHintDismissed(true);
    try { localStorage.setItem(IMPORT_HINT_KEY, 'true'); } catch { /* 仅本次隐藏 */ }
  }

  const importBusy = useRef(false);
  const [collectionRevision, setCollectionRevision] = useState(0);
  const [addOpen, setAddOpen] = useState(CONNECT_DOUYIN ? 'favorites' : false);
  const [cities, setCities] = useState([]);
  const shelfRef = useRef(null);
  const mapSearchRef = useRef(null);
  const isMobile = useIsMobile();

  useEffect(() => {
    function onKeyDown(event) {
      const target = event.target;
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (event.key === 'Escape') {
        if (mapMenuOpen) { setMapMenuOpen(false); return; }
        if (userLocOpen) { setUserLocOpen(false); return; }
        if (recipeView) { setRecipeView(null); return; }
        if (randomOpen) { setRandomOpen(false); return; }
        if (addOpen) {
          if (importBusy.current) return;
          setAddOpen(false);
          refreshFromDb();
          return;
        }
        if (locating) { setLocating(null); return; }
        if (bulkTargets.length) { setBulkTargets([]); return; }
        if (selected) { setSelected(null); return; }
        if (query) { setQuery(''); return; }
        if (mapFocus) { setMapFocus(false); }
        return;
      }
      if (typing || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === '/') {
        event.preventDefault();
        if (page === 'map' && mapSearchRef.current) {
          mapSearchRef.current.focus();
        } else {
          setPage('search');
        }
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mapMenuOpen, mapFocus, userLocOpen, recipeView, randomOpen, addOpen, locating, bulkTargets.length, selected, query, page]);

  useEffect(() => {
    if (!mapMenuOpen) return undefined;
    const onPointerDown = (event) => {
      if (mapMenuRef.current && !mapMenuRef.current.contains(event.target)) {
        setMapMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [mapMenuOpen]);

  useEffect(() => {
    if (page !== 'map' || mapFocus) setMapMenuOpen(false);
  }, [page, mapFocus]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('channian-theme-v3', theme);
  }, [theme]);

  useEffect(() => {
    const handlePrompt = (event) => {
      event.preventDefault();
      setInstallEvent(event);
    };
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener('beforeinstallprompt', handlePrompt);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('beforeinstallprompt', handlePrompt);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  function applyDbSnapshot(snap) {
    const dbRecords = snap.records || [];
    setData(dbRecords);
    setTrash(snap.trash || []);
    setExtraRecords([]);
    setLocationOverrides({});
    setSourceMerges({});
    setTombstones([]);
    const analysisMap = {};
    for (const rec of dbRecords) {
      if (rec.analysis) analysisMap[rec.id] = rec.analysis;
    }
    setContentAnalysis(analysisMap);
    setRecipeCache(snap.recipes || {});
    setUserLocation(snap.userLocation || null);
    setDbOnline(true);
  }

  const snapshotRevision = useRef(0);
  function showImported(record) {
    if (!record?.id) return;
    snapshotRevision.current++;
    setData((rows) => [record, ...(rows || []).filter((row) => row.id !== record.id)]);
  }

  async function refreshFromDb() {
    if (DEMO_MODE) return false;
    const revision = ++snapshotRevision.current;
    try {
      const res = await fetch('/api/records');
      const snap = await res.json();
      if (!res.ok || !snap?.ok || revision !== snapshotRevision.current) return false;
      applyDbSnapshot(snap);
      return true;
    } catch {
      return false;
    }
  }

  useEffect(() => {
    if (DEMO_MODE || !dbOnline) return;
    const refresh = () => { if (!document.hidden) refreshFromDb(); };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [dbOnline]);

  function postDb(path, body) {
    if (DEMO_MODE || !dbOnline) return;
    fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).then((res) => {
      if (!res.ok) throw new Error();
    }).catch(() => notify('未能保存到本机，请检查服务后重试'));
  }

  useEffect(() => {
    let alive = true;
    async function loadInitial() {
      const [geo, cityJson] = await Promise.all([
        fetch(asset('china.json')).then((res) => res.json()),
        fetch(asset('cities.json')).then((res) => res.json()),
      ]);
      if (!alive) return;
      setChinaGeo(geo);
      setCities(cityJson || []);

      const res = await fetch(DEMO_MODE ? asset('data.sample.json') : '/api/records');
      if (!res.ok) throw new Error('load failed');
      const result = await res.json();
      if (!alive) return;
      if (!Array.isArray(result.records) || (!DEMO_MODE && !result.ok)) throw new Error('invalid snapshot');
      if (DEMO_MODE) setData(result.records);
      else applyDbSnapshot(result);
    }
    loadInitial().catch(() => {
      if (alive) setLoadFailed(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  const seedRecords = data || [];
  const records = useMemo(() => {
    if (DEMO_MODE) return seedRecords;
    const seen = new Set(seedRecords.map((record) => record.id));
    const merged = [...extraRecords.filter((record) => !seen.has(record.id)), ...seedRecords];
    const trashIds = new Set(trash.map((entry) => entry.record.id));
    const hiddenIds = new Set(tombstones);
    return merged
      .map((record) => {
        const located = { ...record, ...locationOverrides[record.id] };
        const mergedSources = [...new Set([
          ...(Array.isArray(located.sources) ? located.sources : []),
          located.source,
          ...(sourceMerges[record.id] || []),
        ].filter(Boolean))];
        const withSources = mergedSources.length ? { ...located, sources: mergedSources } : located;
        const analysis = contentAnalysis[record.id];
        if (!analysis) return withSources;
        const effectiveDest = analysis.manualDestination || analysis.destination;
        const nextKind = analysis.manualDestination
          ? (analysis.manualDestination === 'recipe' ? 'recipe' : 'place')
          : (effectiveDest === 'recipe' && !withSources.place ? 'recipe' : withSources.kind);
        return {
          ...withSources,
          analysis,
          kind: nextKind,
        };
      })
      .filter((record) => !trashIds.has(record.id) && !hiddenIds.has(record.id));
  }, [seedRecords, extraRecords, locationOverrides, sourceMerges, contentAnalysis, trash, tombstones]);

  const pendingRecords = useMemo(
    () => records.filter((record) => !record.city && !record.place && record.kind !== 'recipe'),
    [records],
  );

  const appliedInitialRoute = useRef(false);
  useEffect(() => {
    if (!data || appliedInitialRoute.current) return;
    appliedInitialRoute.current = true;
    const params = new URLSearchParams(window.location.search);
    const wantedProvince = params.get('province');
    const wantedCity = params.get('city');
    const wantedPage = params.get('page');
    if (wantedProvince) setProvince(wantedProvince);
    if (wantedCity) {
      setCity(wantedCity);
      setProvinceZoomed(true);
    } else if (wantedProvince) {
      setProvinceZoomed(true);
    }
    if (['map', 'saved', 'inspiration', 'recipe', 'profile'].includes(wantedPage)) setPage(wantedPage);
  }, [data]);

  const provinceCounts = useMemo(() => {
    const map = new Map();
    for (const r of records) {
      if (!r.province) continue;
      map.set(r.province, (map.get(r.province) || 0) + 1);
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [records]);

  const provinceRecords = useMemo(
    () => (province ? records.filter((r) => r.province === province) : []),
    [records, province],
  );

  const cityGroups = useMemo(() => {
    const map = new Map();
    for (const r of provinceRecords) {
      if (!r.city) continue;
      const item = map.get(r.city) || { name: r.city, count: 0, coord: r.coord };
      item.count += 1;
      if (!item.coord && r.coord) item.coord = r.coord;
      map.set(r.city, item);
    }
    return [...map.values()].sort((a, b) => b.count - a.count);
  }, [provinceRecords]);

  const cityRecords = useMemo(
    () => (city ? records.filter((r) => r.city === city) : []),
    [records, city],
  );

  const shelfRecords = city ? cityRecords : province ? provinceRecords : [];
  const shelfTitle = city ? city : province ? SHORT_PROVINCE(province) : '';

  const savedRecords = useMemo(() => {
    if (!pageFilter) return records;
    return records.filter((record) =>
      pageFilter.type === 'city' ? record.city === pageFilter.value : record.province === pageFilter.value,
    );
  }, [records, pageFilter]);

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return records.filter((r) => [r.title, r.author, r.city, r.place].join(' ').toLowerCase().includes(q));
  }, [records, query]);

  if (loadFailed) return <main className="splash" role="alert">
    <h2>{DEMO_MODE ? '样例加载失败' : '暂时无法读取本机收藏'}</h2>
    {!DEMO_MODE && <p>请重新运行启动馋念.command 或 python3 start.py 后重试。</p>}
    <button className="primary" onClick={() => window.location.reload()}>重新连接</button>
  </main>;
  if (showOnboarding) return <Onboarding onDone={completeOnboarding} />;
  if (!data || !chinaGeo) return <Splash />;

  function chooseProvince(name) {
    setQuery('');
    setHoveredCity(null);
    setProvince(name);
    setCity(null);
    setProvinceZoomed(true);
    setMapFocus(false);
  }

  function chooseCity(name) {
    setHoveredCity(null);
    const normalized = name.replace(/市$/, '');
    const cityInfo = cities.find((item) => item.name.replace(/市$/, '') === normalized);
    const target = records.find((record) => record.city === name && record.coord);
    setProvince(target?.province || cityInfo?.province || null);
    setCity(name);
    setProvinceZoomed(true);
    setMapFocus(false);
  }

  function saveUserLocation(nextLoc) {
    setUserLocation(nextLoc);
    localStorage.setItem(USER_LOCATION_KEY, JSON.stringify(nextLoc));
    postDb('/api/user-location', { userLocation: nextLoc });
    notify(`已定位到 ${nextLoc.city}`);
  }

  function clearUserLocation() {
    setUserLocation(null);
    localStorage.removeItem(USER_LOCATION_KEY);
    postDb('/api/user-location', { userLocation: null });
    notify('已清除定位');
  }

  function openRandomPick() {
    if (!records.length) {
      notify('还没有可抽取的念想');
      return;
    }
    setRandomOpen(true);
  }

  function resetMap() {
    setProvince(null);
    setProvinceZoomed(false);
    setCity(null);
    setPageFilter(null);
    setMapFocus(false);
    setMapDirty(false);
    setMapResetKey((value) => value + 1);
  }

  function scrollShelf(direction) {
    if (!shelfRef.current) return;
    shelfRef.current.scrollBy({ left: direction * 340, behavior: 'smooth' });
  }

  function openShelfAll() {
    if (!city && !province) return;
    setPageFilter({
      type: city ? 'city' : 'province',
      value: city || province,
      label: city || SHORT_PROVINCE(province),
    });
    setPage('saved');
    setSelected(null);
  }

  function changePage(next) {
    if (next === 'saved') {
      setQuery('');
      if (dbOnline) refreshFromDb();
    }
    setPage(next);
    setPageFilter(null);
    if (next !== 'map') {
      setSelected(null);
    }
  }

  function notify(message) {
    setToast({ message, id: Date.now() });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  }

  function rememberSearch(value) {
    const term = value.trim();
    if (!term) return;
    setRecentSearches((previous) => {
      const next = [term, ...previous.filter((item) => item !== term)].slice(0, 8);
      localStorage.setItem('channian-recent-searches', JSON.stringify(next));
      return next;
    });
  }

  function openSearchPage() {
    if (query.trim()) rememberSearch(query);
    setPage('search');
    setSelected(null);
  }

  async function installApp() {
    if (!installEvent) {
      notify('在浏览器菜单里选“添加到主屏幕”');
      return;
    }
    installEvent.prompt();
    await installEvent.userChoice;
    setInstallEvent(null);
  }

  function changeTheme(nextTheme) {
    setTheme(nextTheme);
    const item = THEMES.find((entry) => entry.key === nextTheme);
    notify(`主题已切换：${item?.name || nextTheme}`);
  }

  function completeOnboarding() {
    localStorage.setItem('channian-gesture-guide-v1', '1');
    setShowOnboarding(false);
  }

  function addRecord(record) {
    const incomingSource = record.source || '自动识别';
    const existsInSeed = seedRecords.some((item) => item.id === record.id);
    const existsInExtra = extraRecords.some((item) => item.id === record.id);
    postDb('/api/records', { record });
    if (existsInSeed || existsInExtra) {
      setSourceMerges((previous) => {
        const existing = previous[record.id] || [];
        const nextList = [...new Set([...existing, incomingSource])];
        const next = { ...previous, [record.id]: nextList };
        localStorage.setItem(SOURCE_MERGE_KEY, JSON.stringify(next));
        return next;
      });
      setAddOpen(false);
      notify(`已合并来源「${incomingSource}」，未重复建卡`);
      return;
    }
    setExtraRecords((previous) => {
      const next = [{ ...record, unread: true }, ...previous.filter((item) => item.id !== record.id)];
      try {
        localStorage.setItem(EXTRA_KEY, JSON.stringify(next));
      } catch {
        // 封面是 base64，localStorage 满时先保留在内存里
      }
      return next;
    });
    setAddOpen(false);
    setPage('saved');
    setPageFilter(null);
    notify('已加入念想');
  }

  async function saveAmapPoi(id, poiId) {
    const response = await fetch('/api/records/patch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, fields: { amapPoiId: poiId } }),
    });
    const result = await response.json();
    if (!response.ok || !result.ok || result.record?.amapPoiId !== poiId) {
      throw new Error('高德分店保存失败');
    }
    const update = (record) => record?.id === id ? { ...record, amapPoiId: poiId } : record;
    setData((previous) => previous?.map(update));
    setExtraRecords((previous) => previous.map(update));
    setSelected(update);
    notify('高德分店已保存');
  }

  function saveLocation(id, location) {
    setLocationOverrides((previous) => {
      const next = { ...previous, [id]: location };
      localStorage.setItem(LOCATION_KEY, JSON.stringify(next));
      return next;
    });
    postDb('/api/records/patch', { id, fields: location });
    setLocating(null);
    notify('地点已保存');
  }

  function saveLocations(ids, location) {
    setLocationOverrides((previous) => {
      const next = { ...previous };
      for (const id of ids) next[id] = location;
      localStorage.setItem(LOCATION_KEY, JSON.stringify(next));
      return next;
    });
    postDb('/api/records/batch-location', { ids, location });
    setBulkTargets([]);
    notify(`已给 ${ids.length} 条念想选好地点`);
  }

  function moveToTrash(items) {
    if (!items.length) return;
    postDb('/api/records/trash', { action: 'trash', ids: items.map((r) => r.id) });
    setTrash((previous) => {
      const existing = new Set(previous.map((entry) => entry.record.id));
      const additions = items
        .filter((record) => !existing.has(record.id))
        .map((record) => ({ record, deletedAt: new Date().toISOString() }));
      const next = [...additions, ...previous];
      localStorage.setItem(TRASH_KEY, JSON.stringify(next));
      return next;
    });
    notify(`${items.length} 条已移入回收站`);
  }

  function restoreFromTrash(id) {
    postDb('/api/records/trash', { action: 'restore', ids: [id] });
    setTrash((previous) => {
      const next = previous.filter((entry) => entry.record.id !== id);
      localStorage.setItem(TRASH_KEY, JSON.stringify(next));
      return next;
    });
    notify('已恢复');
  }

  function purgeFromTrash(id) {
    postDb('/api/records/trash', { action: 'purge', ids: [id] });
    setTrash((previous) => {
      const next = previous.filter((entry) => entry.record.id !== id);
      localStorage.setItem(TRASH_KEY, JSON.stringify(next));
      return next;
    });
    setTombstones((previous) => {
      const next = [...new Set([...previous, id])];
      localStorage.setItem(TOMBSTONE_KEY, JSON.stringify(next));
      return next;
    });
    setExtraRecords((previous) => {
      const next = previous.filter((record) => record.id !== id);
      localStorage.setItem(EXTRA_KEY, JSON.stringify(next));
      return next;
    });
    notify('已彻底删除');
  }

  function emptyTrash() {
    if (!trash.length) return;
    postDb('/api/records/trash', { action: 'empty', ids: [] });
    const ids = trash.map((entry) => entry.record.id);
    setTrash([]);
    localStorage.setItem(TRASH_KEY, '[]');
    setTombstones((previous) => {
      const next = [...new Set([...previous, ...ids])];
      localStorage.setItem(TOMBSTONE_KEY, JSON.stringify(next));
      return next;
    });
    setExtraRecords((previous) => {
      const next = previous.filter((record) => !ids.includes(record.id));
      localStorage.setItem(EXTRA_KEY, JSON.stringify(next));
      return next;
    });
    notify('回收站已清空');
  }

  async function analyzeRecipe(record, recipeText = record.title) {
    let recipe = DEMO_MODE ? RECIPE_STEPS[record.id] : recipeCache[record.id];
    if (DEMO_MODE && !recipe) return;
    if (!recipe) {
      try {
        const result = await modelRequest('/api/recipe', { recipeText });
        recipe = { ingredients: result.ingredients, steps: result.steps, tips: result.tips, note: result.note };
        const next = { ...recipeCache, [record.id]: recipe };
        localStorage.setItem('channian-recipe-cache-v1', JSON.stringify(next));
        setRecipeCache(next);
        postDb('/api/records/patch', { id: record.id, fields: { recipe } });
      } catch (error) {
        notify(error.message || '菜谱原文不足，可在内容分析中补充食材和步骤。');
        return;
      }
    }
    setSelected(null);
    setRecipeView({ record, recipe });
  }

  function saveContentAnalysis(recordId, nextAnalysis, extraFields = {}) {
    setContentAnalysis((previous) => {
      const next = { ...previous, [recordId]: nextAnalysis };
      localStorage.setItem(CONTENT_ANALYSIS_KEY, JSON.stringify(next));
      return next;
    });
    postDb('/api/records/patch', { id: recordId, fields: { analysis: nextAnalysis, ...extraFields } });
    setSelected((current) => {
      if (current?.id !== recordId) return current;
      const effectiveDest = nextAnalysis.manualDestination || nextAnalysis.destination;
      const nextKind = nextAnalysis.manualDestination
        ? (nextAnalysis.manualDestination === 'recipe' ? 'recipe' : 'place')
        : (effectiveDest === 'recipe' && !current.place ? 'recipe' : current.kind);
      return {
        ...current,
        analysis: nextAnalysis,
        kind: nextKind,
      };
    });
  }

  async function analyzeContent(record, file, transcript) {
    const prevManual = contentAnalysis[record.id]?.manualDestination || undefined;
    let result;
    if (!file?.size && /(?:食材|配料|材料)\s*[:：]/.test(transcript) && /(?:步骤|做法)\s*[:：]/.test(transcript)) {
      await analyzeRecipe(record, transcript);
      return;
    }
    if (file?.size) {
      const frames = await extractFrames(file);
      const recipe = await modelRequest('/api/recipe', { frames, transcript });
      const savedRecipe = {
        ...recipe,
        note: '根据视频画面和所填字幕整理',
      };
      const nextRecipes = {
        ...recipeCache,
        [record.id]: savedRecipe,
      };
      localStorage.setItem('channian-recipe-cache-v1', JSON.stringify(nextRecipes));
      setRecipeCache(nextRecipes);
      result = {
        destination: recipe.classificationError ? 'pending' : 'recipe',
        category: recipe.category || '',
        tags: recipe.tags || [],
        reason: recipe.category || '已从视频提取做菜步骤',
        classificationError: recipe.classificationError || '',
        mode: 'video',
        updatedAt: new Date().toISOString(),
        ...(prevManual ? { manualDestination: prevManual } : {}),
      };
      saveContentAnalysis(record.id, result, { recipe: savedRecipe });
      notify(result.classificationError ? '菜谱已保留，分类失败可单独重试' : '内容整理完成');
      return;
    } else {
      const classified = await modelRequest('/api/classify', {
        title: record.title,
        description: transcript,
        source: record.source,
        sources: record.sources,
        place: record.place,
        city: record.city,
      });
      result = {
        destination: classified.destination,
        category: classified.category || '',
        tags: classified.tags || [],
        reason: classified.reason || '',
        classificationError: '',
        mode: 'text',
        updatedAt: new Date().toISOString(),
        ...(prevManual ? { manualDestination: prevManual } : {}),
      };
    }
    saveContentAnalysis(record.id, result);
    notify(result.classificationError ? '菜谱已保留，分类失败可单独重试' : '内容整理完成');
  }

  async function retryClassify(record) {
    const existing = contentAnalysis[record.id] || {};
    const cached = recipeCache[record.id] || null;
    const classified = await modelRequest('/api/classify', {
      title: record.title,
      source: record.source,
      sources: record.sources,
      place: record.place,
      city: record.city,
      recipe: cached ? {
        title: cached.title || record.title,
        ingredients: cached.ingredients || [],
        steps: cached.steps || [],
        tips: cached.tips || [],
      } : undefined,
    });
    const nextAnalysis = {
      ...existing,
      destination: classified.destination,
      category: classified.category || existing.category || '',
      tags: classified.tags || [],
      reason: classified.reason || existing.reason || '',
      classificationError: '',
      updatedAt: new Date().toISOString(),
    };
    saveContentAnalysis(record.id, nextAnalysis);
    if (cached) {
      const nextRecipes = {
        ...recipeCache,
        [record.id]: {
          ...cached,
          category: classified.category || cached.category || '',
          tags: classified.tags || cached.tags || [],
          classificationError: '',
        },
      };
      localStorage.setItem('channian-recipe-cache-v1', JSON.stringify(nextRecipes));
      setRecipeCache(nextRecipes);
    }
    notify('分类重试成功，未重复分析视频');
  }

  function setRecordDestination(record, destination) {
    const existing = contentAnalysis[record.id] || {};
    const nextAnalysis = {
      ...existing,
      manualDestination: destination,
      updatedAt: new Date().toISOString(),
    };
    saveContentAnalysis(record.id, nextAnalysis);
    notify('已保存手动去向');
  }

  async function batchClassify(items) {
    if (!items.length || batchStatus) return;
    let done = 0;
    let failed = 0;
    let lastError = '';
    setBatchStatus({ total: items.length, done: 0, failed: 0 });
    for (const record of items) {
      try {
        const prevManual = contentAnalysis[record.id]?.manualDestination || undefined;
        const classified = await modelRequest('/api/classify', {
          title: record.title,
          source: record.source,
          sources: record.sources,
          place: record.place,
          city: record.city,
        });
        saveContentAnalysis(record.id, {
          destination: classified.destination,
          category: classified.category || '',
          tags: classified.tags || [],
          reason: classified.reason || '',
          classificationError: '',
          mode: 'text',
          updatedAt: new Date().toISOString(),
          ...(prevManual ? { manualDestination: prevManual } : {}),
        });
      } catch (err) {
        failed += 1;
        lastError = err?.message || '分类失败';
        const existing = contentAnalysis[record.id] || {};
        saveContentAnalysis(record.id, {
          ...existing,
          destination: existing.destination || 'pending',
          classificationError: lastError,
          updatedAt: new Date().toISOString(),
        });
        if (lastError.includes('密钥')) {
          done += 1;
          setBatchStatus({ total: items.length, done, failed });
          break;
        }
      }
      done += 1;
      setBatchStatus({ total: items.length, done, failed });
    }
    setBatchStatus(null);
    if (failed) {
      notify(`批量分类完成：成功 ${done - failed} 条，失败 ${failed} 条（${lastError}）`);
    } else {
      notify(`已完成 ${done} 条内容的 DeepSeek 分类`);
    }
  }

  return (
    <div className="app">
      <div className="aurora" aria-hidden="true">
        <span className="aurora-a" />
        <span className="aurora-b" />
        <span className="aurora-c" />
      </div>

      <>
        {page === 'map' ? (
          <main className={`map-page ${mapFocus ? 'focus-mode' : ''}`}>
            <div className="map-stage">
              <MapChart
                records={records}
                chinaGeo={chinaGeo}
                cities={cities}
                resetKey={mapResetKey}
                province={province}
                provinceZoomed={provinceZoomed}
                city={city}
                userLocation={userLocation}
                onProvince={chooseProvince}
                onCity={chooseCity}
                onCityHover={setHoveredCity}
                onBlankTap={() => setMapFocus((value) => !value)}
                onViewChange={setMapDirty}
                isMobile={isMobile}
                theme={theme}
              />
              {province || city || mapDirty ? (
                <button
                  className={`map-reset-fab glass ${
                    shelfRecords.length && (!isMobile || city)
                      ? 'has-shelf'
                      : isMobile && province && provinceZoomed && !city
                        ? 'has-city-sheet'
                        : ''
                  }`}
                  onClick={resetMap}
                  aria-label="归位到全国"
                >
                  <LocateFixed size={15} />
                  归位
                </button>
              ) : null}
            </div>

            <header className="topbar">
              <button className="brand glass" onClick={resetMap}>
                <span>
                  馋念
                  <small>{DEMO_MODE ? records.length + ' 条样例' : '城市觅食地图'}</small>
                </span>
              </button>

              <div className="breadcrumb glass">
                {isMobile ? (
                  city ? (
                    <button onClick={() => setCity(null)} className="current">
                      ‹ {city}
                    </button>
                  ) : province ? (
                    <button onClick={resetMap} className="current">
                      ‹ {SHORT_PROVINCE(province)}
                    </button>
                  ) : (
                    <button onClick={resetMap} className="current">
                      全国
                    </button>
                  )
                ) : (
                  <>
                    <button onClick={resetMap} className={!province ? 'current' : ''}>
                      全国
                    </button>
                    {province ? (
                      <>
                        <ChevronRight size={13} />
                        <button onClick={() => setCity(null)} className={!city ? 'current' : ''}>
                          {SHORT_PROVINCE(province)}
                        </button>
                      </>
                    ) : null}
                    {city ? (
                      <>
                        <ChevronRight size={13} />
                        <span className="current">{city}</span>
                      </>
                    ) : null}
                  </>
                )}
              </div>

              <div className="topbar-actions">
                <div className="topbar-search">
                  <SearchBox value={query} onChange={setQuery} placeholder="搜一条念想（/）" inputRef={mapSearchRef} />
                </div>
                <button
                  className={`map-tool loc-pill glass ${userLocation?.city ? 'active' : ''}`}
                  onClick={() => { setMapMenuOpen(false); setUserLocOpen(true); }}
                  title={userLocation?.city ? `当前定位：${userLocation.city}（点击切换）` : '设置我的定位'}
                  aria-label="我的定位"
                >
                  <LocateFixed size={15} />
                  <span>{userLocation?.city || '定位'}</span>
                </button>
                <button
                  type="button"
                  className={`map-tool hide-pill map-eye-pill glass ${mapFocus ? 'active focus-restore-pill' : ''}`}
                  onClick={() => { setMapMenuOpen(false); setMapFocus((value) => !value); }}
                  title={mapFocus ? '显示地图菜单与工具栏' : '隐藏周围界面，纯净看图'}
                  aria-label={mapFocus ? '显示界面' : '隐藏界面'}
                >
                  {mapFocus ? <Eye size={15} /> : <EyeOff size={15} />}
                  <span>{mapFocus ? '显示界面' : '隐藏'}</span>
                </button>
                {!mapFocus ? (
                  <div className="map-menu-wrap" ref={mapMenuRef}>
                    <button
                      type="button"
                      className={`map-tool menu-pill glass ${mapMenuOpen ? 'open' : ''}`}
                      onClick={() => setMapMenuOpen((value) => !value)}
                      aria-expanded={mapMenuOpen}
                      aria-haspopup="menu"
                      aria-label="展开地图菜单"
                    >
                      {mapMenuOpen ? <X size={15} /> : <Menu size={15} />}
                      <span>菜单</span>
                    </button>
                    {mapMenuOpen ? (
                      <div className="map-menu-popover glass-strong" role="menu" aria-label="地图常用功能">
                        {!DEMO_MODE ? (
                          <button
                            type="button"
                            className="map-menu-item primary-item"
                            role="menuitem"
                            onClick={() => { setMapMenuOpen(false); setAddOpen(true); }}
                          >
                            <span className="map-menu-icon"><Plus size={16} /></span>
                            <span className="map-menu-copy">
                              <strong>收进馋念</strong>
                              <small>粘贴链接或口令入库</small>
                            </span>
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="map-menu-item"
                          role="menuitem"
                          onClick={() => { setMapMenuOpen(false); openRandomPick(); }}
                        >
                          <span className="map-menu-icon"><Dices size={16} /></span>
                          <span className="map-menu-copy">
                            <strong>随机美食</strong>
                            <small>今天吃什么 · 优先抽同城</small>
                          </span>
                        </button>
                        <div className="map-menu-divider" role="separator" />
                        <button
                          type="button"
                          className="map-menu-item"
                          role="menuitem"
                          onClick={() => { setMapMenuOpen(false); setShowOnboarding(true); }}
                        >
                          <span className="map-menu-icon"><CircleHelp size={16} /></span>
                          <span className="map-menu-copy">
                            <strong>操作说明</strong>
                            <small>地图缩放、拖拽与点击提示</small>
                          </span>
                        </button>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </header>

            {query ? (
              <section className="search-panel glass">
                <div className="panel-head">
                  <div>
                    <p className="eyebrow">搜索</p>
                    <h3>{searchResults.length} 条结果</h3>
                  </div>
                  <button className="icon-button" onClick={() => setQuery('')} aria-label="清空">
                    ×
                  </button>
                </div>
                <div className="search-list">
                  {searchResults.slice(0, 8).map((record) => (
                    <button key={record.id} className="search-row" onClick={() => { rememberSearch(query); setSelected(record); }}>
                      <span className="search-thumb">
                        {record.cover ? <img src={record.cover} alt="" loading="lazy" /> : '🍜'}
                      </span>
                      <span>
                        <strong>{parseTitle(record.title).headline}</strong>
                        <small>
                          {record.city || '地点待定'} · {record.author || '作者待补'}
                        </small>
                      </span>
                    </button>
                  ))}
                  {!searchResults.length ? <p className="muted">没有找到，换个词试试。</p> : null}
                </div>
                {searchResults.length ? (
                  <button className="search-more ghost small" onClick={openSearchPage}>
                    查看全部 {searchResults.length} 条 <ArrowUpRight size={13} />
                  </button>
                ) : null}
              </section>
            ) : null}

            {!isMobile && province ? (
              <aside className="side-panel glass">
                <button className="back-line" onClick={resetMap}>
                  <ArrowLeft size={13} /> 全国
                </button>
                <p className="eyebrow">
                  <MapPin size={13} /> 省份
                </p>
                <h2>{SHORT_PROVINCE(province)}</h2>
                <p className="muted">
                  {provinceRecords.length} 个念想 · {cityGroups.length} 个城市
                </p>
                <div className="city-list">
                  {cityGroups.map((item) => (
                    <button
                      key={item.name}
                      className={`city-pill ${city === item.name ? 'active' : ''}`}
                      onClick={() => chooseCity(item.name)}
                    >
                      <span>{item.name}</span>
                      <b>{item.count}</b>
                    </button>
                  ))}
                </div>
                {!cityGroups.length ? <p className="muted">这个省还没有城市线索，直接看下方封面。</p> : null}
              </aside>
            ) : null}

            {isMobile && province && provinceZoomed && !city ? (
              <section className="mobile-city-sheet glass">
                <p className="eyebrow">
                  <MapPin size={13} /> {SHORT_PROVINCE(province)} · 选城市
                </p>
                <div className="city-list">
                  {cityGroups.map((item) => (
                    <button
                      key={item.name}
                      className={`city-pill ${city === item.name ? 'active' : ''}`}
                      onClick={() => chooseCity(item.name)}
                    >
                      <span>{item.name}</span>
                      <b>{item.count}</b>
                    </button>
                  ))}
                </div>
              </section>
            ) : null}

            {shelfRecords.length && (!isMobile || city) ? (
              <section className="shelf glass">
                <div className="shelf-head">
                  <div>
                    <p className="eyebrow">{city ? '城市' : '省份'} · {shelfTitle}</p>
                    <h3>
                      {shelfRecords.length} 个念想 <small>左右滑动看全部</small>
                    </h3>
                  </div>
                  <div className="shelf-actions">
                    {!isMobile ? (
                      <>
                        <button className="arrow" onClick={() => scrollShelf(-1)} aria-label="向左">
                          ‹
                        </button>
                        <button className="arrow" onClick={() => scrollShelf(1)} aria-label="向右">
                          ›
                        </button>
                      </>
                    ) : null}
                    <button className="ghost small" onClick={openShelfAll}>
                      看全部 <ArrowUpRight size={14} />
                    </button>
                  </div>
                </div>
                <div className="shelf-row" ref={shelfRef}>
                  {shelfRecords.map((record, index) => (
                    <TiltCard key={record.id} record={record} onOpen={setSelected} index={index} />
                  ))}
                </div>
              </section>
            ) : null}

            {!isMobile && hoveredCity ? (() => {
              const previews = records.filter((r) => r.city === hoveredCity.name);
              const thumbs = previews.filter((r) => r.cover).slice(0, 3);
              const lead = previews[0] ? parseTitle(previews[0].title).headline : '';
              const left = Math.min(window.innerWidth - 260, Math.max(18, hoveredCity.x + 18));
              const top = Math.min(window.innerHeight - 170, Math.max(82, hoveredCity.y - 24));
              return (
                <aside className="city-hover-card glass-strong" style={{ left, top }} aria-hidden="true">
                  <div className="city-hover-head">
                    <strong>{hoveredCity.name}</strong>
                    <span>{previews.length || hoveredCity.count} 条念想</span>
                  </div>
                  {thumbs.length ? (
                    <div className="city-hover-thumbs">
                      {thumbs.map((item) => (
                        <img key={item.id} src={item.cover} alt="" />
                      ))}
                    </div>
                  ) : null}
                  {lead ? <p>{lead}</p> : null}
                </aside>
              );
            })() : null}

            {!DEMO_MODE && !hintDismissed && !records.length && !province && !city && !mapFocus && !query && !mapMenuOpen ? (
              <FirstImport onDismiss={dismissHint} onStart={() => setAddOpen('favorites')} />
            ) : !province && !city && !mapDirty ? (
              <p className="map-hint glass">
                <Compass size={13} /> 拖动缩放 · 点城市看美食
                <span className="heat-scale"><em>少</em><i /><em>多</em></span>
              </p>
            ) : null}
          </main>
        ) : page === 'search' ? (
          <div key="search" className="page-enter">
            <SearchPage
              query={query}
              setQuery={setQuery}
              records={records}
              recent={recentSearches}
              onRemember={rememberSearch}
              onOpen={setSelected}
              onBack={() => setPage('map')}
            />
          </div>
        ) : page === 'trash' ? (
          <div key="trash" className="page-enter">
            <TrashPage
              trash={trash}
              onBack={() => setPage('profile')}
              onRestore={restoreFromTrash}
              onPurge={purgeFromTrash}
              onEmpty={emptyTrash}
            />
          </div>
        ) : page === 'profile' ? (
          <div key="profile" className="page-enter">
            <ProfilePage
              records={records}
              onOpen={setSelected}
              onConnect={() => setAddOpen('favorites')}
              theme={theme}
              onTheme={changeTheme}
              online={online}
              dbOnline={dbOnline}
              onInstall={installApp}
              trashCount={trash.length}
              onOpenTrash={() => setPage('trash')}
              userLocation={userLocation}
              onOpenUserLocation={() => setUserLocOpen(true)}
            />
          </div>
        ) : (
          <div key={page} className="page-enter">
            <CollectionPage
              onDismissHint={hintDismissed ? null : dismissHint}
              key={collectionRevision}
              page={page}
              records={
                page === 'recipe'
                  ? records.filter((r) => {
                    const dest = r.analysis?.manualDestination || r.analysis?.destination;
                    if (dest) return dest === 'recipe';
                    return r.kind === 'recipe';
                  })
                  : page === 'inspiration'
                    ? records.filter((r) => {
                      const dest = r.analysis?.manualDestination || r.analysis?.destination;
                      if (dest === 'inspiration') return true;
                      if (dest === 'recipe' || dest === 'place' || dest === 'pending') return false;
                      return r.kind !== 'recipe' && !r.place;
                    })
                    : savedRecords
              }
              query={query}
              setQuery={setQuery}
              onOpen={setSelected}
              filterLabel={page === 'saved' ? pageFilter?.label : null}
              onClearFilter={() => setPageFilter(null)}
              onAdd={DEMO_MODE ? null : () => setAddOpen(true)}
              pendingRecords={page === 'inspiration' ? pendingRecords : []}
              onLocate={setLocating}
              onBulkLocate={setBulkTargets}
              onBulkDelete={moveToTrash}
              onBatchClassify={DEMO_MODE ? null : batchClassify}
              batchStatus={batchStatus}
              userLocation={userLocation}
            />
          </div>
        )}
      </>

      <Dock page={page} onChange={changePage} badges={{ inspiration: pendingRecords.length }} />

      <AnimatePresence>
        {selected ? (
          <DetailSheet
            key={selected.id}
            record={selected}
            onClose={() => setSelected(null)}
            onRelocate={DEMO_MODE ? null : () => { setLocating(selected); setSelected(null); }}
            onSaveAmapPoi={dbOnline && !DEMO_MODE ? saveAmapPoi : null}
            onAnalyzeRecipe={DEMO_MODE && !RECIPE_STEPS[selected.id] ? null : analyzeRecipe}
            onAnalyzeContent={DEMO_MODE ? null : analyzeContent}
            onRetryClassify={DEMO_MODE ? null : retryClassify}
            onSetDestination={DEMO_MODE ? null : setRecordDestination}
            recipeCached={Boolean(RECIPE_STEPS[selected.id] || recipeCache[selected.id])}
            cachedRecipe={recipeCache[selected.id] || null}
          />
        ) : null}
      </AnimatePresence>
      <AnimatePresence>
        {addOpen ? (
          <AddLinkModal
            initialMode="favorites"
            onBusy={(value) => { importBusy.current = value; }}
            onView={() => {
              setAddOpen(false);
              setCollectionRevision((value) => value + 1);
              changePage('saved');
            }}
            existingIds={new Set(records.map((record) => record.id))}
            onClose={() => { setAddOpen(false); if (dbOnline) refreshFromDb(); }}
            onImported={showImported}
            onAdd={addRecord}
            onBatchDone={async (summary) => {
              await refreshFromDb();
              notify(summary);
            }}
          />
        ) : null}
      </AnimatePresence>
      <AnimatePresence>
        {locating ? (
          <LocationPicker
            record={locating}
            cities={cities}
            chinaGeo={chinaGeo}
            theme={theme}
            isMobile={isMobile}
            onClose={() => setLocating(null)}
            onSave={(location) => saveLocation(locating.id, location)}
          />
        ) : null}
      </AnimatePresence>
      <AnimatePresence>
        {bulkTargets.length ? (
          <LocationPicker
            record={{ title: `为 ${bulkTargets.length} 条念想选地点` }}
            cities={cities}
            chinaGeo={chinaGeo}
            theme={theme}
            isMobile={isMobile}
            onClose={() => setBulkTargets([])}
            onSave={(location) => saveLocations(bulkTargets.map((record) => record.id), location)}
          />
        ) : null}
      </AnimatePresence>
      <AnimatePresence>
        {randomOpen ? (
          <RandomPickSheet
            records={records}
            userLocation={userLocation}
            mapCity={city}
            mapProvince={province}
            onOpenLocation={() => setUserLocOpen(true)}
            onGoMapCity={page === 'map' ? chooseCity : null}
            onOpenRecord={setSelected}
            onClose={() => setRandomOpen(false)}
          />
        ) : null}
      </AnimatePresence>
      <AnimatePresence>
        {userLocOpen ? (
          <UserLocationSheet
            cities={cities}
            records={records}
            userLocation={userLocation}
            onSave={saveUserLocation}
            onClear={clearUserLocation}
            onFocusCity={(cityName) => { setPage('map'); chooseCity(cityName); }}
            onClose={() => setUserLocOpen(false)}
          />
        ) : null}
      </AnimatePresence>
      <AnimatePresence>
        {recipeView ? (
          <RecipeSheet
            record={recipeView.record}
            recipe={recipeView.recipe}
            onClose={() => setRecipeView(null)}
          />
        ) : null}
      </AnimatePresence>
      <AnimatePresence>
        {toast ? <Toast key={toast.id} message={toast.message} onClose={() => setToast(null)} /> : null}
      </AnimatePresence>
    </div>
  );
}

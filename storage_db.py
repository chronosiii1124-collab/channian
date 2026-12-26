import json
import os
import re
import sqlite3
import threading
import time
from datetime import datetime, timezone

from runtime_paths import DATA

DEFAULT_DB_PATH = DATA / 'channian.db'


def now_iso():
    return datetime.now(timezone.utc).astimezone().isoformat(timespec='seconds')


def _json_dumps(value):
    return json.dumps(value, ensure_ascii=False) if value is not None else None


def _json_loads(raw, fallback=None):
    if not raw:
        return fallback
    try:
        return json.loads(raw)
    except Exception:
        return fallback


def _dedupe_sources(items):
    out = []
    for item in items or []:
        if isinstance(item, str):
            val = item.strip()
            if val and val not in out:
                out.append(val[:40])
    return out


class ChannianStore:
    def __init__(self, db_path=DEFAULT_DB_PATH):
        self.db_path = db_path
        os.makedirs(os.path.dirname(os.path.abspath(db_path)), mode=0o700, exist_ok=True)
        self.lock = threading.Lock()
        self._init_db()

    def _connect(self):
        conn = sqlite3.connect(self.db_path, timeout=15)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_db(self):
        with self.lock:
            conn = self._connect()
            try:
                conn.execute('PRAGMA journal_mode=WAL')
                conn.execute('BEGIN IMMEDIATE')
                conn.execute('''
                    CREATE TABLE IF NOT EXISTS records (
                        id TEXT PRIMARY KEY,
                        title TEXT NOT NULL DEFAULT '',
                        author TEXT NOT NULL DEFAULT '',
                        url TEXT NOT NULL DEFAULT '',
                        cover TEXT NOT NULL DEFAULT '',
                        city TEXT NOT NULL DEFAULT '',
                        province TEXT NOT NULL DEFAULT '',
                        coord_json TEXT,
                        kind TEXT NOT NULL DEFAULT 'place',
                        source TEXT NOT NULL DEFAULT '收藏',
                        sources_json TEXT,
                        place TEXT NOT NULL DEFAULT '',
                        date TEXT NOT NULL DEFAULT '',
                        analysis_json TEXT,
                        recipe_json TEXT,
                        trashed_at TEXT,
                        tombstoned INTEGER NOT NULL DEFAULT 0,
                        created_at TEXT NOT NULL,
                        updated_at TEXT NOT NULL
                    )
                ''')
                if not any(column['name'] == 'unread' for column in conn.execute('PRAGMA table_info(records)')):
                    conn.execute('ALTER TABLE records ADD COLUMN unread INTEGER NOT NULL DEFAULT 0')
                    conn.execute('ALTER TABLE records ADD COLUMN added_order INTEGER NOT NULL DEFAULT 0')
                if not any(column['name'] == 'amap_poi_id' for column in conn.execute('PRAGMA table_info(records)')):
                    conn.execute('ALTER TABLE records ADD COLUMN amap_poi_id TEXT')
                conn.execute('''
                    CREATE TABLE IF NOT EXISTS settings (
                        key TEXT PRIMARY KEY,
                        value_json TEXT,
                        updated_at TEXT NOT NULL
                    )
                ''')
                conn.commit()
            finally:
                conn.close()

    def _row_to_record(self, row):
        sources = _dedupe_sources(_json_loads(row['sources_json'], []) or [row['source']])
        analysis = _json_loads(row['analysis_json'], None)
        rec = {
            'id': row['id'],
            'title': row['title'],
            'author': row['author'],
            'url': row['url'],
            'cover': row['cover'],
            'city': row['city'],
            'province': row['province'],
            'coord': _json_loads(row['coord_json'], None),
            'kind': row['kind'],
            'source': row['source'] or (sources[0] if sources else '收藏'),
            'sources': sources,
            'place': row['place'],
            'date': row['date'],
            'unread': bool(row['unread']),
        }
        if analysis:
            rec['analysis'] = analysis
        if row['amap_poi_id']:
            rec['amapPoiId'] = row['amap_poi_id']
        return rec

    def get_snapshot(self):
        with self.lock:
            conn = self._connect()
            try:
                rows = conn.execute(
                    'SELECT * FROM records WHERE tombstoned = 0 ORDER BY added_order DESC, rowid ASC'
                ).fetchall()
                records = []
                trash = []
                recipes = {}
                for row in rows:
                    rec = self._row_to_record(row)
                    recipe = _json_loads(row['recipe_json'], None)
                    if recipe:
                        recipes[row['id']] = recipe
                    if row['trashed_at']:
                        trash.append({'record': rec, 'deletedAt': row['trashed_at']})
                    else:
                        records.append(rec)
                user_loc_row = conn.execute(
                    "SELECT value_json FROM settings WHERE key='user_location'"
                ).fetchone()
                user_location = _json_loads(user_loc_row['value_json'], None) if user_loc_row else None
                return {
                    'records': records,
                    'trash': trash,
                    'recipes': recipes,
                    'userLocation': user_location,
                    'dbPath': os.path.basename(self.db_path),
                }
            finally:
                conn.close()

    def get_existing_ids(self):
        with self.lock:
            conn = self._connect()
            try:
                rows = conn.execute('SELECT id, title, url, sources_json, source FROM records WHERE tombstoned = 0').fetchall()
                return {
                    row['id']: {
                        'id': row['id'],
                        'title': row['title'],
                        'url': row['url'],
                        'sources': _dedupe_sources(_json_loads(row['sources_json'], []) or [row['source']]),
                    }
                    for row in rows
                }
            finally:
                conn.close()

    def contains_record(self, rid):
        conn = self._connect()
        try:
            return conn.execute('SELECT 1 FROM records WHERE id=?', (rid,)).fetchone() is not None
        finally:
            conn.close()

    def imported_sources(self, ids):
        """Return sources for a page of IDs. Deleted IDs remain present with no sources."""
        if not ids:
            return {}
        placeholders = ','.join('?' for _ in ids)
        conn = self._connect()
        try:
            rows = conn.execute(
                f'SELECT id, source, sources_json, trashed_at, tombstoned FROM records WHERE id IN ({placeholders})', ids
            )
            return {
                row['id']: [] if row['trashed_at'] or row['tombstoned']
                else _dedupe_sources(_json_loads(row['sources_json'], []) or [row['source']])
                for row in rows
            }
        finally:
            conn.close()

    def upsert_record(self, rec, *, skip_existing=False):
        saved, outcome = self._write_record(rec, skip_existing=skip_existing)
        return saved, outcome != 'added'

    def import_record(self, rec):
        """Explicit imports can merge a new source, but never undo a user's deletion."""
        return self._write_record(rec, import_only=True)

    def _write_record(self, rec, *, skip_existing=False, import_only=False):
        rid = str(rec.get('id') or '').strip()
        if not rid:
            rid = f'item-{int(time.time() * 1000)}'
        incoming_sources = _dedupe_sources([rec.get('source'), *(rec.get('sources') or [])]) or ['自动识别']
        ts = now_iso()
        with self.lock:
            conn = self._connect()
            try:
                conn.execute('BEGIN IMMEDIATE')
                existing = conn.execute('SELECT * FROM records WHERE id = ?', (rid,)).fetchone()
                if existing and skip_existing:
                    return None, 'existing'
                if existing and import_only and (existing['tombstoned'] or existing['trashed_at']):
                    return None, 'deleted'
                if existing and not existing['tombstoned']:
                    old_sources = _dedupe_sources(_json_loads(existing['sources_json'], []) or [existing['source']])
                    merged_sources = _dedupe_sources(old_sources + incoming_sources)
                    if import_only and old_sources == merged_sources:
                        return self._row_to_record(existing), 'existing'
                    title = existing['title'] or str(rec.get('title') or '')
                    author = existing['author']
                    if import_only and '抖音收藏' in incoming_sources:
                        # A pasted chat link may have only a placeholder instead of the actual title.
                        if title in ('抖音分享', '无标题作品') and rec.get('title') not in (None, '', '无标题作品'):
                            title = rec['title']
                        author = author or str(rec.get('author') or '')[:120]
                    cover = existing['cover'] or str(rec.get('cover') or '')
                    city = existing['city'] or str(rec.get('city') or '')
                    province = existing['province'] or str(rec.get('province') or '')
                    coord_json = existing['coord_json'] or _json_dumps(rec.get('coord'))
                    place = existing['place'] or str(rec.get('place') or '')
                    url = existing['url'] or str(rec.get('url') or '')
                    conn.execute('''
                        UPDATE records
                        SET title=?, author=?, cover=?, city=?, province=?, coord_json=?, place=?, url=?,
                            sources_json=?, trashed_at=NULL, updated_at=?
                        WHERE id=?
                    ''', (title, author, cover, city, province, coord_json, place, url, _json_dumps(merged_sources), ts, rid))
                    conn.commit()
                    row = conn.execute('SELECT * FROM records WHERE id = ?', (rid,)).fetchone()
                    return self._row_to_record(row), 'merged'

                amap_poi_id = str(rec.get('amapPoiId') or '').strip().upper()
                if not re.fullmatch(r'[A-Z0-9]{10}', amap_poi_id):
                    amap_poi_id = None
                conn.execute('''
                    INSERT OR REPLACE INTO records (
                        id, title, author, url, cover, city, province, coord_json,
                        kind, source, sources_json, place, date,
                        analysis_json, recipe_json, amap_poi_id, trashed_at, tombstoned,
                        created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, ?, ?)
                ''', (
                    rid,
                    str(rec.get('title') or '新念想')[:500],
                    str(rec.get('author') or '')[:120],
                    str(rec.get('url') or '')[:1000],
                    str(rec.get('cover') or '')[:200000],
                    str(rec.get('city') or '')[:60],
                    str(rec.get('province') or '')[:60],
                    _json_dumps(rec.get('coord')),
                    str(rec.get('kind') or 'place')[:20],
                    incoming_sources[0],
                    _json_dumps(incoming_sources),
                    str(rec.get('place') or '')[:300],
                    str(rec.get('date') or ts[:10])[:20],
                    _json_dumps(rec.get('analysis')),
                    _json_dumps(rec.get('recipe')),
                    amap_poi_id,
                    ts,
                    ts,
                ))
                conn.execute('UPDATE records SET unread=1, added_order=rowid WHERE id=?', (rid,))
                conn.commit()
                row = conn.execute('SELECT * FROM records WHERE id = ?', (rid,)).fetchone()
                return self._row_to_record(row), 'added'
            finally:
                conn.close()

    def patch_record(self, rid, fields):
        ts = now_iso()
        with self.lock:
            conn = self._connect()
            try:
                row = conn.execute('SELECT * FROM records WHERE id = ?', (rid,)).fetchone()
                if not row:
                    raise KeyError('记录不存在')
                updates = []
                params = []
                if fields.get('unread') is False:
                    updates.append('unread=0')
                if 'city' in fields:
                    updates.append('city=?')
                    params.append(str(fields.get('city') or '')[:60])
                if 'province' in fields:
                    updates.append('province=?')
                    params.append(str(fields.get('province') or '')[:60])
                if 'place' in fields:
                    updates.append('place=?')
                    params.append(str(fields.get('place') or '')[:300])
                if 'coord' in fields:
                    updates.append('coord_json=?')
                    params.append(_json_dumps(fields.get('coord')))
                if 'amapPoiId' in fields:
                    poi_id = fields['amapPoiId']
                    if not isinstance(poi_id, str) or not re.fullmatch(r'[A-Za-z0-9]{10}', poi_id):
                        raise ValueError('高德地点 ID 格式无效')
                    updates.append('amap_poi_id=?')
                    params.append(poi_id.upper())
                if 'kind' in fields:
                    updates.append('kind=?')
                    params.append(str(fields.get('kind') or 'place')[:20])
                if 'analysis' in fields:
                    updates.append('analysis_json=?')
                    params.append(_json_dumps(fields.get('analysis')))
                if 'recipe' in fields:
                    updates.append('recipe_json=?')
                    params.append(_json_dumps(fields.get('recipe')))
                if 'sources' in fields:
                    clean_s = _dedupe_sources(fields.get('sources'))
                    updates.append('sources_json=?')
                    params.append(_json_dumps(clean_s))
                if updates:
                    updates.append('updated_at=?')
                    params.append(ts)
                    params.append(rid)
                    conn.execute(f"UPDATE records SET {', '.join(updates)} WHERE id=?", params)
                    conn.commit()
                updated = conn.execute('SELECT * FROM records WHERE id = ?', (rid,)).fetchone()
                return self._row_to_record(updated)
            finally:
                conn.close()

    def batch_locations(self, ids, location):
        ts = now_iso()
        with self.lock:
            conn = self._connect()
            try:
                for rid in ids:
                    conn.execute('''
                        UPDATE records
                        SET city=?, province=?, place=?, coord_json=?, updated_at=?
                        WHERE id=?
                    ''', (
                        str(location.get('city') or '')[:60],
                        str(location.get('province') or '')[:60],
                        str(location.get('place') or '')[:300],
                        _json_dumps(location.get('coord')),
                        ts,
                        str(rid),
                    ))
                conn.commit()
            finally:
                conn.close()

    def trash_action(self, action, ids=None):
        ts = now_iso()
        ids = [str(i) for i in (ids or []) if i]
        with self.lock:
            conn = self._connect()
            try:
                if action == 'trash':
                    for rid in ids:
                        conn.execute('UPDATE records SET trashed_at=?, updated_at=? WHERE id=?', (ts, ts, rid))
                elif action == 'restore':
                    for rid in ids:
                        conn.execute('UPDATE records SET trashed_at=NULL, tombstoned=0, updated_at=? WHERE id=?', (ts, rid))
                elif action == 'purge':
                    for rid in ids:
                        conn.execute('UPDATE records SET trashed_at=NULL, tombstoned=1, updated_at=? WHERE id=?', (ts, rid))
                elif action == 'empty':
                    conn.execute('UPDATE records SET trashed_at=NULL, tombstoned=1, updated_at=? WHERE trashed_at IS NOT NULL', (ts,))
                else:
                    raise ValueError('未知回收站操作')
                conn.commit()
            finally:
                conn.close()

    def set_user_location(self, location):
        ts = now_iso()
        with self.lock:
            conn = self._connect()
            try:
                if location is None:
                    conn.execute("DELETE FROM settings WHERE key='user_location'")
                else:
                    conn.execute(
                        "INSERT OR REPLACE INTO settings (key, value_json, updated_at) VALUES ('user_location', ?, ?)",
                        (_json_dumps(location), ts),
                    )
                conn.commit()
            finally:
                conn.close()

    def get_setting(self, key, default=None):
        with self.lock:
            conn = self._connect()
            try:
                row = conn.execute('SELECT value_json FROM settings WHERE key = ?', (str(key),)).fetchone()
                if not row:
                    return default
                return _json_loads(row['value_json'], default)
            finally:
                conn.close()

    def set_setting(self, key, value):
        with self.lock:
            conn = self._connect()
            try:
                ts = now_iso()
                if value is None:
                    conn.execute('DELETE FROM settings WHERE key = ?', (str(key),))
                else:
                    conn.execute(
                        'INSERT OR REPLACE INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)',
                        (str(key), _json_dumps(value), ts),
                    )
                conn.commit()
            finally:
                conn.close()

    def sync_from_browser(self, payload):
        """One-time merge of legacy localStorage state into SQLite without losing any data."""
        for rec in payload.get('extraRecords') or []:
            if isinstance(rec, dict) and rec.get('id'):
                self.upsert_record(rec)
        for rid, loc in (payload.get('locationOverrides') or {}).items():
            if isinstance(loc, dict):
                try:
                    self.patch_record(str(rid), loc)
                except KeyError:
                    pass
        for rid, srcs in (payload.get('sourceMerges') or {}).items():
            if isinstance(srcs, list) and srcs:
                existing = self.get_existing_ids().get(str(rid))
                if existing:
                    self.patch_record(str(rid), {'sources': _dedupe_sources(existing['sources'] + srcs)})
        for rid, analysis in (payload.get('contentAnalysis') or {}).items():
            if isinstance(analysis, dict):
                try:
                    self.patch_record(str(rid), {'analysis': analysis})
                except KeyError:
                    pass
        for rid, recipe in (payload.get('recipeCache') or {}).items():
            if isinstance(recipe, dict):
                try:
                    self.patch_record(str(rid), {'recipe': recipe})
                except KeyError:
                    pass
        if payload.get('userLocation') and not self.get_snapshot().get('userLocation'):
            self.set_user_location(payload['userLocation'])


URL_RE = re.compile(r'https?://[^\s<>"\'\u3000-\u303f\uff00-\uffef]+', re.IGNORECASE)
WORK_ID_RE = re.compile(r'/(?:video|note|explore)/(\d+)|[?&](?:modal_id|aweme_id)=(\d+)')
BOILERPLATE_RE = re.compile(
    r'(?:复制此链接，?打开(?:Douyin|抖音)搜索.*$|长按复制此条消息.*$|打开抖音.*$|点击链接直接打开.*$|^\d+\.\d+\s+[A-Za-z0-9@/:._-]+\s+)',
    re.IGNORECASE,
)


def parse_inbox_text(text, default_source='聊天分享', existing_map=None, detect_place_fn=None):
    """Parse pasted Douyin/XHS share messages or chat logs into structured candidate items."""
    raw = str(text or '').strip()
    if not raw:
        return []
    existing_map = existing_map or {}
    # Split into logical chunks by blank lines or individual share lines
    lines = [line.strip() for line in re.split(r'\r?\n+', raw) if line.strip()]
    items = []
    seen_keys = set()

    for idx, line in enumerate(lines):
        urls = [u.rstrip('),.!;，。！？') for u in URL_RE.findall(line)]
        supported_urls = [
            u for u in urls
            if re.match(r'^https?://([a-z0-9-]+\.)*(douyin|iesdouyin|xiaohongshu|xhslink)\.com/', u, re.IGNORECASE)
        ]
        # Clean accompanying context text
        cleaned = URL_RE.sub(' ', line)
        cleaned = BOILERPLATE_RE.sub(' ', cleaned)
        cleaned = re.sub(r'\s+', ' ', cleaned).strip(' -—:：|')

        if supported_urls:
            for url in supported_urls:
                id_match = WORK_ID_RE.search(url)
                work_id = (id_match.group(1) or id_match.group(2)) if id_match else ''
                dedupe_key = work_id or url.lower()
                if dedupe_key in seen_keys:
                    continue
                seen_keys.add(dedupe_key)
                city, province, coord = detect_place_fn(cleaned) if (detect_place_fn and cleaned) else ('', '', None)
                exists = bool(work_id and work_id in existing_map)
                items.append({
                    'tempId': f'inbox-{idx}-{len(items)}',
                    'id': work_id,
                    'url': url,
                    'title': cleaned[:180] if cleaned else '',
                    'context': cleaned[:600],
                    'city': city,
                    'province': province,
                    'coord': coord,
                    'source': default_source,
                    'platform': '小红书' if ('xiaohongshu' in url.lower() or 'xhslink' in url.lower()) else '抖音',
                    'exists': exists,
                    'existingSources': existing_map[work_id]['sources'] if exists else [],
                })
        elif len(cleaned) >= 4:
            # Pure text food note (no URL)
            dedupe_key = f'text:{cleaned[:80].lower()}'
            if dedupe_key in seen_keys:
                continue
            seen_keys.add(dedupe_key)
            city, province, coord = detect_place_fn(cleaned) if detect_place_fn else ('', '', None)
            items.append({
                'tempId': f'inbox-{idx}-{len(items)}',
                'id': '',
                'url': '',
                'title': cleaned[:180],
                'context': cleaned[:600],
                'city': city,
                'province': province,
                'coord': coord,
                'source': default_source,
                'platform': '文本线索',
                'exists': False,
                'existingSources': [],
            })
    return items[:60]

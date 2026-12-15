import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Loader2, LocateFixed, MapPin, Navigation, Search, Trash2, X } from 'lucide-react';
import { findNearestCity, normalizeCityName, requestBrowserPosition } from './locationUtils';

export default function UserLocationSheet({
  cities = [],
  records = [],
  userLocation,
  onSave,
  onClear,
  onFocusCity,
  onClose,
}) {
  const [query, setQuery] = useState('');
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState('');

  const cityCounts = useMemo(() => {
    const map = new Map();
    for (const r of records) {
      const short = normalizeCityName(r.city);
      if (!short) continue;
      map.set(short, (map.get(short) || 0) + 1);
    }
    return map;
  }, [records]);

  const savedCities = useMemo(() => {
    const cityLookup = new Map();
    for (const item of cities) {
      cityLookup.set(normalizeCityName(item.name), item);
    }
    return [...cityCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([short, count]) => {
        const info = cityLookup.get(short);
        return {
          city: short,
          fullCity: info?.name || short,
          province: info?.province || records.find((r) => normalizeCityName(r.city) === short)?.province || '',
          coord: info?.center || records.find((r) => normalizeCityName(r.city) === short && r.coord)?.coord || null,
          count,
        };
      });
  }, [cityCounts, cities, records]);

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const seen = new Set();
    const out = [];
    for (const item of cities) {
      const short = normalizeCityName(item.name);
      const hay = `${item.name} ${short} ${item.province || ''}`.toLowerCase();
      if (!hay.includes(q) || seen.has(short)) continue;
      seen.add(short);
      out.push({
        city: short,
        fullCity: item.name,
        province: item.province || '',
        coord: item.center || null,
        count: cityCounts.get(short) || 0,
      });
      if (out.length >= 24) break;
    }
    return out;
  }, [query, cities, cityCounts]);

  async function autoLocate() {
    setLocating(true);
    setError('');
    try {
      const pos = await requestBrowserPosition();
      const nearest = findNearestCity(pos.lng, pos.lat, cities);
      if (!nearest) {
        setError('未能匹配到城市，请手动选择');
        return;
      }
      onSave({
        city: nearest.city,
        fullCity: nearest.fullCity,
        province: nearest.province,
        coord: nearest.coord,
        cityCenter: nearest.cityCenter,
        method: 'gps',
        updatedAt: new Date().toISOString(),
      });
      onClose();
    } catch (err) {
      setError(err?.message || '自动定位失败，请在下方手动选择城市');
    } finally {
      setLocating(false);
    }
  }

  function pickManual(entry) {
    onSave({
      city: entry.city,
      fullCity: entry.fullCity || entry.city,
      province: entry.province || '',
      coord: entry.coord || null,
      cityCenter: entry.coord || null,
      method: 'manual',
      updatedAt: new Date().toISOString(),
    });
    onClose();
  }

  return (
    <motion.div className="sheet-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.section
        className="user-loc-sheet glass-strong"
        role="dialog"
        aria-modal="true"
        aria-label="设置我的定位"
        initial={{ y: 36, opacity: 0, scale: 0.98 }}
        animate={{ y: 0, opacity: 1, scale: 1 }}
        exit={{ y: 24, opacity: 0, scale: 0.98 }}
        transition={{ type: 'spring', stiffness: 260, damping: 26 }}
        onClick={(event) => event.stopPropagation()}
      >
        <button className="detail-close" onClick={onClose} aria-label="关闭">
          <X size={18} />
        </button>

        <div className="detail-scroll">
          <div className="user-loc-body">
            <p className="eyebrow"><LocateFixed size={13} /> 我的定位</p>
            <h2>你在哪座城市</h2>
            <p className="muted">设置定位后，地图会标出你的位置，「今天吃什么」会优先从你所在城市抽取。</p>

            {userLocation?.city ? (
              <div className="user-loc-current">
                <div className="user-loc-current-info">
                  <MapPin size={15} />
                  <div>
                    <strong>{userLocation.city}</strong>
                    <span>
                      {userLocation.province ? `${userLocation.province} · ` : ''}
                      {userLocation.method === 'gps' ? '自动定位' : '手动设置'} · {cityCounts.get(normalizeCityName(userLocation.city)) || 0} 条念想
                    </span>
                  </div>
                </div>
                <div className="user-loc-current-actions">
                  {onFocusCity ? (
                    <button
                      type="button"
                      className="ghost small"
                      onClick={() => { onFocusCity(userLocation.city); onClose(); }}
                    >
                      去地图
                    </button>
                  ) : null}
                  {onClear ? (
                    <button type="button" className="ghost small" onClick={() => { onClear(); }} aria-label="清除定位">
                      <Trash2 size={13} />
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}

            <button type="button" className="primary user-loc-gps" disabled={locating} onClick={autoLocate}>
              {locating ? <Loader2 size={16} className="spin" /> : <Navigation size={16} />}
              {locating ? '正在获取当前位置…' : '获取当前定位（GPS）'}
            </button>

            {error ? <p className="ca-error" role="status">{error}</p> : null}

            <label className="search glass user-loc-search">
              <Search size={15} />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜全国城市或省份，如 杭州 / 成都"
              />
              {query ? (
                <button type="button" onClick={() => setQuery('')} aria-label="清空">
                  <X size={14} />
                </button>
              ) : null}
            </label>

            {query.trim() ? (
              <div className="user-loc-section">
                <h3>搜索结果</h3>
                {searchResults.length ? (
                  <div className="user-loc-list">
                    {searchResults.map((item) => {
                      const active = normalizeCityName(userLocation?.city) === item.city;
                      return (
                        <button
                          key={`${item.province}-${item.city}`}
                          type="button"
                          className={`user-loc-row ${active ? 'active' : ''}`}
                          onClick={() => pickManual(item)}
                        >
                          <span>
                            <strong>{item.city}</strong>
                            <small>{item.province}</small>
                          </span>
                          <span className="user-loc-count">
                            {item.count ? `${item.count} 条` : ''}
                            {active ? <Check size={14} /> : null}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="muted">没有找到匹配的城市</p>
                )}
              </div>
            ) : (
              <div className="user-loc-section">
                <h3>常收藏的城市（点一下切换）</h3>
                <div className="user-loc-chips">
                  {savedCities.map((item) => {
                    const active = normalizeCityName(userLocation?.city) === item.city;
                    return (
                      <button
                        key={item.city}
                        type="button"
                        className={`user-loc-chip ${active ? 'active' : ''}`}
                        onClick={() => pickManual(item)}
                      >
                        <span>{item.city}</span>
                        <b>{item.count}</b>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </motion.section>
    </motion.div>
  );
}

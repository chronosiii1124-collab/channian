import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Dices, LocateFixed, MapPin, Utensils, X } from 'lucide-react';
import { matchesUserCity, matchesUserProvince } from './locationUtils';
import { parseTitle } from './titleUtils';

const SHORT_PROVINCE = (name = '') =>
  name
    .replace('维吾尔自治区', '')
    .replace('壮族自治区', '')
    .replace('回族自治区', '')
    .replace('特别行政区', '')
    .replace('自治区', '')
    .replace(/省|市$/, '');

export default function RandomPickSheet({
  records = [],
  userLocation,
  mapCity,
  mapProvince,
  onOpenLocation,
  onGoMapCity,
  onOpenRecord,
  onClose,
}) {
  const defaultScope = userLocation?.city ? 'local' : (mapCity ? 'mapCity' : 'all');
  const [scope, setScope] = useState(defaultScope);
  const [picked, setPicked] = useState(null);

  const pools = useMemo(() => {
    const local = userLocation?.city ? records.filter((r) => matchesUserCity(r, userLocation)) : [];
    const prov = userLocation?.province ? records.filter((r) => matchesUserProvince(r, userLocation)) : [];
    const mapScoped = mapCity
      ? records.filter((r) => r.city === mapCity)
      : mapProvince
        ? records.filter((r) => r.province === mapProvince)
        : [];
    const recipe = records.filter((r) => r.kind === 'recipe');
    return { local, prov, mapCity: mapScoped, all: records, recipe };
  }, [records, userLocation, mapCity, mapProvince]);

  const activePool = pools[scope] || pools.all;

  function roll(targetScope = scope, excludeId = null) {
    const pool = pools[targetScope] || pools.all;
    if (!pool.length) {
      setPicked(null);
      return;
    }
    const candidates = pool.length > 1 && excludeId ? pool.filter((item) => item.id !== excludeId) : pool;
    const next = candidates[Math.floor(Math.random() * candidates.length)];
    setPicked(next);
  }

  useEffect(() => {
    if (userLocation?.city && scope === 'local') {
      roll('local');
    }
  }, [userLocation?.city]);

  useEffect(() => {
    roll(scope);
  }, [scope]);

  function selectScope(nextScope) {
    if (nextScope === 'local' && !userLocation?.city) {
      onOpenLocation?.();
      return;
    }
    setScope(nextScope);
  }

  const parsed = picked ? parseTitle(picked.title) : null;

  return (
    <motion.div className="sheet-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.article
        className="random-pick-card glass-strong"
        role="dialog"
        aria-modal="true"
        aria-label="今天吃什么随机推荐"
        initial={{ y: 36, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 24, opacity: 0 }}
        transition={{ type: 'spring', stiffness: 300, damping: 30 }}
        onClick={(event) => event.stopPropagation()}
      >
        <button className="detail-close" onClick={onClose} aria-label="关闭">
          <X size={17} />
        </button>

        <div className="detail-scroll">
          {picked ? (
            <div className="random-pick-cover">
              {picked.cover ? <img src={picked.cover} alt="" /> : <div className="cover-fallback"><Utensils size={28} /></div>}
            </div>
          ) : null}

          <div className="random-pick-body">
            <div className="random-scope-segment" role="group" aria-label="筛选范围">
              <button
                type="button"
                className={scope === 'local' ? 'active' : ''}
                onClick={() => selectScope('local')}
              >
                {userLocation?.city ? `${userLocation.city} ${pools.local.length}` : '按定位'}
              </button>
              {userLocation?.province ? (
                <button
                  type="button"
                  className={scope === 'prov' ? 'active' : ''}
                  onClick={() => selectScope('prov')}
                >
                  {SHORT_PROVINCE(userLocation.province)} {pools.prov.length}
                </button>
              ) : null}
              <button
                type="button"
                className={scope === 'all' ? 'active' : ''}
                onClick={() => selectScope('all')}
              >
                全国 {pools.all.length}
              </button>
              <button
                type="button"
                className={scope === 'recipe' ? 'active' : ''}
                onClick={() => selectScope('recipe')}
              >
                在家做 {pools.recipe.length}
              </button>
            </div>

            {!userLocation?.city ? (
              <button type="button" className="random-loc-prompt" onClick={onOpenLocation}>
                <LocateFixed size={13} />
                <span>定位到当前城市，优先抽身边好吃的</span>
              </button>
            ) : (
              <div className="random-loc-line">
                <span><MapPin size={12} /> 当前在 <b>{userLocation.city}</b></span>
                <button type="button" className="random-loc-change" onClick={onOpenLocation}>换城市</button>
              </div>
            )}

            {picked && parsed ? (
              <>
                <p className="detail-kicker">
                  <span className="kicker-city">{picked.city || '地点待定'}</span>
                  <span>·</span>
                  <span>{picked.kind === 'recipe' ? '在家做' : picked.source || '收藏'}</span>
                </p>
                <h3>{parsed.headline}</h3>
                {parsed.hashtags.length ? (
                  <p className="detail-hashtags-inline">
                    {parsed.hashtags.slice(0, 4).map((tag) => `#${tag}`).join('  ')}
                  </p>
                ) : null}
                <div className="random-pick-actions">
                  <button type="button" className="ghost" onClick={() => roll(scope, picked.id)} disabled={activePool.length <= 1}>
                    <Dices size={14} /> 换一条
                  </button>
                  {picked.city && onGoMapCity ? (
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => {
                        const targetCity = picked.city;
                        onClose();
                        onGoMapCity(targetCity);
                      }}
                    >
                      <MapPin size={14} /> 看地图
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="primary"
                    onClick={() => {
                      const target = picked;
                      onClose();
                      onOpenRecord(target);
                    }}
                  >
                    就吃这个
                  </button>
                </div>
              </>
            ) : (
              <div className="random-empty">
                <p>在 <b>{userLocation?.city || '当前范围'}</b> 还没有收藏过美食。</p>
                <div className="random-pick-actions">
                  {pools.prov.length ? (
                    <button type="button" className="ghost" onClick={() => setScope('prov')}>
                      抽本省 ({pools.prov.length})
                    </button>
                  ) : null}
                  <button type="button" className="ghost" onClick={() => setScope('recipe')}>
                    抽在家做 ({pools.recipe.length})
                  </button>
                  <button type="button" className="primary" onClick={onOpenLocation}>
                    换个城市
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </motion.article>
    </motion.div>
  );
}

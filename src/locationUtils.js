export function normalizeCityName(name = '') {
  return String(name || '')
    .trim()
    .replace(/(?:特别行政区|自治州|地区|盟|市)$/, '');
}

export function haversineKm(lng1, lat1, lng2, lat2) {
  const rad = (deg) => (deg * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function findNearestCity(lng, lat, cities = []) {
  let best = null;
  let bestKm = Infinity;
  for (const item of cities) {
    const center = item?.center;
    if (!Array.isArray(center) || center.length < 2) continue;
    const km = haversineKm(lng, lat, Number(center[0]), Number(center[1]));
    if (km < bestKm) {
      bestKm = km;
      best = item;
    }
  }
  if (!best) return null;
  return {
    city: normalizeCityName(best.name),
    fullCity: best.name,
    province: best.province || '',
    coord: [Number(lng.toFixed(5)), Number(lat.toFixed(5))],
    cityCenter: best.center,
    distanceKm: Math.round(bestKm),
  };
}

export function requestBrowserPosition(timeout = 10000) {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('当前浏览器不支持自动定位，请手动选择城市'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({
        lng: pos.coords.longitude,
        lat: pos.coords.latitude,
        accuracy: Math.round(pos.coords.accuracy || 0),
      }),
      (err) => {
        if (err.code === 1) reject(new Error('未获得定位权限，请在下方直接选城市'));
        else if (err.code === 2) reject(new Error('暂时拿不到定位信号，请手动选城市'));
        else reject(new Error('定位超时，请重试或直接选城市'));
      },
      { enableHighAccuracy: false, timeout, maximumAge: 300000 },
    );
  });
}

export function matchesUserCity(record, userLocation) {
  if (!userLocation?.city) return false;
  const target = normalizeCityName(userLocation.city);
  if (!target) return false;
  const recCity = normalizeCityName(record.city);
  if (recCity && recCity === target) return true;
  if (!recCity && record.province && userLocation.province) {
    const provShort = normalizeCityName(record.province);
    if (provShort === target) return true;
  }
  return false;
}

export function matchesUserProvince(record, userLocation) {
  if (!userLocation?.province) return false;
  if (record.province && record.province === userLocation.province) return true;
  return matchesUserCity(record, userLocation);
}

import { useEffect, useMemo, useRef } from 'react';
import * as echarts from 'echarts';
import { MAP_PALETTES } from './themes';

function featureCenter(feature) {
  const coords = [];
  const walk = (value) => {
    if (typeof value?.[0] === 'number') {
      coords.push(value);
      return;
    }
    if (Array.isArray(value)) value.forEach(walk);
  };
  walk(feature.geometry.coordinates);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of coords) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  return [(minX + maxX) / 2, (minY + maxY) / 2];
}

function shortRegion(name = '') {
  return name.replace(/(?:\u58ee\u65cf|\u56de\u65cf|\u7ef4\u543e\u5c14|\u81ea\u6cbb\u533a|\u7279\u522b\u884c\u653f\u533a|\u7701|\u5e02)/g, '');
}

function hexToRgb(hex) {
  const value = hex.replace('#', '');
  const full = value.length === 3 ? value.split('').map((char) => char + char).join('') : value;
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
}

function mixRgb(a, b, amount) {
  const t = Math.max(0, Math.min(1, amount));
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function sampleHeatRgb(stops, amount) {
  const list = stops?.length ? stops : ['#5ed6b4', '#f2cf72', '#ff9442', '#ff4d2e'];
  const t = Math.max(0, Math.min(1, amount));
  if (list.length === 1) return hexToRgb(list[0]);
  const scaled = t * (list.length - 1);
  const idx = Math.min(list.length - 2, Math.floor(scaled));
  return mixRgb(hexToRgb(list[idx]), hexToRgb(list[idx + 1]), scaled - idx);
}

function rgba(rgb, alpha) {
  return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})`;
}

function makeGlowGradient(rgb, heat, isPaper) {
  const peak = isPaper ? 0.24 + heat * 0.24 : 0.34 + heat * 0.32;
  const mid = peak * 0.42;
  return new echarts.graphic.RadialGradient(0.5, 0.5, 0.5, [
    { offset: 0, color: rgba(rgb, peak) },
    { offset: 0.45, color: rgba(rgb, mid) },
    { offset: 1, color: rgba(rgb, 0) },
  ]);
}

function makeCoreGradient(rgb, highlightHex, isPaper) {
  const hi = hexToRgb(highlightHex || '#fff6e3');
  const inner = mixRgb(rgb, hi, isPaper ? 0.35 : 0.62);
  return new echarts.graphic.RadialGradient(0.42, 0.42, 0.55, [
    { offset: 0, color: rgba(inner, 0.98) },
    { offset: 0.52, color: rgba(rgb, 0.95) },
    { offset: 1, color: rgba(rgb, 0.72) },
  ]);
}

const PROVINCE_LABEL_OVERRIDES = {
  河北省: [114.45, 37.35],
  甘肃省: [103.4, 36.9],
  陕西省: [109.8, 35.5],
  内蒙古自治区: [111.7, 43.5],
  台湾省: [121.0, 23.7],
  海南省: [109.8, 19.2],
  北京市: [116.55, 40.15],
  天津市: [117.25, 39.1],
  上海市: [121.47, 31.23],
};

export default function MapChart({ records, chinaGeo, cities = [], resetKey = 0, province, provinceZoomed, city, userLocation, onProvince, onCity, onCityHover, onBlankTap, onViewChange, isMobile, theme = 'mist' }) {
  const palette = MAP_PALETTES[theme] || MAP_PALETTES.mist;
  const isLight = Boolean(palette.isLight);
  const isTouchOnly = useMemo(
    () => typeof window !== 'undefined' && window.matchMedia('(hover: none) and (pointer: coarse)').matches,
    [],
  );
  const holder = useRef(null);
  const chartRef = useRef(null);
  const prevNavRef = useRef({ province: null, city: null, resetKey: 0 });
  const bloomTimerRef = useRef(null);
  const gestureRef = useRef({ startCenter: null, startZoom: 1, startPoint: null, startMid: null, startDistance: 0, moved: false, lastChartHit: 0, lastPanAt: 0 });
  const handlers = useRef({ onProvince, onCity, onCityHover, onBlankTap, onViewChange });
  handlers.current = { onProvince, onCity, onCityHover, onBlankTap, onViewChange };
  const viewStateRef = useRef({ province, provinceZoomed, city });
  viewStateRef.current = { province, provinceZoomed, city };

  const cityIndex = useMemo(() => {
    const map = new Map();
    for (const item of cities) map.set(item.name.replace(/市$/, ''), item);
    return map;
  }, [cities]);

  const provinceStats = useMemo(() => {
    const map = new Map();
    for (const r of records) {
      if (!r.province) continue;
      map.set(r.province, (map.get(r.province) || 0) + 1);
    }
    return map;
  }, [records]);

  const centers = useMemo(() => {
    const map = new Map();
    for (const feature of chinaGeo.features || []) {
      const name = feature.properties?.name;
      if (name) map.set(name, featureCenter(feature));
    }
    return map;
  }, [chinaGeo, isMobile]);

  const { cityPoints, haloPoints, hotPoints } = useMemo(() => {
    const country = !province;
    const groups = new Map();
    for (const r of records) {
      if (!r.city) continue;
      const info = cityIndex.get(r.city.replace(/市$/, ''));
      const provinceName = r.province || info?.province;
      if (!country && provinceName !== province) continue;
      const coord = r.coord || info?.center;
      if (!coord) continue;
      const key = `${provinceName || ''}-${r.city}`;
      const item = groups.get(key) || { name: r.city, coord, count: 0 };
      item.count += 1;
      groups.set(key, item);
    }
    const values = [...groups.values()].sort((a, b) => b.count - a.count);
    const visible = country ? values.slice(0, isMobile ? 24 : 120) : values;
    const maxLog = Math.max(1, Math.log1p(Math.max(1, ...visible.map((item) => item.count))));
    const stops = palette.heatStops || [palette.heatLow || palette.city, palette.heatHigh || palette.highlightBorder];

    const cores = [];
    const halos = [];
    const hots = [];
    visible.forEach((item, index) => {
      const rawHeat = visible.length > 1 ? Math.log1p(item.count) / maxLog : 0.65;
      const heat = Math.max(0.08, Math.min(1, Math.pow(rawHeat, 0.9)));
      const rgb = sampleHeatRgb(stops, heat);
      const coreSize = isMobile
        ? Math.round(5.5 + heat * (province ? 7.5 : 6.5))
        : Math.round(7 + heat * (province ? 10 : 9));
      const haloSize = isMobile
        ? Math.round((province ? 18 : 16) + heat * (province ? 22 : 24))
        : Math.round((province ? 28 : 24) + heat * (province ? 34 : 40));
      const baseValue = [item.coord[0], item.coord[1], item.count, heat];

      halos.push({
        name: item.name,
        value: baseValue,
        symbolSize: haloSize,
        itemStyle: {
          color: makeGlowGradient(rgb, heat, isLight),
        },
      });

      const point = {
        name: item.name,
        value: baseValue,
        count: item.count,
        heat,
        symbolSize: coreSize,
        itemStyle: isLight
          ? {
              color: rgba(rgb, 0.96),
              borderColor: palette.coreBorder || '#ffffff',
              borderWidth: heat > 0.55 ? 2 : 1.5,
              shadowBlur: isMobile ? 4 : 8,
              shadowColor: rgba(rgb, 0.3),
            }
          : {
              color: makeCoreGradient(rgb, palette.coreHighlight, false),
              borderColor: palette.coreBorder || rgba(rgb, 0.72),
              borderWidth: heat > 0.55 ? 1.4 : 1,
              shadowBlur: isMobile ? 4 : 10,
              shadowColor: rgba(rgb, 0.55),
            },
      };
      cores.push(point);

      if (province || (index < (isMobile ? 4 : 5) && item.count >= 6)) {
        hots.push({
          ...point,
          symbolSize: coreSize,
          itemStyle: {
            color: rgba(rgb, 0.95),
            borderColor: palette.coreBorder || '#ffffff',
            borderWidth: isLight ? 1.8 : 1.2,
          },
        });
      }
    });
    return { cityPoints: cores, haloPoints: halos, hotPoints: hots };
  }, [records, province, provinceZoomed, palette, cityIndex, isMobile, isLight]);

  const provinceLabelPoints = useMemo(() => (
    [...centers.entries()].map(([name, center]) => ({
      name,
      value: PROVINCE_LABEL_OVERRIDES[name] || center,
    }))
  ), [centers]);

  useEffect(() => {
    if (!holder.current) return undefined;
    const chart = echarts.init(holder.current, null, { renderer: 'canvas', devicePixelRatio: Math.min(window.devicePixelRatio || 1, isMobile ? 1.75 : 2) });
    chartRef.current = chart;
    window.__channianChart = chart;
    echarts.registerMap('china', chinaGeo);

    let roamTimer;
    const reportView = () => {
      const geo = chart.getOption().geo?.[0] || {};
      const center = geo.center || [104.2, 35.6];
      const zoom = geo.zoom || 1.05;
      const moved = zoom > 1.12 || Math.hypot(center[0] - 104.2, center[1] - 35.6) > 1;
      handlers.current.onViewChange?.(moved);
    };
    chart.on('georoam', (params) => {
      if (params && (Math.abs(params.dx || 0) > 1 || Math.abs(params.dy || 0) > 1)) {
        gestureRef.current.lastPanAt = Date.now();
      }
      document.body.classList.add('map-roaming');
      handlers.current.onCityHover?.(null);
      clearTimeout(roamTimer);
      roamTimer = setTimeout(() => document.body.classList.remove('map-roaming'), 180);
      reportView();
    });
    chart.on('mouseover', (params) => {
      if (isMobile) return;
      if ((params.seriesType === 'scatter' || params.seriesType === 'effectScatter')
        && params.seriesName !== '__province_labels'
        && params.name) {
        const rect = holder.current?.getBoundingClientRect();
        const ev = params.event?.event;
        const x = ev?.clientX ?? ((rect?.left || 0) + (params.event?.offsetX || 0));
        const y = ev?.clientY ?? ((rect?.top || 0) + (params.event?.offsetY || 0));
        handlers.current.onCityHover?.({ name: params.name, count: params.data?.count || 0, x, y });
      }
    });
    chart.on('mouseout', (params) => {
      if (params.seriesType === 'scatter' || params.seriesType === 'effectScatter') {
        handlers.current.onCityHover?.(null);
      }
    });
    chart.getZr().on('click', (event) => {
      if (event.target || gestureRef.current.moved || Date.now() - gestureRef.current.lastPanAt < 220) {
        gestureRef.current.moved = false;
        return;
      }
      const geo = chart.getOption().geo?.[0] || {};
      const zoom = geo.zoom || 1.05;
      if (zoom > 1.12) handlers.current.onBlankTap?.();
    });

    chart.on('click', (params) => {
      if (params.name) gestureRef.current.lastChartHit = Date.now();
      if (gestureRef.current.moved || Date.now() - gestureRef.current.lastPanAt < 220) {
        gestureRef.current.moved = false;
        return;
      }
      if (params.seriesName === '__province_labels') {
        if (params.name) handlers.current.onProvince(params.name);
        return;
      }
      if (params.seriesType === 'effectScatter' || params.seriesType === 'scatter') {
        if (params.name) handlers.current.onCity(params.name);
        return;
      }
      if (params.name) handlers.current.onProvince(params.name);
    });

    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(holder.current);

    return () => {
      observer.disconnect();
      clearTimeout(roamTimer);
      clearTimeout(bloomTimerRef.current);
      handlers.current.onCityHover?.(null);
      document.body.classList.remove('map-roaming');
      chart.dispose();
      chartRef.current = null;
    };
  }, [chinaGeo, isMobile]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const provinceCenter = province && provinceZoomed ? centers.get(province) : null;
    const cityRecord = city ? records.find((r) => r.city === city && r.coord) : null;
    const cityInfo = city ? cityIndex.get(city.replace(/市$/, '')) : null;
    const cityCenter = cityRecord?.coord || cityInfo?.center;
    const view = cityCenter
      ? { center: cityCenter, zoom: 13 }
      : provinceCenter
        ? { center: provinceCenter, zoom: 4.1 }
        : { center: [104.2, 35.6], zoom: 1.05 };

    const maxProvLog = Math.max(1, Math.log1p(Math.max(1, ...provinceStats.values())));
    const provWarm = palette.provinceRgb || [200, 75, 49];
    const provCool = palette.provinceMintRgb || [194, 152, 114];
    const provinceData = [...provinceStats.entries()].map(([name, count]) => {
      const ratio = Math.log1p(count) / maxProvLog;
      const rgb = mixRgb(provCool, provWarm, Math.pow(ratio, 1.1));
      const alpha = isLight ? (0.06 + ratio * 0.20) : (0.06 + ratio * 0.18);
      return {
        name,
        value: count,
        itemStyle: { areaColor: rgba(rgb, Number(alpha.toFixed(3))) },
      };
    });

    clearTimeout(bloomTimerRef.current);
    const prevNav = prevNavRef.current;
    const isReturningToNational = !province && !city && (
      resetKey !== prevNav.resetKey || Boolean(prevNav.province) || Boolean(prevNav.city)
    );
    prevNavRef.current = { province, city, resetKey };

    const settleMs = isMobile ? 320 : 520;
    const buildGeoAndMapSeries = (showMarkers, bloomIn) => ({
      backgroundColor: 'transparent',
      animationDurationUpdate: settleMs,
      animationEasingUpdate: 'cubicOut',
      tooltip: { show: false },
      geo: {
        map: 'china',
        roam: !isTouchOnly,
        roamTrigger: 'global',
        scaleLimit: { min: 0.7, max: 14 },
        zoom: view.zoom,
        center: view.center,
        layoutCenter: ['50%', '51%'],
        layoutSize: '118%',
        itemStyle: {
          areaColor: palette.area,
          borderColor: palette.border,
          borderWidth: palette.borderWidth || 1.1,
          shadowBlur: isMobile ? 0 : (isLight ? 10 : 18),
          shadowColor: palette.shadow,
        },
        regions: province
          ? [{
              name: province,
              itemStyle: {
                areaColor: palette.highlight,
                borderColor: palette.highlightBorder,
                borderWidth: 1.5,
                shadowBlur: isMobile ? 0 : 22,
                shadowColor: palette.highlightBorder,
              },
            }]
          : [],
        emphasis: {
          itemStyle: {
            areaColor: palette.highlight,
            borderColor: palette.highlightBorder,
            borderWidth: 1.4,
            shadowBlur: isMobile ? 0 : 20,
            shadowColor: palette.highlightBorder,
          },
          label: { show: false },
        },
        select: {
          itemStyle: { areaColor: palette.highlightStrong },
          label: { show: true, color: palette.label },
        },
      },
      series: [
        {
          name: '__province_labels',
          type: 'scatter',
          coordinateSystem: 'geo',
          data: (showMarkers && !province) ? provinceLabelPoints : [],
          symbolSize: 2,
          itemStyle: { color: 'rgba(0,0,0,0)' },
          animation: bloomIn,
          animationDuration: bloomIn ? 260 : 0,
          label: {
            show: true,
            formatter: (params) => shortRegion(params.name),
            position: 'inside',
            color: palette.label,
            fontSize: isMobile ? 8 : 10,
            textBorderColor: palette.labelBorder || 'rgba(0,0,0,.55)',
            textBorderWidth: 2,
          },
          tooltip: { show: false },
          zlevel: 3,
        },
        {
          type: 'map',
          map: 'china',
          geoIndex: 0,
          selectedMode: false,
          data: provinceData,
          emphasis: { label: { show: false } },
        },
        {
          name: '__thermal_halos',
          type: 'scatter',
          coordinateSystem: 'geo',
          data: showMarkers ? haloPoints : [],
          silent: true,
          animation: bloomIn,
          animationDuration: bloomIn ? 420 : 0,
          animationEasing: 'cubicOut',
          animationDelay: bloomIn ? (idx) => Math.min(idx * 10, 180) : 0,
          zlevel: 1,
        },
        {
          name: '__city_cores',
          type: 'scatter',
          coordinateSystem: 'geo',
          data: showMarkers ? cityPoints : [],
          animation: bloomIn,
          animationDuration: bloomIn ? 380 : 180,
          animationEasing: bloomIn ? 'backOut' : 'cubicOut',
          animationDelay: bloomIn ? (idx) => Math.min(idx * 12, 220) : 0,
          label: {
            show: Boolean(province),
            formatter: '{b}',
            position: 'top',
            distance: 6,
            color: palette.label,
            fontSize: isMobile ? 9 : 10,
            textBorderColor: palette.labelBorder || 'rgba(4,10,10,.72)',
            textBorderWidth: 2,
          },
          labelLayout: { hideOverlap: true },
          emphasis: {
            scale: 1.45,
            label: { show: false },
          },
          zlevel: 2,
        },
        {
          name: '__city_hotspots',
          type: 'effectScatter',
          coordinateSystem: 'geo',
          data: showMarkers ? hotPoints : [],
          showEffectOn: 'render',
          animation: bloomIn,
          animationDuration: bloomIn ? 420 : 180,
          animationEasing: bloomIn ? 'backOut' : 'cubicOut',
          animationDelay: bloomIn ? (idx) => Math.min(idx * 24, 160) : 0,
          rippleEffect: {
            scale: isMobile ? 2.2 : (province ? 3.0 : 2.8),
            brushType: 'stroke',
            number: 2,
            period: province ? 4.5 : 5.5,
          },
          emphasis: {
            scale: 1.45,
            label: { show: false },
          },
          zlevel: 3,
        },
        {
          name: '__user_location',
          type: 'effectScatter',
          coordinateSystem: 'geo',
          silent: true,
          data: (showMarkers && (userLocation?.coord || userLocation?.cityCenter))
            ? [{
                name: `我在${userLocation.city}`,
                value: [...(userLocation.coord || userLocation.cityCenter), 1],
              }]
            : [],
          symbolSize: isMobile ? 9 : 11,
          showEffectOn: 'render',
          animation: bloomIn,
          animationDuration: bloomIn ? 420 : 180,
          animationEasing: 'backOut',
          animationDelay: bloomIn ? 140 : 0,
          rippleEffect: { scale: 2.8, brushType: 'stroke', number: 2, period: 3.8 },
          itemStyle: {
            color: palette.userColor || '#2c629c',
            borderColor: palette.coreBorder || '#efece5',
            borderWidth: 2.2,
            shadowBlur: 8,
            shadowColor: isLight ? 'rgba(44, 98, 156, 0.3)' : 'rgba(96, 165, 250, 0.7)',
          },
          label: {
            show: true,
            formatter: userLocation?.city ? `我·${userLocation.city}` : '',
            position: 'bottom',
            distance: 6,
            color: palette.userLabel || '#1f446b',
            fontSize: isMobile ? 9 : 10,
            fontWeight: 600,
            textBorderColor: palette.labelBorder || 'rgba(222, 217, 206, 0.95)',
            textBorderWidth: 2.5,
          },
          zlevel: 4,
        },
      ],
    });

    if (isReturningToNational) {
      // Stage 1: Return map smoothly to national origin with markers cleared
      chart.setOption(buildGeoAndMapSeries(false, false), { notMerge: false });
      // Stage 2: After map settles in place, bloom markers out from their exact coordinates
      bloomTimerRef.current = setTimeout(() => {
        if (!chartRef.current || chartRef.current !== chart) return;
        chart.setOption(buildGeoAndMapSeries(true, true), { notMerge: false });
      }, settleMs + 40);
    } else {
      chart.setOption(buildGeoAndMapSeries(true, false), { notMerge: false });
    }

    const current = chart.getOption().geo?.[0] || {};
    const currentCenter = current.center || [104.2, 35.6];
    const currentZoom = current.zoom || 1.05;
    handlers.current.onViewChange?.(
      currentZoom > 1.12 || Math.hypot(currentCenter[0] - 104.2, currentCenter[1] - 35.6) > 1,
    );
    return () => clearTimeout(bloomTimerRef.current);
  }, [province, provinceZoomed, city, userLocation, cityPoints, haloPoints, hotPoints, provinceStats, centers, records, isMobile, theme, cityIndex, resetKey]);

  function touchPoints(event) {
    const rect = holder.current?.getBoundingClientRect();
    if (!rect) return [];
    return Array.from(event.touches || []).map((touch) => ({
      x: touch.clientX - rect.left,
      y: touch.clientY - rect.top,
    }));
  }

  function startGesture(event) {
    const chart = chartRef.current;
    if (!chart || !isTouchOnly) return;
    const points = touchPoints(event);
    if (!points.length) return;
    const geo = chart.getOption().geo?.[0] || {};
    const startMid = points.length > 1
      ? { x: (points[0].x + points[1].x) / 2, y: (points[0].y + points[1].y) / 2 }
      : null;
    gestureRef.current = {
      startCenter: geo.center || [104.2, 35.6],
      startZoom: geo.zoom || 1.05,
      startPoint: points[0],
      startMid,
      startMidGeo: startMid ? chart.convertFromPixel({ geoIndex: 0 }, [startMid.x, startMid.y]) : null,
      startDistance: points.length > 1 ? Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y) : 0,
      moved: points.length > 1,
      lastChartHit: gestureRef.current.lastChartHit,
      lastPanAt: gestureRef.current.lastPanAt,
    };
  }

  function moveGesture(event) {
    const chart = chartRef.current;
    const gesture = gestureRef.current;
    if (!chart || !isTouchOnly || !gesture.startCenter) return;
    const points = touchPoints(event);
    if (!points.length) return;
    if (event.cancelable) event.preventDefault();

    if (points.length === 1) {
      const point = points[0];
      if (Math.hypot(point.x - gesture.startPoint.x, point.y - gesture.startPoint.y) > 5) gesture.moved = true;
      const from = chart.convertFromPixel({ geoIndex: 0 }, [gesture.startPoint.x, gesture.startPoint.y]);
      const to = chart.convertFromPixel({ geoIndex: 0 }, [point.x, point.y]);
      if (!from || !to) return;
      chart.setOption({
        geo: {
          center: [
            gesture.startCenter[0] + from[0] - to[0],
            gesture.startCenter[1] + from[1] - to[1],
          ],
          zoom: gesture.startZoom,
        },
      }, { lazyUpdate: true });
      handlers.current.onViewChange?.(true);
      return;
    }

    gesture.moved = true;
    const dx = points[0].x - points[1].x;
    const dy = points[0].y - points[1].y;
    const distance = Math.hypot(dx, dy);
    const mid = { x: (points[0].x + points[1].x) / 2, y: (points[0].y + points[1].y) / 2 };
    const ratio = gesture.startDistance > 0 ? distance / gesture.startDistance : 1;
    const zoom = Math.max(0.7, Math.min(14, gesture.startZoom * ratio));
    const to = chart.convertFromPixel({ geoIndex: 0 }, [mid.x, mid.y]);
    const center = gesture.startMidGeo && to
      ? [
        gesture.startCenter[0] + gesture.startMidGeo[0] - to[0],
        gesture.startCenter[1] + gesture.startMidGeo[1] - to[1],
      ]
      : gesture.startCenter;
    chart.setOption({ geo: { center, zoom } }, { lazyUpdate: true });
    handlers.current.onViewChange?.(true);
  }

  function endGesture() {
    gestureRef.current.startCenter = null;
    gestureRef.current.startMid = null;
    gestureRef.current.startMidGeo = null;
  }

  return (
    <div
      className="map-canvas"
      ref={holder}
      onTouchStart={startGesture}
      onTouchMove={moveGesture}
      onTouchEnd={endGesture}
      onTouchCancel={endGesture}
    />
  );
}

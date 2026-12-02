// 荒原纸面地图：Canvas 自绘瓦片 / 经纬网 / 伞 / 金兔子
// 设计要点：无第三方地图库；未配置天地图 Key 时退化为「纸面经纬网」，不绘制任何行政边界。


/* ══ 地理数据按需加载 ══════════════════════════════════════════
   geo.js（541KB）+ geo-admin1.js（340KB）只在"没有瓦片、退回星图"时才用得到。
   首屏不拉，真要画星图再补，省掉近 900KB 的关键路径。 */
const geoState = { phase: 'idle', waiters: [] };
function loadGeo() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return Promise.resolve(false);
  if (window.__JR_GEO) return Promise.resolve(true);
  if (geoState.phase === 'done') return Promise.resolve(true);
  if (geoState.phase === 'loading') return new Promise((r) => geoState.waiters.push(r));
  geoState.phase = 'loading';
  const load = (src) => new Promise((res) => {
    const el = document.createElement('script');
    el.src = src;
    el.onload = res;
    el.onerror = res;
    document.head.appendChild(el);
  });
  return Promise.all([load('/js/geo.js?v=20261202d'), load('/js/geo-admin1.js?v=20261202d')])
    .then(() => {
      geoState.phase = window.__JR_GEO ? 'done' : 'failed';
      geoState.waiters.forEach((r) => r(!!window.__JR_GEO));
      geoState.waiters = [];
      return !!window.__JR_GEO;
    });
}

const TILE = 256;
const MIN_ZOOM = 2.6;
const ICON_SCALE = 1.3;   // 地图上伞 / 金兔子的整体大小

// 标记图标（PNG，透明底）。同服金、非同服灰，造型相同仅配色不同。
const MARKER_IMG = {
  umbrella: { gold: 'icons/markers/marker-umbrella-gold.png', gray: 'icons/markers/marker-umbrella-gray.png' },
  rabbit: { gold: 'icons/markers/marker-rabbit-gold.png', gray: 'icons/markers/marker-rabbit-gray.png' }
};
const _markerCache = new Map();

// 图片按 512 母版标定：主体底部在 y=238/256、主体占高 0.859。
// 目标逻辑高度 22 单位 → 整图边长 25.6，左上角 (-12.8, -23.8)。
const MARKER_SIDE = 25.6;
const MARKER_TOP = -23.8;

function getMarkerImg(kind, same, onload) {
  const src = MARKER_IMG[kind][same ? 'gold' : 'gray'];
  let img = _markerCache.get(src);
  if (!img) {
    img = new Image();
    img.onload = onload;
    img.onerror = () => { img.failed = true; };
    _markerCache.set(src, img);
    img.src = src;
  }
  return img;
}
const MAX_ZOOM = 13;

/* 昼 / 夜两套画布配色。页面用 <html data-theme> 标记，这里只负责“画什么颜色”。 */
const PALETTE = {
  day: {
    paper: '#E9DDBF',
    cityDot: 'rgba(44, 36, 25, 0.5)',
    cityLabel: 'rgba(44, 36, 25, 0.6)',
    clusterSame: 'rgba(176, 138, 79, 0.92)',
    clusterOther: 'rgba(72, 62, 48, 0.62)',
    clusterStroke: 'rgba(44, 36, 25, 0.65)',
    clusterText: '#FBF3E2',
    markerGlow: 'rgba(176, 138, 79, 0.16)',
    selStroke: 'rgba(140, 59, 43, 0.9)',
    meDot: '#8C3B2B',
    umbrellaSame: '#B08A4F',
    umbrellaOther: '#8A7F6D',
    tileFilter: 'sepia(0.28) saturate(0.82) contrast(0.94) brightness(1.03)',
    radarStroke: 'rgba(169, 85, 31, 0.5)',
    radarSoft: 'rgba(169, 85, 31, 0.26)',
    radarText: 'rgba(74, 62, 51, 0.88)',
    radarHalo: 'rgba(255, 250, 238, 0.92)',
    radarCenter: '#A9551F'
  },
  night: {
    paper: '#0B0E0E',
    cityDot: 'rgba(187, 168, 147, 0.38)',
    cityLabel: 'rgba(187, 168, 147, 0.5)',
    clusterSame: 'rgba(200, 161, 100, 0.9)',
    clusterOther: 'rgba(109, 116, 110, 0.6)',
    clusterStroke: 'rgba(237, 226, 210, 0.35)',
    clusterText: '#0B0E0E',
    markerGlow: 'rgba(219, 111, 57, 0.2)',
    selStroke: 'rgba(219, 111, 57, 0.85)',
    meDot: '#DB6F39',
    umbrellaSame: '#D98C52',
    umbrellaOther: '#6D746E',
    tileFilter: 'invert(1) hue-rotate(180deg) saturate(0.42) brightness(0.92) contrast(1.05)',
    radarStroke: 'rgba(219, 111, 57, 0.42)',
    radarSoft: 'rgba(219, 111, 57, 0.22)',
    radarText: 'rgba(187, 168, 147, 0.75)',
    radarHalo: 'rgba(7, 9, 9, 0.85)',
    radarCenter: '#DB6F39'
  }
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

// 城市名重要性（越靠前越优先显示，其余排后面）
const LABEL_PRIORITY = [
  '北京', '上海', '广州', '深圳', '成都', '杭州', '武汉', '西安', '南京', '重庆',
  '天津', '苏州', '长沙', '郑州', '青岛', '沈阳', '大连', '哈尔滨', '长春', '济南',
  '合肥', '福州', '厦门', '南昌', '昆明', '贵阳', '南宁', '海口', '兰州', '西宁',
  '银川', '乌鲁木齐', '拉萨', '呼和浩特', '太原', '石家庄', '宁波', '温州'
];

export function project(lat, lng, zoom) {
  const size = TILE * Math.pow(2, zoom);
  const x = ((lng + 180) / 360) * size;
  const s = Math.sin(rad(clamp(lat, -85.05, 85.05)));
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * size;
  return { x, y };
}

export function unproject(x, y, zoom) {
  const size = TILE * Math.pow(2, zoom);
  const lng = (x / size) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / size;
  const lat = deg(Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))));
  return { lat, lng };
}

export class PaperMap {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.center = opts.center || { lat: 34.2, lng: 108.9 };
    this.zoom = (opts.zoom === null || opts.zoom === undefined) ? 4 : opts.zoom;
    this.targetZoom = this.zoom;
    this.markers = [];
    this.cities = opts.cities || [];
    this.clusters = [];
    this.hover = null;
    this.selected = null;
    this.radar = null;   // { lat, lng, km, label }
    this.tileUrl = opts.tileUrl || null; // (z,x,y,layer) => url
    this.theme = opts.theme
      || (typeof document !== 'undefined'
        && document.documentElement.getAttribute('data-theme') === 'night' ? 'night' : 'day');
    this.options = Object.assign(
      { labels: true, rabbits: true, sameOnly: false },
      opts.options || {}
    );
    this.tileCache = new Map();
    this.tileBaked = new Map();
    this.dragging = false;
    this.moved = 0;
    this.onClick = opts.onClick || (() => {});
    this.onMarkerClick = opts.onMarkerClick || (() => {});
    this.onViewChange = opts.onViewChange || (() => {});
    this._bind();
    this.resize();
    this._loop();
  }

  setTileUrl(fn) { this.tileUrl = fn; this.tileCache.clear(); this.dirty = true; }
  setTheme(theme) {
    if (theme !== 'night' && theme !== 'day') return;
    if (this.theme === theme) return;
    this.theme = theme;
    this.dirty = true;
  }
  setCities(cities) { this.cities = cities; this.dirty = true; }
  setMarkers(list) { this.markers = list || []; this.dirty = true; }
  setSelected(id) { this.selected = id; this.dirty = true; }
  setOptions(patch) { Object.assign(this.options, patch || {}); this.dirty = true; }
  setRadar(r) {
    this.radar = r && r.km > 0 ? r : null;
    this.dirty = true;
  }
  getOptions() { return { ...this.options }; }
  getView() { return { center: this.center, zoom: this.zoom }; }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    this.w = rect.width;
    this.h = rect.height;
    this.dpr = dpr;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.dirty = true;
  }

  toScreen(lat, lng) {
    const c = project(this.center.lat, this.center.lng, this.zoom);
    const p = project(lat, lng, this.zoom);
    return { x: p.x - c.x + this.w / 2, y: p.y - c.y + this.h / 2 };
  }

  toLatLng(sx, sy) {
    const c = project(this.center.lat, this.center.lng, this.zoom);
    return unproject(c.x + sx - this.w / 2, c.y + sy - this.h / 2, this.zoom);
  }

  flyTo(lat, lng, zoom = this.zoom) {
    this.center = { lat, lng };
    this.zoom = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
    this.targetZoom = this.zoom;
    this.dirty = true;
  }

  /** 以视图中心为锚点缩放 */
  zoomBy(delta) {
    this.targetZoom = clamp(this.targetZoom + delta, MIN_ZOOM, MAX_ZOOM);
    this.dirty = true;
  }

  /** 回到全国视野 */
  resetView() {
    this.flyTo(34.2, 108.9, 4.6);
  }

  /** 以某个屏幕点为锚缩放 */
  _applyZoom(sx, sy, z, instant = true) {
    const nz = clamp(z, MIN_ZOOM, MAX_ZOOM);
    const before = this.toLatLng(sx, sy);
    const cp = project(before.lat, before.lng, nz);
    const next = unproject(cp.x - (sx - this.w / 2), cp.y - (sy - this.h / 2), nz);
    this.center = { lat: next.lat, lng: next.lng };
    this.targetZoom = nz;
    if (instant) this.zoom = nz;
    this.dirty = true;
  }

  _bind() {
    const c = this.canvas;
    let last = null;
    this.pointers = new Map();
    this.pinch = null;
    this.tapTimer = 0;
    this.lastTap = null;

    const emitTap = (clientX, clientY) => {
      const rect = c.getBoundingClientRect();
      const mx = clientX - rect.left;
      const my = clientY - rect.top;
      const hit = this._hit(mx, my);
      if (hit) {
        if (hit.type === 'cluster') {
          this.flyTo(hit.lat, hit.lng, Math.min(this.zoom + 1.6, MAX_ZOOM));
        } else {
          this.selected = hit.marker.id;
          this.onMarkerClick(hit.marker);
        }
      } else {
        const ll = this.toLatLng(mx, my);
        this.onClick(ll.lat, ll.lng);
      }
      this.dirty = true;
    };

    c.addEventListener('pointerdown', (e) => {
      try { c.setPointerCapture(e.pointerId); } catch { /* 老浏览器 */ }
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.pointers.size === 1) {
        this.dragging = true;
        this.moved = 0;
        this.pinch = null;
        last = { x: e.clientX, y: e.clientY };
      } else if (this.pointers.size === 2) {
        // 进入双指捏合
        this.dragging = false;
        const [a, b] = [...this.pointers.values()];
        const rect = c.getBoundingClientRect();
        const mid = { x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top };
        this.pinch = {
          dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
          zoom: this.targetZoom,
          anchor: this.toLatLng(mid.x, mid.y)
        };
      }
    });

    c.addEventListener('pointermove', (e) => {
      if (this.pointers.has(e.pointerId)) {
        this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }

      // 双指缩放：以两指中点为锚
      if (this.pointers.size >= 2 && this.pinch) {
        const [a, b] = [...this.pointers.values()];
        const rect = c.getBoundingClientRect();
        const mx = (a.x + b.x) / 2 - rect.left;
        const my = (a.y + b.y) / 2 - rect.top;
        const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        const z = clamp(this.pinch.zoom + Math.log2(dist / this.pinch.dist), MIN_ZOOM, MAX_ZOOM);
        this.zoom = z;
        this.targetZoom = z;
        const cp = project(this.pinch.anchor.lat, this.pinch.anchor.lng, z);
        const next = unproject(cp.x - (mx - this.w / 2), cp.y - (my - this.h / 2), z);
        this.center = { lat: clamp(next.lat, -85, 85), lng: ((next.lng + 540) % 360) - 180 };
        this.moved = 999;
        this.dirty = true;
        return;
      }

      const rect = c.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;

      if (this.dragging && last) {
        const dx = e.clientX - last.x;
        const dy = e.clientY - last.y;
        this.moved += Math.abs(dx) + Math.abs(dy);
        const cp = project(this.center.lat, this.center.lng, this.zoom);
        const next = unproject(cp.x - dx, cp.y - dy, this.zoom);
        this.center = { lat: clamp(next.lat, -80, 80), lng: ((next.lng + 540) % 360) - 180 };
        last = { x: e.clientX, y: e.clientY };
        this.dirty = true;
      } else {
        this.hover = this._hit(mx, my);
        c.style.cursor = this.hover ? 'pointer' : 'grab';
        this.dirty = true;
      }
    });

    const endPointer = (e, cancelled) => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinch = null;
      if (this.pointers.size > 0) return;

      const wasDrag = this.moved > 6;
      this.dragging = false;
      last = null;
      c.style.cursor = 'grab';
      if (cancelled) { this.moved = 0; return; }
      if (wasDrag) { this.moved = 0; return; }

      const now = Date.now();
      // 双击放大
      if (this.lastTap
        && now - this.lastTap.t < 320
        && Math.hypot(e.clientX - this.lastTap.x, e.clientY - this.lastTap.y) < 30) {
        clearTimeout(this.tapTimer);
        this.lastTap = null;
        const rect = c.getBoundingClientRect();
        this._applyZoom(e.clientX - rect.left, e.clientY - rect.top, this.targetZoom + 1, true);
        this.moved = 0;
        return;
      }

      // 触屏：先等 240ms，确认不是双击再当作点击（避免双击第一下就弹落点框）
      if (e.pointerType === 'touch') {
        const { clientX, clientY } = e;
        clearTimeout(this.tapTimer);
        this.tapTimer = setTimeout(() => emitTap(clientX, clientY), 240);
        this.lastTap = { x: clientX, y: clientY, t: now };
      } else {
        emitTap(e.clientX, e.clientY);
        this.lastTap = null;
      }
      this.moved = 0;
    };

    c.addEventListener('pointerup', (e) => endPointer(e, false));
    c.addEventListener('pointercancel', (e) => endPointer(e, true));

    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rect = c.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const delta = -e.deltaY * 0.0018;
      const before = this.toLatLng(mx, my);
      const nz = clamp(this.targetZoom + delta, MIN_ZOOM, MAX_ZOOM);
      this.targetZoom = nz;
      const cp = project(before.lat, before.lng, nz);
      const next = unproject(cp.x - (mx - this.w / 2), cp.y - (my - this.h / 2), nz);
      this.center = { lat: next.lat, lng: next.lng };
      this.dirty = true;
    }, { passive: false });

    window.addEventListener('resize', () => this.resize());
    window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 260));
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', () => this.resize());
    }
  }

  _hit(sx, sy) {
    if (this.zoom < 6) {
      for (const cl of this.clusters) {
        if (Math.hypot(cl.x - sx, cl.y - sy) < 22) return { type: 'cluster', ...cl };
      }
      return null;
    }
    for (const m of this.markers) {
      const p = this.toScreen(m.lat, m.lng);
      if (Math.hypot(p.x - sx, p.y - sy) < 20) return { type: 'marker', marker: m };
    }
    return null;
  }

  _loop() {
    const step = () => {
      if (Math.abs(this.targetZoom - this.zoom) > 0.001) {
        this.zoom += (this.targetZoom - this.zoom) * 0.18;
        if (Math.abs(this.targetZoom - this.zoom) < 0.002) this.zoom = this.targetZoom;
        this.dirty = true;
      }
      if (this.dirty) {
        this.dirty = false;
        this._draw();
        this.onViewChange(this.getView());
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  _draw() {
    const { ctx, w, h } = this;
    const P = PALETTE[this.theme] || PALETTE.day;
    ctx.save();
    ctx.clearRect(0, 0, w, h);

    const geo = (typeof window !== 'undefined' && window.__JR_GEO) || null;
    if (this.tileUrl) {
      // 有瓦片就画瓦片：昼版原色，夜版压暗。细节（省界/地名/道路）和天地图一致，
      // 这样夜里也能看清位置、把伞放准。
      ctx.fillStyle = this.theme === 'night' ? '#0A0D0D' : P.paper;
      ctx.fillRect(0, 0, w, h);
      this._drawTiles();
      if (this.theme === 'night') this._nightWash();
    } else if (this.theme === 'night') {
      if (!geo) {
        // 第一次要画星图：把地理数据拉回来，先铺深色纸面，回来再补画
        loadGeo().then((ok) => { if (ok) this.dirty = true; });
        ctx.fillStyle = '#060809';
        ctx.fillRect(0, 0, w, h);
      } else {
        this._drawChart();
      }
    } else {
      ctx.fillStyle = P.paper;
      ctx.fillRect(0, 0, w, h);
    }
    // 瓦片自带地名，不再重复画城市名，避免地名叠字
    if (!this.tileUrl && this.options.labels) this._drawCities();
    this._drawRadar();
    this._drawMarkers();
    ctx.restore();
  }

  /* 夜版叠在瓦片上的一层：压暗 + 一角铜色暖光 */
  _nightWash() {
    const { ctx, w, h } = this;
    ctx.save();
    const wash = ctx.createLinearGradient(0, 0, 0, h);
    wash.addColorStop(0, 'rgba(7, 9, 9, 0.16)');
    wash.addColorStop(0.5, 'rgba(9, 13, 15, 0.10)');
    wash.addColorStop(1, 'rgba(5, 7, 7, 0.22)');
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, w, h);
    const copper = ctx.createRadialGradient(w * 0.78, h * 0.86, 20, w * 0.78, h * 0.86, w * 0.8);
    copper.addColorStop(0, 'rgba(181, 88, 41, 0.12)');
    copper.addColorStop(1, 'rgba(181, 88, 41, 0)');
    ctx.fillStyle = copper;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  /* 夜版星图：只用公有领域的 Natural Earth 海岸线，不画任何行政边界 */
  _drawChart() {
    const { ctx, w, h } = this;
    const geo = window.__JR_GEO;
    const sea = ctx.createLinearGradient(0, 0, 0, h);
    sea.addColorStop(0, '#060809');
    sea.addColorStop(0.55, '#090D0F');
    sea.addColorStop(1, '#050707');
    ctx.fillStyle = sea;
    ctx.fillRect(0, 0, w, h);

    // 轨道弧：两根半径远大于视口的圆
    ctx.save();
    ctx.strokeStyle = 'rgba(219, 111, 57, 0.075)';
    ctx.lineWidth = 1;
    for (const s of [
      { cx: w * 0.12, cy: h * 1.05, r: h * 0.92 },
      { cx: w * 0.72, cy: h * -0.62, r: h * 1.2 },
    ]) {
      ctx.beginPath();
      ctx.arc(s.cx, s.cy, s.r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // 陆地
    const project1 = (lng, lat) => {
      const p = this.toScreen(lat, lng);
      return p;
    };
    ctx.save();
    ctx.beginPath();
    for (const ring of geo.land) {
      if (!ring || ring.length < 3) continue;
      for (let i = 0; i < ring.length; i++) {
        const q = project1(ring[i][0], ring[i][1]);
        if (i === 0) ctx.moveTo(q.x, q.y);
        else ctx.lineTo(q.x, q.y);
      }
      ctx.closePath();
    }
    ctx.fillStyle = '#191412';
    ctx.fill('evenodd');
    ctx.strokeStyle = 'rgba(219, 111, 57, 0.34)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    // 国界：更淡的一层
    ctx.save();
    ctx.strokeStyle = 'rgba(187, 168, 147, 0.26)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const line of geo.borders) {
      if (!line || line.length < 2) continue;
      for (let i = 0; i < line.length; i++) {
        const q = project1(line[i][0], line[i][1]);
        if (i === 0) ctx.moveTo(q.x, q.y);
        else ctx.lineTo(q.x, q.y);
      }
    }
    ctx.stroke();
    ctx.restore();

    // 省级界线：比国界更淡，但要有，否则夜里看地图没有行政区划
    const admin1 = (typeof window !== 'undefined' && window.__JR_ADMIN1) || null;
    if (admin1) {
      ctx.save();
      ctx.strokeStyle = 'rgba(187, 168, 147, 0.34)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const line of admin1) {
        if (!line || line.length < 2) continue;
        for (let i = 0; i < line.length; i++) {
          const q = project1(line[i][0], line[i][1]);
          if (i === 0) ctx.moveTo(q.x, q.y);
          else ctx.lineTo(q.x, q.y);
        }
      }
      ctx.stroke();
      ctx.restore();
    }

    // 经纬网
    ctx.save();
    ctx.lineWidth = 1;
    for (let lng = 0; lng <= 180; lng += 5) {
      const p0 = project1(lng, 80);
      const p1 = project1(lng, -60);
      if (p0.x < -40 || p0.x > w + 40) continue;
      ctx.strokeStyle = lng % 20 === 0 ? 'rgba(187, 168, 147, 0.07)' : 'rgba(187, 168, 147, 0.035)';
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }
    for (let lat = -60; lat <= 80; lat += 5) {
      const p0 = project1(-180, lat);
      const p1 = project1(180, lat);
      const py = p0.y;
      if (py < -40 || py > h + 40) continue;
      ctx.strokeStyle = lat % 20 === 0 ? 'rgba(187, 168, 147, 0.07)' : 'rgba(187, 168, 147, 0.035)';
      ctx.beginPath();
      ctx.moveTo(0, py);
      ctx.lineTo(w, py);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawTiles() {
    const { ctx, w, h } = this;
    const zi = clamp(Math.round(this.zoom), 3, 17);
    const scale = Math.pow(2, this.zoom - zi);
    const centerPx = project(this.center.lat, this.center.lng, zi);
    const n = Math.pow(2, zi);
    const halfW = w / 2 / scale;
    const halfH = h / 2 / scale;
    const x0 = Math.floor((centerPx.x - halfW) / TILE);
    const x1 = Math.floor((centerPx.x + halfW) / TILE);
    const y0 = Math.floor((centerPx.y - halfH) / TILE);
    const y1 = Math.floor((centerPx.y + halfH) / TILE);
    const size = TILE * scale;

    ctx.imageSmoothingEnabled = true;
    for (let ty = y0; ty <= y1; ty++) {
      if (ty < 0 || ty >= n) continue;
      for (let tx = x0; tx <= x1; tx++) {
        const wx = ((tx % n) + n) % n;
        const px = (tx * TILE - centerPx.x) * scale + w / 2;
        const py = (ty * TILE - centerPx.y) * scale + h / 2;
        this._tile('vec', zi, wx, ty, px, py, size);
        this._tile('cva', zi, wx, ty, px, py, size);
      }
    }
  }

  _tile(layer, z, x, y, px, py, size) {
    const key = `${layer}/${z}/${x}/${y}`;
    let img = this.tileCache.get(key);
    if (!img) {
      img = new Image();
      // 不设 crossOrigin：不需要读像素，设了反而会被 CORS 预检卡住
      img.onload = () => { this.dirty = true; };
      img.onerror = () => { this.tileCache.set(key, 'err'); this.dirty = true; };
      img.src = this.tileUrl(z, x, y, layer);
      this.tileCache.set(key, img);
    }
    if (img === 'err' || !img.complete || img.naturalWidth === 0) {
      return;
    }
    const P = PALETTE[this.theme] || PALETTE.day;
    let bitmap = img;
    if (P.tileFilter !== 'none') {
      // 滤镜烘到离屏 canvas：每块只算一次，主画布上不再挂 ctx.filter
      // （主画布上直接挂 filter 会把整块图压成黑的，而且每帧重算很慢）
      const bakeKey = key + '|' + this.theme;
      bitmap = this.tileBaked.get(bakeKey);
      if (!bitmap) {
        const off = document.createElement('canvas');
        off.width = 256;
        off.height = 256;
        const octx = off.getContext('2d');
        octx.filter = P.tileFilter;
        octx.drawImage(img, 0, 0, 256, 256);
        octx.filter = 'none';
        bitmap = off;
        if (this.tileBaked.size > 240) this.tileBaked.clear();
        this.tileBaked.set(bakeKey, off);
      }
    }
    this.ctx.drawImage(bitmap, px, py, size + 0.6, size + 0.6);
  }

  _drawCities() {
    if (this.zoom < 3.6) return;
    const { ctx, w, h } = this;
    ctx.save();
    ctx.font = '12px "Songti SC", "Noto Serif SC", "SimSun", serif';
    ctx.textAlign = 'center';

    // 夜版只给"重要城市"打点，否则整张图会变成一片麻点
    const pool = this.theme === 'night'
      ? this.cities.filter((c) => LABEL_PRIORITY.some((n) => c.name && c.name.indexOf(n) === 0))
      : this.cities;
    const pts = [];
    for (const c of pool) {
      const p = this.toScreen(c.lat, c.lng);
      if (p.x < -40 || p.x > w + 40 || p.y < -20 || p.y > h + 20) continue;
      pts.push({ c, x: p.x, y: p.y });
    }

    // 先点
    for (const p of pts) {
      ctx.beginPath();
      ctx.fillStyle = (PALETTE[this.theme] || PALETTE.day).cityDot;
      ctx.arc(p.x, p.y, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
    if (this.zoom <= 4.2) { ctx.restore(); return; }

    // 再标签：按重要性排序 + 碰撞检测，避免长三角一堆地名糊在一起
    const prio = (name) => {
      const i = LABEL_PRIORITY.indexOf(name);
      return i === -1 ? 999 : i;
    };
    pts.sort((a, b) => prio(a.c.name) - prio(b.c.name));
    if (this.theme === 'night') pts.length = Math.min(pts.length, 18);

    const taken = [];
    const hit = (r) => taken.some((t) =>
      r.x - r.w / 2 < t.x + t.w / 2 && r.x + r.w / 2 > t.x - t.w / 2 &&
      r.y - r.h < t.y + t.h && r.y > t.y - t.h);

    for (const p of pts) {
      const text = p.c.name;
      const tw = ctx.measureText(text).width + 6;
      const rect = { x: p.x, y: p.y - 7, w: tw, h: 13 };
      if (hit(rect)) continue;
      taken.push(rect);
      ctx.fillStyle = (PALETTE[this.theme] || PALETTE.day).cityLabel;
      ctx.fillText(text, p.x, p.y - 7);
    }
    ctx.restore();
  }

  /* 雷达：以搜索中心为圆心画两圈距离环（半径来自 /api/map/around 的 radiusKm） */
  _drawRadar() {
    const r = this.radar;
    if (!r || !(r.km > 0)) return;
    const { ctx } = this;
    const p = this.toScreen(r.lat, r.lng);
    const scale = TILE * Math.pow(2, this.zoom);
    const pxPerDeg = scale / 360;
    const kmPerDeg = 111.32 * Math.cos(rad(r.lat));
    const px = (km) => (km / kmPerDeg) * pxPerDeg;
    const P = PALETTE[this.theme] || PALETTE.day;
    const R = px(r.km);
    if (!isFinite(R) || R < 10) return;

    const halo = (text, tx, ty) => {
      ctx.save();
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = P.radarHalo;
      ctx.strokeText(text, tx, ty);
      ctx.restore();
    };

    ctx.save();
    ctx.beginPath();
    ctx.arc(p.x, p.y, R, 0, Math.PI * 2);
    ctx.strokeStyle = P.radarStroke;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(p.x, p.y, R / 2, 0, Math.PI * 2);
    ctx.strokeStyle = P.radarSoft;
    ctx.stroke();

    for (let a = 0; a < 360; a += 10) {
      const t = rad(a);
      const len = a % 30 === 0 ? 6 : 3;
      ctx.beginPath();
      ctx.moveTo(p.x + Math.cos(t) * (R - len), p.y + Math.sin(t) * (R - len));
      ctx.lineTo(p.x + Math.cos(t) * R, p.y + Math.sin(t) * R);
      ctx.strokeStyle = P.radarSoft;
      ctx.stroke();
    }

    ctx.font = '9px "Bodoni Moda", "Times New Roman", serif';
    ctx.fillStyle = P.radarText;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const ox = p.x + R * 0.707 + 5;
    const oy = p.y - R * 0.707;
    const outerLabel = `${r.km} KM`;
    halo(outerLabel, ox, oy);
    ctx.fillText(outerLabel, ox, oy);
    if (R / 2 > 34) {
      const ix = p.x + (R / 2) * 0.707 + 4;
      const iy = p.y - (R / 2) * 0.707;
      const innerLabel = `${Math.round(r.km / 2)} KM`;
      halo(innerLabel, ix, iy);
      ctx.fillText(innerLabel, ix, iy);
    }

    ctx.beginPath();
    ctx.moveTo(p.x, p.y - 5);
    ctx.lineTo(p.x + 5, p.y);
    ctx.lineTo(p.x, p.y + 5);
    ctx.lineTo(p.x - 5, p.y);
    ctx.closePath();
    ctx.fillStyle = P.radarCenter;
    ctx.fill();

    if (r.label) {
      ctx.font = '11.5px "Songti SC", "Noto Serif CJK SC", serif';
      ctx.fillStyle = P.radarText;
      halo(r.label, p.x + 11, p.y - 11);
      ctx.fillText(r.label, p.x + 11, p.y - 11);
    }
    ctx.restore();
  }

  _drawMarkers() {
    const { ctx, w, h } = this;
    const visible = [];
    const pool = this.markers.filter((m) =>
      (this.options.rabbits || m.kind !== 'rabbit') &&
      (!this.options.sameOnly || m.sameServer || m.isMine));
    for (const m of pool) {
      const p = this.toScreen(m.lat, m.lng);
      if (p.x < -30 || p.x > w + 30 || p.y < -30 || p.y > h + 30) continue;
      visible.push({ ...m, _x: p.x, _y: p.y });
    }

    if (this.zoom < 6) {
      const cell = 64;
      const grid = new Map();
      for (const m of visible) {
        const k = `${Math.floor(m._x / cell)}:${Math.floor(m._y / cell)}`;
        const g = grid.get(k);
        if (g) { g.items.push(m); }
        else grid.set(k, { x: m._x, y: m._y, lat: m.lat, lng: m.lng, items: [m] });
      }
      this.clusters = [...grid.values()];
      for (const g of this.clusters) {
        const n = g.items.length;
        const same = g.items.filter((i) => i.sameServer).length;
        const r = Math.min(9 + Math.sqrt(n) * 2.6, 22);
        ctx.beginPath();
        const PC = PALETTE[this.theme] || PALETTE.day;
        ctx.fillStyle = same > 0 ? PC.clusterSame : PC.clusterOther;
        ctx.strokeStyle = PC.clusterStroke;
        ctx.lineWidth = 1.2;
        ctx.arc(g.x, g.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = (same > 0 || this.theme === 'day')
          ? (PALETTE[this.theme] || PALETTE.day).clusterText
          : 'rgba(237, 226, 210, 0.72)';
        ctx.font = `600 ${n > 99 ? 10 : 11}px "Songti SC", serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(n > 999 ? '999+' : String(n), g.x, g.y + 0.5);
      }
      return;
    }

    this.clusters = [];
    for (const m of visible) this._drawOne(m);
  }

  _drawOne(m) {
    const { ctx } = this;
    const x = m._x;
    const y = m._y;
    const isMe = m.isMine;
    const same = m.sameServer;
    const sel = this.selected === m.id;
    const hovered = !!(this.hover && this.hover.type === 'marker' && this.hover.marker.id === m.id);

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(ICON_SCALE, ICON_SCALE);

    const PM = PALETTE[this.theme] || PALETTE.day;
    if (same || isMe) {
      ctx.beginPath();
      ctx.fillStyle = PM.markerGlow;
      ctx.arc(0, -6, 13, 0, Math.PI * 2);
      ctx.fill();
    }
    if (sel || hovered) {
      ctx.beginPath();
      ctx.strokeStyle = PM.selStroke;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([3, 3]);
      ctx.arc(0, -6, 15, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const kind = m.kind === 'rabbit' ? 'rabbit' : 'umbrella';
    const mimg = getMarkerImg(kind, same, () => { this.dirty = true; });
    if (mimg.complete && mimg.naturalWidth > 0 && !mimg.failed) {
      ctx.drawImage(mimg, -MARKER_SIDE / 2, MARKER_TOP, MARKER_SIDE, MARKER_SIDE);
    } else if (kind === 'rabbit') {
      drawRabbit(ctx, same);      // 图片未就绪时的兜底
    } else {
      drawUmbrella(ctx, same ? PM.umbrellaSame : PM.umbrellaOther, same);
    }

    if (isMe) {
      ctx.beginPath();
      ctx.fillStyle = PM.meDot;
      ctx.arc(0, -22, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawUmbrella(ctx, color, strong) {
  ctx.save();
  ctx.lineWidth = 1.1;
  ctx.strokeStyle = 'rgba(44,36,25,0.8)';
  ctx.fillStyle = color;
  // 伞面
  ctx.beginPath();
  ctx.moveTo(-8, -6);
  ctx.quadraticCurveTo(-8, -17, 0, -17);
  ctx.quadraticCurveTo(8, -17, 8, -6);
  ctx.quadraticCurveTo(4, -9, 0, -6);
  ctx.quadraticCurveTo(-4, -9, -8, -6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // 伞杆
  ctx.beginPath();
  ctx.moveTo(0, -17);
  ctx.lineTo(0, 1);
  ctx.quadraticCurveTo(0, 5, 3.5, 5);
  ctx.stroke();
  if (strong) {
    ctx.beginPath();
    ctx.fillStyle = 'rgba(251, 243, 226, 0.55)';
    ctx.arc(-2.6, -10, 1.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function capsule(ctx, x1, y1, x2, y2, r) {
  const a = Math.atan2(y2 - y1, x2 - x1);
  ctx.beginPath();
  ctx.arc(x1, y1, r, a + Math.PI / 2, a - Math.PI / 2);
  ctx.arc(x2, y2, r, a - Math.PI / 2, a + Math.PI / 2);
  ctx.closePath();
}

// 金兔子：一只正面兔子头像的铜牌（独一律的简化造型）
// 坐标与 scripts/rabbit-preview.py 完全一致，改了要两边一起改
function drawRabbit(ctx, strong) {
  const ink = strong ? 'rgba(44, 36, 25, 0.88)' : 'rgba(44, 36, 25, 0.6)';
  const grad = ctx.createLinearGradient(0, -18, 0, 1);
  if (strong) {
    grad.addColorStop(0, '#F7DFA6');
    grad.addColorStop(0.45, '#DDB268');
    grad.addColorStop(1, '#A0702C');
  } else {
    grad.addColorStop(0, '#D2C9B6');
    grad.addColorStop(0.45, '#A79C88');
    grad.addColorStop(1, '#7A7163');
  }
  const innerEar = strong ? 'rgba(255, 246, 222, 0.62)' : 'rgba(255, 255, 255, 0.16)';

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // 落点投影
  ctx.beginPath();
  ctx.fillStyle = 'rgba(44, 36, 25, 0.13)';
  ctx.ellipse(0, 0.9, 4.8, 1.15, 0, 0, Math.PI * 2);
  ctx.fill();

  // 两只耳朵：先画深色描边，再叠金色
  for (const s of [-1, 1]) {
    ctx.fillStyle = ink;
    capsule(ctx, s * 2.3, -9.2, s * 2.9, -18.4, 1.75 + 0.72);
    ctx.fill();
    ctx.fillStyle = grad;
    capsule(ctx, s * 2.3, -9.2, s * 2.9, -18.4, 1.75);
    ctx.fill();
    ctx.fillStyle = innerEar;
    capsule(ctx, s * 2.3, -10.0, s * 2.8, -17.2, 0.75);
    ctx.fill();
  }

  // 脸
  ctx.beginPath();
  ctx.fillStyle = grad;
  ctx.ellipse(0, -6.5, 5.9, 5.9, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 0.7;
  ctx.stroke();

  // 眼睛
  ctx.beginPath();
  ctx.fillStyle = ink;
  ctx.ellipse(-2.05, -7.2, 0.8, 0.9, 0, 0, Math.PI * 2);
  ctx.ellipse(2.05, -7.2, 0.8, 0.9, 0, 0, Math.PI * 2);
  ctx.fill();

  // 鼻子
  ctx.beginPath();
  ctx.fillStyle = 'rgba(140, 59, 43, 0.9)';
  ctx.moveTo(0, -5.3);
  ctx.lineTo(-0.7, -4.4);
  ctx.lineTo(0.7, -4.4);
  ctx.closePath();
  ctx.fill();

  // 嘴
  ctx.beginPath();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 0.45;
  ctx.moveTo(0, -4.3);
  ctx.lineTo(0, -3.8);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(0, -4.1, 1.6, 0.9, 0, 0.35, Math.PI - 0.35);
  ctx.stroke();

  ctx.restore();
}
/* ============================================================
   9友地图 · 昼 / 夜 主题开关
   ------------------------------------------------------------
   设计约定：
   - 默认按本地时间自动：7:00–18:00 昼版，其余夜版。
   - 用户手动切过就记住（localStorage: jr.theme = 'day' | 'night'）。
   - 只有本文件 + theme.css 参与，style.css 不被改写；
     要回滚：把 index.html 里的这两行删掉，或 localStorage.removeItem('jr.theme')
     再强制 data-theme 清空即可回到旧界面。
   ============================================================ */

(function () {
  var STORE_KEY = 'jr.theme';
  var DAY_FROM = 7;    // 含
  var DAY_TO = 18;     // 不含

  function stored() {
    try {
      var v = localStorage.getItem(STORE_KEY);
      return v === 'day' || v === 'night' || v === 'classic' ? v : null;
    } catch (e) { return null; }
  }

  function autoTheme(d) {
    var h = (d || new Date()).getHours();
    return h >= DAY_FROM && h < DAY_TO ? 'day' : 'night';
  }

  function urlTheme() {
    try {
      var q = new URLSearchParams(location.search).get('theme');
      return q === 'day' || q === 'night' || q === 'classic' ? q : null;
    } catch (e) { return null; }
  }

  function current() {
    return urlTheme() || stored() || autoTheme();
  }

  function paint(theme) {
    var root = document.documentElement;
    if (theme === 'classic') {
      // 应急档：摘掉主题标记，theme.css 里所有规则都失效，等于回到旧界面
      root.removeAttribute('data-theme');
      root.style.colorScheme = 'light';
      var m0 = document.querySelector('meta[name="theme-color"]');
      if (m0) m0.setAttribute('content', '#EFE4CC');
      try { window.dispatchEvent(new CustomEvent('jr:theme', { detail: { theme: 'classic' } })); } catch (e) {}
      return;
    }
    root.setAttribute('data-theme', theme);
    root.style.colorScheme = theme === 'day' ? 'light' : 'dark';

    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'day' ? '#EFE4CC' : '#070909');

    var cs = document.querySelector('meta[name="color-scheme"]');
    if (cs) cs.setAttribute('content', theme === 'day' ? 'light' : 'dark');

    try {
      window.dispatchEvent(new CustomEvent('jr:theme', { detail: { theme: theme } }));
    } catch (e) {
      var ev = document.createEvent('CustomEvent');
      ev.initCustomEvent('jr:theme', false, false, { theme: theme });
      window.dispatchEvent(ev);
    }
  }

  var api = {
    get: current,
    auto: autoTheme,
    isStored: function () { return !!stored(); },
    set: function (theme, remember) {
      if (theme !== 'day' && theme !== 'night' && theme !== 'classic') return api.get();
      try {
        if (remember === false) localStorage.removeItem(STORE_KEY);
        else localStorage.setItem(STORE_KEY, theme);
      } catch (e) { /* 隐私模式里就只在本次生效 */ }
      paint(theme);
      return theme;
    },
    toggle: function () {
      return api.set(api.get() === 'day' ? 'night' : 'day', true);
    },
    reset: function () {
      try { localStorage.removeItem(STORE_KEY); } catch (e) {}
      paint(autoTheme());
      return api.get();
    }
  };

  window.JRTheme = api;
  paint(current());

  // 跨过 7:00 / 18:00 时自动换一次（没手动锁过才换）
  setInterval(function () {
    if (api.isStored() || urlTheme()) return;
    var next = autoTheme();
    if (document.documentElement.getAttribute('data-theme') !== next) paint(next);
  }, 60 * 1000);
})();

/* ==========================================================================
   ChronoGlass — Interactive 5-Minute macOS Calendar & Neon Pins Engine
   Time range: 08:00 (480m) -> 00:00 (1440m), step = 5 minutes (192 slots)
   ========================================================================== */

(() => {
  'use strict';

  const DAY_START_MIN = 8 * 60;   // 08:00 = 480
  const DAY_END_MIN   = 24 * 60;  // 00:00 = 1440
  const STEP_MIN      = 5;        // Every 5 minutes
  const TOTAL_MIN     = DAY_END_MIN - DAY_START_MIN; // 960 min (16 hours)
  const TOTAL_SLOTS   = TOTAL_MIN / STEP_MIN;        // 192 slots of 5 min

  const STORAGE_KEY    = 'chronoglass_mac_state_v1';
  const SCHEMA_VERSION = 2;
  const ZOOM_MIN = 6;
  const ZOOM_MAX = 42;
  const ZOOM_DEFAULT = 16;
  const HISTORY_LIMIT = 100;
  const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

  const IS_ELECTRON = /Electron\//.test(navigator.userAgent);
  const IS_MAC = /Mac/i.test(navigator.platform || navigator.userAgent);
  // Native macOS shell (Swift + WKWebView): saves through the bridge and feeds the widget
  const nativeBridge = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.chronoglass;
  const IS_NATIVE = !!(window.__CHRONOGLASS_NATIVE__ && nativeBridge);
  const postNative = (msg) => { if (IS_NATIVE) { try { nativeBridge.postMessage(msg); } catch (e) { console.warn('bridge', e); } } };
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)');

  document.documentElement.classList.add('is-booting');
  document.documentElement.classList.toggle('is-electron', IS_ELECTRON);
  document.documentElement.classList.toggle('is-electron-mac', IS_ELECTRON && IS_MAC);
  document.documentElement.classList.toggle('is-native', IS_NATIVE);

  // Signature Neon Accents
  const NEON_THEMES = [
    { id: 'emerald', name: 'Фокус',      color: '#00f56b', glow: 'rgba(0, 245, 107, 0.48)', icon: '⚡' },
    { id: 'cyan',    name: 'Встреча',    color: '#00f2c3', glow: 'rgba(0, 242, 195, 0.48)', icon: '✦' },
    { id: 'lime',    name: 'Движение',   color: '#ccff00', glow: 'rgba(204, 255, 0, 0.46)', icon: '🏃' },
    { id: 'yellow',  name: 'Финансы',    color: '#ffe100', glow: 'rgba(255, 225, 0, 0.45)', icon: '★' },
    { id: 'orange',  name: 'Проект',     color: '#ff6200', glow: 'rgba(255, 98, 0, 0.48)',  icon: '◉' },
    { id: 'crimson', name: 'Личное',     color: '#ff1e5a', glow: 'rgba(255, 30, 90, 0.48)', icon: '♫' }
  ];

  const DEFAULT_TEMPLATES = [
    { id: 'tpl-focus',   category: 'Глубокий фокус',   defaultMin: 45, themeId: 'emerald' },
    { id: 'tpl-meet',    category: 'Созвон / Встреча', defaultMin: 30, themeId: 'cyan' },
    { id: 'tpl-walk',    category: 'Спорт / Прогулка', defaultMin: 60, themeId: 'lime' },
    { id: 'tpl-tasks',   category: 'Быстрые дела',     defaultMin: 20, themeId: 'yellow' },
    { id: 'tpl-create',  category: 'Контент / Запись', defaultMin: 50, themeId: 'orange' },
    { id: 'tpl-rest',    category: 'Отдых / Музыка',   defaultMin: 35, themeId: 'crimson' }
  ];

  const MONTHS_RU_GEN = [
    'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
    'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'
  ];
  const MONTHS_TITLE = [
    'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
    'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'
  ];
  const WEEKDAYS_RU = [
    'Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'
  ];

  // ==========================================================================
  // Helpers
  // ==========================================================================
  function toDateKey(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function parseDateKey(key) {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  function shiftDateKey(key, days) {
    const d = parseDateKey(key);
    d.setDate(d.getDate() + days);
    return toDateKey(d);
  }

  function getTodayKey() {
    return toDateKey(new Date());
  }

  function getNowMin() {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  }

  // Format minutes -> "8:00", "8:05", "13:25", "00:00"
  function formatTime(totalMin, padHour = false) {
    if (totalMin >= 1440) return '00:00';
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    const hStr = padHour ? String(h).padStart(2, '0') : String(h);
    return `${hStr}:${String(m).padStart(2, '0')}`;
  }

  // Format duration -> "1 ч 25 мин", "45 мин", "2 ч"
  function formatDurationRu(mins) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h === 0) return `${m} мин`;
    if (m === 0) return `${h} ч`;
    return `${h} ч ${String(m).padStart(2, '0')} мин`;
  }

  // Condensed digital format for cards -> "00:45", "01:25"
  function formatDigitalDuration(mins) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  // plural(3, ['план', 'плана', 'планов']) -> "плана"
  function plural(n, forms) {
    const abs = Math.abs(n) % 100;
    const n1 = abs % 10;
    if (abs > 10 && abs < 20) return forms[2];
    if (n1 > 1 && n1 < 5) return forms[1];
    if (n1 === 1) return forms[0];
    return forms[2];
  }

  function getTheme(themeId) {
    return NEON_THEMES.find((t) => t.id === themeId) || NEON_THEMES[0];
  }

  function snapTo5Min(mins) {
    return Math.round(mins / STEP_MIN) * STEP_MIN;
  }

  function ceilTo5Min(mins) {
    return Math.ceil(mins / STEP_MIN) * STEP_MIN;
  }

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function uid() {
    return 'pin_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function debounce(fn, wait) {
    let t = null;
    const debounced = (...args) => {
      clearTimeout(t);
      t = setTimeout(() => { t = null; fn(...args); }, wait);
    };
    debounced.flush = () => {
      if (t) { clearTimeout(t); t = null; fn(); }
    };
    return debounced;
  }

  function isTypingTarget(el) {
    return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
  }

  function scrollBehavior() {
    return prefersReducedMotion.matches ? 'auto' : 'smooth';
  }

  // SVG S-curve fillet bridging the folder tab (top:0) smoothly to the shoulder (top:14/15)
  function folderCurveSvg() {
    return `
      <svg viewBox="0 0 22 15" preserveAspectRatio="none" width="100%" height="100%" aria-hidden="true">
        <path class="fc-fill" d="M0,0 C8,0 11,15 22,15 L0,15 Z" />
        <path d="M0,0.6 C8,0.6 11,14.5 22,14.5" fill="none" stroke="rgba(255,255,255,0.15)" stroke-width="1" />
      </svg>
    `;
  }

  // ==========================================================================
  // Data validation & migrations
  // ==========================================================================
  function sanitizeEvent(raw) {
    if (!raw || typeof raw !== 'object') return null;
    let start = Number(raw.startMin);
    let end = Number(raw.endMin);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
    start = clamp(snapTo5Min(start), DAY_START_MIN, DAY_END_MIN - STEP_MIN);
    end = clamp(snapTo5Min(end), start + STEP_MIN, DAY_END_MIN);
    const theme = getTheme(raw.themeId);
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 64) : uid(),
      title: String(raw.title ?? '').slice(0, 200),
      note: String(raw.note ?? '').slice(0, 2000),
      startMin: start,
      endMin: end,
      themeId: theme.id,
      category: String(raw.category || theme.name).slice(0, 60)
    };
  }

  function sanitizeTemplate(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const dur = clamp(snapTo5Min(Number(raw.defaultMin) || 30), STEP_MIN, TOTAL_MIN);
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 64) : 'tpl_' + uid(),
      category: String(raw.category || 'Свой пин').slice(0, 36),
      defaultMin: dur,
      themeId: getTheme(raw.themeId).id
    };
  }

  function sanitizeEventsByDate(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    for (const [key, list] of Object.entries(raw)) {
      if (!DATE_KEY_RE.test(key) || !Array.isArray(list)) continue;
      const seen = new Set();
      const events = [];
      for (const item of list) {
        const ev = sanitizeEvent(item);
        if (!ev) continue;
        if (seen.has(ev.id)) ev.id = uid();
        seen.add(ev.id);
        events.push(ev);
      }
      if (events.length) out[key] = events;
    }
    return out;
  }

  function sanitizeTemplates(raw) {
    if (!Array.isArray(raw)) return DEFAULT_TEMPLATES.map((t) => ({ ...t }));
    const list = raw.map(sanitizeTemplate).filter(Boolean);
    return list.length ? list : DEFAULT_TEMPLATES.map((t) => ({ ...t }));
  }

  function migrateSaved(parsed) {
    const version = Number(parsed.schemaVersion) || 1;
    const out = {
      slotHeight: Number(parsed.slotHeight),
      showFreeWindows: parsed.showFreeWindows !== false,
      wallpaper: ['rose-lake', 'alpine-mist', 'warm-pearl'].includes(parsed.wallpaper) ? parsed.wallpaper : 'rose-lake',
      appearance: ['auto', 'light', 'dark'].includes(parsed.appearance) ? parsed.appearance : 'auto',
      tipsOpen: typeof parsed.tipsOpen === 'boolean' ? parsed.tipsOpen : window.innerHeight >= 880,
      templates: sanitizeTemplates(parsed.templates),
      eventsByDate: sanitizeEventsByDate(parsed.eventsByDate)
    };
    // v1 used a 26px default slot height (only ~2 hours visible) — move to the new overview-friendly default
    if (version < 2 && (!out.slotHeight || out.slotHeight === 26)) out.slotHeight = ZOOM_DEFAULT;
    out.slotHeight = clamp(Math.round(out.slotHeight || ZOOM_DEFAULT), ZOOM_MIN, ZOOM_MAX);
    return out;
  }

  // ==========================================================================
  // Application State
  // ==========================================================================
  let todayKey = getTodayKey();
  const todayDate = parseDateKey(todayKey);
  const EMPTY_DAY = Object.freeze([]);

  let state = {
    selectedDateKey: todayKey,
    viewMonthYear: { year: todayDate.getFullYear(), month: todayDate.getMonth() },
    slotHeight: ZOOM_DEFAULT,
    showFreeWindows: true,
    wallpaper: 'rose-lake',
    appearance: 'auto',
    tipsOpen: window.innerHeight >= 880,
    selectedPinId: null,
    templates: DEFAULT_TEMPLATES.map((t) => ({ ...t })),
    eventsByDate: {}
  };

  function loadState() {
    try {
      let raw = null;
      try { raw = localStorage.getItem(STORAGE_KEY); } catch { /* storage unavailable: use the native copy */ }
      if (!raw && typeof window.__CHRONOGLASS_STATE__ === 'string') raw = window.__CHRONOGLASS_STATE__;
      if (raw) {
        Object.assign(state, migrateSaved(JSON.parse(raw)));
        return;
      }
    } catch (e) {
      console.warn('Could not load saved state:', e);
      return;
    }

    // First-run demo schedule on Today so the user immediately sees 5-min precision + visible free time
    state.eventsByDate[todayKey] = [
      { id: uid(), title: 'Утренний фокус и разбор планов', note: 'Главные задачи дня без отвлечений', startMin: 8 * 60 + 15, endMin: 9 * 60 + 10, themeId: 'emerald', category: 'Глубокий фокус' },
      { id: uid(), title: 'Созвон и обсуждение проекта', note: 'Синхронизация по ключевым шагам', startMin: 10 * 60 + 35, endMin: 11 * 60 + 25, themeId: 'cyan', category: 'Созвон / Встреча' },
      { id: uid(), title: 'Прогулка и перезагрузка', note: '', startMin: 13 * 60 + 10, endMin: 14 * 60, themeId: 'lime', category: 'Спорт / Прогулка' }
    ];
    saveState();
  }

  function pruneEmptyDays() {
    for (const key of Object.keys(state.eventsByDate)) {
      if (!state.eventsByDate[key] || !state.eventsByDate[key].length) delete state.eventsByDate[key];
    }
  }

  function saveState() {
    pruneEmptyDays();
    const json = JSON.stringify({
      schemaVersion: SCHEMA_VERSION,
      slotHeight: state.slotHeight,
      showFreeWindows: state.showFreeWindows,
      wallpaper: state.wallpaper,
      appearance: state.appearance,
      tipsOpen: state.tipsOpen,
      templates: state.templates,
      eventsByDate: state.eventsByDate
    });
    postNative({ type: 'save', state: json });
    try {
      localStorage.setItem(STORAGE_KEY, json);
    } catch (e) {
      console.warn('Could not save state:', e);
      if (!IS_NATIVE) showToast('Не удалось сохранить изменения: хранилище недоступно или переполнено');
    }
  }

  const saveStateDebounced = debounce(saveState, 350);

  // Read-only access: never creates empty days
  function getDayEvents(dateKey = state.selectedDateKey) {
    return state.eventsByDate[dateKey] || EMPTY_DAY;
  }

  // Mutable access for adding events
  function ensureDayEvents(dateKey = state.selectedDateKey) {
    if (!state.eventsByDate[dateKey]) state.eventsByDate[dateKey] = [];
    return state.eventsByDate[dateKey];
  }

  function findEvent(pinId, dateKey = state.selectedDateKey) {
    return getDayEvents(dateKey).find((e) => e.id === pinId) || null;
  }

  // ==========================================================================
  // Undo / Redo history (snapshots of user data)
  // ==========================================================================
  const history = { undo: [], redo: [] };

  function snapshot() {
    return JSON.stringify({ eventsByDate: state.eventsByDate, templates: state.templates });
  }

  function pushHistory(snap = snapshot()) {
    history.undo.push(snap);
    if (history.undo.length > HISTORY_LIMIT) history.undo.shift();
    history.redo.length = 0;
  }

  function restoreSnapshot(snap) {
    const data = JSON.parse(snap);
    state.eventsByDate = data.eventsByDate;
    state.templates = data.templates;
    if (state.selectedPinId && !findEvent(state.selectedPinId)) state.selectedPinId = null;
    saveState();
    renderPalette();
    renderAll();
  }

  function undo() {
    if (!history.undo.length) {
      showToast('Нечего отменять');
      return;
    }
    history.redo.push(snapshot());
    restoreSnapshot(history.undo.pop());
    showToast('Действие отменено', { actionLabel: 'Вернуть', onAction: redo });
  }

  function redo() {
    if (!history.redo.length) return;
    history.undo.push(snapshot());
    restoreSnapshot(history.redo.pop());
  }

  // ==========================================================================
  // DOM References
  // ==========================================================================
  const $ = (id) => document.getElementById(id);
  const dom = {
    headerDateLabel: $('headerDateLabel'),
    prevDayBtn: $('prevDayBtn'),
    nextDayBtn: $('nextDayBtn'),
    todayBtn: $('todayBtn'),
    slotHeightSlider: $('slotHeightSlider'),
    toggleFreeHighlightBtn: $('toggleFreeHighlightBtn'),
    moreMenuBtn: $('moreMenuBtn'),
    moreMenu: $('moreMenu'),
    importFileInput: $('importFileInput'),
    pinsPalette: $('pinsPalette'),
    tipsDetails: $('tipsDetails'),
    timelineScroll: $('timelineScroll'),
    timelineCanvas: $('timelineCanvas'),
    timeRuler: $('timeRuler'),
    timelineTrack: $('timelineTrack'),
    gridLayer: $('gridLayer'),
    slotHover: $('slotHover'),
    slotHoverLabel: $('slotHoverLabel'),
    freeWindowsLayer: $('freeWindowsLayer'),
    placedPinsLayer: $('placedPinsLayer'),
    dropPreviewGhost: $('dropPreviewGhost'),
    ghostBadge: $('ghostBadge'),
    nowNeedle: $('nowNeedle'),
    nowTimePill: $('nowTimePill'),
    totalFreeLabel: $('totalFreeLabel'),
    freeShareLabel: $('freeShareLabel'),
    totalBusyLabel: $('totalBusyLabel'),
    jumpNowBtn: $('jumpNowBtn'),
    dayMinimap: $('dayMinimap'),
    minimapSegs: $('minimapSegs'),
    minimapViewport: $('minimapViewport'),
    monthNameLabel: $('monthNameLabel'),
    monthYearLabel: $('monthYearLabel'),
    prevMonthBtn: $('prevMonthBtn'),
    nextMonthBtn: $('nextMonthBtn'),
    monthDaysGrid: $('monthDaysGrid'),
    featuredIconBox: $('featuredIconBox'),
    featuredCategory: $('featuredCategory'),
    featuredTitle: $('featuredTitle'),
    featuredDesc: $('featuredDesc'),
    freeWindowsList: $('freeWindowsList'),
    freeWindowsCount: $('freeWindowsCount'),
    floatingDragProxy: $('floatingDragProxy'),
    clearDayBtn: $('clearDayBtn'),
    exportIcsBtn: $('exportIcsBtn'),
    addCustomTemplateBtn: $('addCustomTemplateBtn'),
    templateModal: $('templateModal'),
    templateForm: $('templateForm'),
    tplTitleInput: $('tplTitleInput'),
    tplDurationSelect: $('tplDurationSelect'),
    tplColorSwatches: $('tplColorSwatches'),
    cancelTplBtn: $('cancelTplBtn'),
    toastHost: $('toastHost')
  };

  // ==========================================================================
  // Toasts
  // ==========================================================================
  let toastTimer = null;

  function showToast(message, { actionLabel = null, onAction = null, timeout = 6000 } = {}) {
    clearTimeout(toastTimer);
    dom.toastHost.innerHTML = '';
    const toast = document.createElement('div');
    toast.className = 'toast';
    const text = document.createElement('span');
    text.textContent = message;
    toast.appendChild(text);
    if (actionLabel && onAction) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-action';
      btn.textContent = actionLabel;
      btn.addEventListener('click', () => {
        hideToast();
        onAction();
      });
      toast.appendChild(btn);
    }
    dom.toastHost.appendChild(toast);
    toastTimer = setTimeout(hideToast, timeout);
  }

  function hideToast() {
    clearTimeout(toastTimer);
    dom.toastHost.innerHTML = '';
  }

  // ==========================================================================
  // Coordinate Helpers (Minutes <-> Pixels)
  // ==========================================================================
  function minToPx(mins) {
    return ((mins - DAY_START_MIN) / STEP_MIN) * state.slotHeight;
  }

  function minToSlot(mins) {
    return (mins - DAY_START_MIN) / STEP_MIN;
  }

  function pxToSnappedMin(yPx) {
    const rawMin = DAY_START_MIN + (yPx / state.slotHeight) * STEP_MIN;
    return clamp(snapTo5Min(rawMin), DAY_START_MIN, DAY_END_MIN);
  }

  function pxToFloorMin(yPx) {
    const rawMin = DAY_START_MIN + (yPx / state.slotHeight) * STEP_MIN;
    return clamp(Math.floor(rawMin / STEP_MIN) * STEP_MIN, DAY_START_MIN, DAY_END_MIN - STEP_MIN);
  }

  function getTrackRelativeY(clientY) {
    return clientY - dom.timelineTrack.getBoundingClientRect().top;
  }

  function getVisibleTopMin() {
    const offset = dom.timelineScroll.getBoundingClientRect().top - dom.timelineTrack.getBoundingClientRect().top;
    return clamp(DAY_START_MIN + (Math.max(0, offset) / state.slotHeight) * STEP_MIN, DAY_START_MIN, DAY_END_MIN);
  }

  // ==========================================================================
  // 1. Static Time Ruler (built once; zoom only changes the --slot-height var)
  // ==========================================================================
  function buildTimeRuler() {
    const frag = document.createDocumentFragment();
    for (let i = 0; i <= TOTAL_SLOTS; i++) {
      const m = DAY_START_MIN + i * STEP_MIN;
      const isHour = m % 60 === 0;
      const isQuarter = !isHour && m % 15 === 0;
      const mark = document.createElement('div');
      mark.className = `ruler-mark ${isHour ? 'is-hour' : isQuarter ? 'is-quarter' : 'is-five'}`;
      mark.style.setProperty('--i', String(i));
      const label = document.createElement('span');
      label.textContent = formatTime(m);
      mark.appendChild(label);
      frag.appendChild(mark);
    }
    dom.timeRuler.replaceChildren(frag);
  }

  function zoomDensity(h) {
    if (h < 11) return 'low';
    if (h < 26) return 'mid';
    return 'high';
  }

  // ==========================================================================
  // 2. Left Palette of Dark Tactile Neon Pins
  // ==========================================================================
  function isCustomTemplate(tpl) {
    return !DEFAULT_TEMPLATES.some((d) => d.id === tpl.id);
  }

  function createPalettePinHTML(tpl, allowDelete = false) {
    const theme = getTheme(tpl.themeId);
    const slots = Math.max(1, Math.round(tpl.defaultMin / STEP_MIN));
    return `
      <div class="pin-folder-tab"></div>
      <div class="pin-folder-curve">${folderCurveSvg()}</div>
      <div class="pin-shoulder-dots" aria-hidden="true"><span></span><span></span><span></span></div>
      <div class="pin-obsidian-body" style="--neon-color:${theme.color}; --neon-glow:${theme.glow};">
        <div class="palette-pin-row">
          <span class="palette-pin-cat">${escapeHtml(tpl.category)}</span>
          ${allowDelete ? `<button type="button" class="pin-template-delete" data-del-tpl="${escapeHtml(tpl.id)}" title="Удалить шаблон" aria-label="Удалить шаблон «${escapeHtml(tpl.category)}»">×</button>` : ''}
        </div>
        <div class="palette-pin-big-dur">${formatDigitalDuration(tpl.defaultMin)}</div>
        <div class="neon-ruler-strip" aria-hidden="true">
          <div class="neon-ruler-ticks" style="--slots:${slots};"></div>
        </div>
      </div>
    `;
  }

  function renderPalette() {
    const frag = document.createDocumentFragment();
    state.templates.forEach((tpl) => {
      const card = document.createElement('div');
      card.className = 'ref2-palette-pin';
      card.dataset.tplId = tpl.id;
      card.setAttribute('role', 'listitem');
      card.tabIndex = 0;
      card.setAttribute('aria-label', `Добавить «${tpl.category}», ${formatDurationRu(tpl.defaultMin)}`);
      card.title = 'Кликните, чтобы добавить в ближайшее свободное окно, или перетащите на шкалу';
      card.innerHTML = createPalettePinHTML(tpl, isCustomTemplate(tpl));
      frag.appendChild(card);
    });
    dom.pinsPalette.replaceChildren(frag);
  }

  function wirePalette() {
    dom.pinsPalette.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('[data-del-tpl]')) return;
      const card = e.target.closest('.ref2-palette-pin');
      const tpl = card && state.templates.find((t) => t.id === card.dataset.tplId);
      if (tpl) startPaletteDrag(e, tpl);
    });

    dom.pinsPalette.addEventListener('click', (e) => {
      const del = e.target.closest('[data-del-tpl]');
      if (!del) return;
      e.stopPropagation();
      const tpl = state.templates.find((t) => t.id === del.dataset.delTpl);
      if (!tpl) return;
      pushHistory();
      state.templates = state.templates.filter((t) => t.id !== tpl.id);
      saveState();
      renderPalette();
      showToast(`Шаблон «${tpl.category}» удалён`, { actionLabel: 'Отменить', onAction: undo });
    });

    dom.pinsPalette.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const card = e.target.closest('.ref2-palette-pin');
      if (!card || e.target !== card) return;
      e.preventDefault();
      const tpl = state.templates.find((t) => t.id === card.dataset.tplId);
      if (tpl) quickAddFromTemplate(tpl);
    });
  }

  function getPreferredStartMin() {
    const nowMin = getNowMin();
    if (state.selectedDateKey === getTodayKey() && nowMin >= DAY_START_MIN && nowMin < DAY_END_MIN) {
      return ceilTo5Min(nowMin);
    }
    return ceilTo5Min(getVisibleTopMin());
  }

  // First free window that fits `dur` at or after `fromMin` (falls back to the whole day, then overlap)
  function findFreeSlot(events, dur, fromMin) {
    const { freeWindows } = computeDayScheduleStats(events);
    const from = clamp(ceilTo5Min(fromMin), DAY_START_MIN, DAY_END_MIN);
    for (const fw of freeWindows) {
      const start = Math.max(fw.startMin, from);
      if (fw.endMin - start >= dur) return start;
    }
    for (const fw of freeWindows) {
      if (fw.durationMin >= dur) return fw.startMin;
    }
    return clamp(from, DAY_START_MIN, DAY_END_MIN - dur);
  }

  function createPinFromTemplate(tpl, startMin, dateKey = state.selectedDateKey) {
    const dur = Math.min(tpl.defaultMin, TOTAL_MIN);
    const start = clamp(startMin, DAY_START_MIN, DAY_END_MIN - dur);
    const pin = {
      id: uid(),
      title: '',
      note: '',
      startMin: start,
      endMin: start + dur,
      themeId: tpl.themeId,
      category: tpl.category
    };
    ensureDayEvents(dateKey).push(pin);
    return pin;
  }

  function quickAddFromTemplate(tpl) {
    pushHistory();
    const start = findFreeSlot(getDayEvents(), tpl.defaultMin, getPreferredStartMin());
    const pin = createPinFromTemplate(tpl, start);
    state.selectedPinId = pin.id;
    saveState();
    renderAll(pin.id);
    scrollToMinute(pin.startMin - 30);
  }

  // ==========================================================================
  // 3. Exact Free Time Calculation (Merging Busy Intervals in [08:00, 00:00])
  // ==========================================================================
  function computeDayScheduleStats(events) {
    const clamped = events
      .map((ev) => ({
        start: clamp(ev.startMin, DAY_START_MIN, DAY_END_MIN),
        end:   clamp(ev.endMin, DAY_START_MIN, DAY_END_MIN)
      }))
      .filter((ev) => ev.end > ev.start)
      .sort((a, b) => a.start - b.start);

    const mergedBusy = [];
    for (const seg of clamped) {
      const last = mergedBusy[mergedBusy.length - 1];
      if (!last || seg.start > last.end) mergedBusy.push({ ...seg });
      else last.end = Math.max(last.end, seg.end);
    }

    const freeWindows = [];
    let cursor = DAY_START_MIN;
    for (const busy of mergedBusy) {
      if (busy.start > cursor) freeWindows.push({ startMin: cursor, endMin: busy.start, durationMin: busy.start - cursor });
      cursor = Math.max(cursor, busy.end);
    }
    if (cursor < DAY_END_MIN) freeWindows.push({ startMin: cursor, endMin: DAY_END_MIN, durationMin: DAY_END_MIN - cursor });

    const totalBusyMin = mergedBusy.reduce((acc, s) => acc + (s.end - s.start), 0);
    return { mergedBusy, freeWindows, totalBusyMin, totalFreeMin: TOTAL_MIN - totalBusyMin };
  }

  // Non-overlapping side-by-side column layout when pins overlap
  function computePinColumns(events) {
    const sorted = [...events].sort((a, b) => a.startMin - b.startMin || (b.endMin - b.startMin) - (a.endMin - a.startMin));
    const layoutMap = new Map();
    let cluster = [];
    let clusterMaxEnd = -1;

    const flushCluster = (items) => {
      if (!items.length) return;
      const colsEnd = [];
      items.forEach((ev) => {
        let placedCol = colsEnd.findIndex((end) => end <= ev.startMin);
        if (placedCol === -1) {
          placedCol = colsEnd.length;
          colsEnd.push(ev.endMin);
        } else {
          colsEnd[placedCol] = ev.endMin;
        }
        layoutMap.set(ev.id, { col: placedCol, totalCols: 1 });
      });
      items.forEach((ev) => { layoutMap.get(ev.id).totalCols = colsEnd.length; });
    };

    for (const ev of sorted) {
      if (cluster.length && ev.startMin >= clusterMaxEnd) {
        flushCluster(cluster);
        cluster = [];
        clusterMaxEnd = -1;
      }
      cluster.push(ev);
      clusterMaxEnd = Math.max(clusterMaxEnd, ev.endMin);
    }
    flushCluster(cluster);
    return layoutMap;
  }

  // ==========================================================================
  // 4. Free Windows, Minimap, Stats, and Right Sidebar Summary
  // ==========================================================================
  let lastStats = computeDayScheduleStats([]);
  let statsRaf = 0;

  function scheduleStatsRender() {
    if (statsRaf) return;
    statsRaf = requestAnimationFrame(() => {
      statsRaf = 0;
      renderFreeTimeAndStats();
    });
  }

  function freeZoneClass(durationMin) {
    const h = (durationMin / STEP_MIN) * state.slotHeight;
    if (h < 16) return ' is-tiny';
    if (h < 34) return ' is-micro';
    return '';
  }

  function renderFreeTimeAndStats() {
    const events = getDayEvents();
    const stats = computeDayScheduleStats(events);
    lastStats = stats;
    const { freeWindows, totalBusyMin, totalFreeMin } = stats;

    dom.totalFreeLabel.textContent = formatDurationRu(totalFreeMin);
    dom.freeShareLabel.textContent = `${Math.round((totalFreeMin / TOTAL_MIN) * 100)}%`;
    dom.totalBusyLabel.textContent = formatDurationRu(totalBusyMin);

    dom.minimapSegs.innerHTML = events.map((ev) => {
      const theme = getTheme(ev.themeId);
      const leftPct  = ((ev.startMin - DAY_START_MIN) / TOTAL_MIN) * 100;
      const widthPct = Math.max(0.6, ((ev.endMin - ev.startMin) / TOTAL_MIN) * 100);
      return `<div class="minimap-busy-seg" style="left:${leftPct}%; width:${widthPct}%; --seg-color:${theme.color};" title="${escapeHtml(ev.title || ev.category)}: ${formatTime(ev.startMin)}–${formatTime(ev.endMin)}"></div>`;
    }).join('');

    dom.freeWindowsLayer.classList.toggle('hidden-free', !state.showFreeWindows);
    dom.freeWindowsLayer.innerHTML = freeWindows.map((fw) => `
      <div class="free-window-zone${freeZoneClass(fw.durationMin)}" data-dur="${fw.durationMin}" style="--s:${minToSlot(fw.startMin)}; --n:${fw.durationMin / STEP_MIN};">
        <div class="free-zone-pill">
          <span class="fz-label">Свободно</span>
          <strong>${formatDurationRu(fw.durationMin)}</strong>
          <span class="fz-time">${formatTime(fw.startMin)}–${formatTime(fw.endMin)}</span>
        </div>
      </div>
    `).join('');

    const isToday = state.selectedDateKey === getTodayKey();
    const nowMin = getNowMin();
    dom.freeWindowsCount.textContent = `${freeWindows.length} ${plural(freeWindows.length, ['окно', 'окна', 'окон'])}`;
    dom.freeWindowsList.innerHTML = freeWindows.length
      ? freeWindows.map((fw) => {
        const isPast = isToday && fw.endMin <= nowMin;
        const isNow = isToday && fw.startMin <= nowMin && nowMin < fw.endMin;
        const share = Math.max(2, Math.round((fw.durationMin / TOTAL_MIN) * 100));
        return `
          <button type="button" class="free-list-item${isPast ? ' is-past' : ''}${isNow ? ' is-now' : ''}" data-scroll-min="${fw.startMin}" aria-label="Свободно ${formatTime(fw.startMin)}–${formatTime(fw.endMin)}, ${formatDurationRu(fw.durationMin)}">
            <span class="fli-main">
              <span class="fli-range">${formatTime(fw.startMin)} — ${formatTime(fw.endMin)}${isNow ? '<em class="fli-now">сейчас</em>' : ''}</span>
              <span class="fli-bar"><i style="width:${share}%"></i></span>
            </span>
            <span class="fli-dur">${formatDurationRu(fw.durationMin)}</span>
          </button>
        `;
      }).join('')
      : '<p class="free-empty">Свободных окон не осталось — день расписан полностью</p>';

    updateFeaturedCard();
  }

  function updateFeaturedCard() {
    const events = getDayEvents();
    const selected = state.selectedPinId ? events.find((e) => e.id === state.selectedPinId) : null;
    const box = dom.featuredIconBox;

    if (selected) {
      const theme = getTheme(selected.themeId);
      const dur = selected.endMin - selected.startMin;
      box.textContent = theme.icon;
      box.classList.add('is-pin');
      box.style.setProperty('--neon-color', theme.color);
      box.style.setProperty('--neon-glow', theme.glow);
      dom.featuredCategory.textContent = `${selected.category || theme.name} · ${formatTime(selected.startMin)}–${formatTime(selected.endMin)}`;
      dom.featuredTitle.textContent = selected.title || 'Без названия';
      dom.featuredDesc.textContent = selected.note
        ? `${selected.note} · ${formatDurationRu(dur)}`
        : `Длительность: ${formatDurationRu(dur)}`;
      return;
    }

    box.classList.remove('is-pin');
    box.textContent = '✦';
    const { freeWindows, totalFreeMin } = lastStats;
    if (!events.length) {
      dom.featuredCategory.textContent = 'Весь день свободен';
      dom.featuredTitle.textContent = '16 часов свободного времени';
      dom.featuredDesc.textContent = 'Перетащите пин слева на шкалу или протяните мышью по пустому времени';
      return;
    }
    const longest = freeWindows.reduce((best, fw) => (!best || fw.durationMin > best.durationMin ? fw : best), null);
    dom.featuredCategory.textContent = `${events.length} ${plural(events.length, ['план', 'плана', 'планов'])} на день`;
    dom.featuredTitle.textContent = `Свободно ${formatDurationRu(totalFreeMin)} из 16 ч`;
    dom.featuredDesc.textContent = longest
      ? `Самое длинное окно: ${formatTime(longest.startMin)}–${formatTime(longest.endMin)} (${formatDurationRu(longest.durationMin)})`
      : 'День расписан полностью';
  }

  // ==========================================================================
  // 5. Placed Interactive Pins on the 5-Minute Timeline
  // ==========================================================================
  function pinSizeClasses(pinEl, durationMin) {
    const h = (durationMin / STEP_MIN) * state.slotHeight - 2;
    pinEl.classList.toggle('is-tiny', h < 22);
    pinEl.classList.toggle('is-compact', h >= 22 && h < 54);
    pinEl.classList.toggle('is-medium', h >= 54 && h < 98);
    pinEl.classList.toggle('has-folder-tab', h >= 76);
  }

  function placePinEl(pinEl, ev) {
    const durationMin = ev.endMin - ev.startMin;
    pinEl.style.setProperty('--s', String(minToSlot(ev.startMin)));
    pinEl.style.setProperty('--n', String(durationMin / STEP_MIN));
    pinSizeClasses(pinEl, durationMin);
    const range = `${formatTime(ev.startMin)} — ${formatTime(ev.endMin)}`;
    pinEl.querySelector('.pin-time-range').textContent = range;
    pinEl.querySelector('.pin-duration-chip').textContent = formatDurationRu(durationMin);
    pinEl.querySelector('.placed-neon-ticks').style.setProperty('--slots', String(Math.max(1, durationMin / STEP_MIN)));
    pinEl.setAttribute('aria-label', `${ev.title || ev.category}, ${range}`);
  }

  function renderPlacedPins(focusPinId = null) {
    const events = getDayEvents();
    const layoutMap = computePinColumns(events);
    const frag = document.createDocumentFragment();

    events.forEach((ev) => {
      const theme = getTheme(ev.themeId);
      const colInfo = layoutMap.get(ev.id) || { col: 0, totalCols: 1 };

      const pinEl = document.createElement('div');
      pinEl.className = 'placed-pin' + (state.selectedPinId === ev.id ? ' is-selected' : '');
      pinEl.dataset.pinId = ev.id;
      pinEl.tabIndex = -1;
      pinEl.setAttribute('role', 'group');
      pinEl.style.left = `calc(8px + ((100% - 16px) / ${colInfo.totalCols}) * ${colInfo.col})`;
      pinEl.style.width = `calc((100% - 16px) / ${colInfo.totalCols} - 4px)`;
      pinEl.style.setProperty('--neon-color', theme.color);
      pinEl.style.setProperty('--neon-glow', theme.glow);

      pinEl.innerHTML = `
        <div class="pin-resize-handle handle-top" data-resize="top" title="Потяните, чтобы изменить начало"></div>
        <div class="tl-folder-tab"></div>
        <div class="tl-folder-curve">${folderCurveSvg()}</div>

        <div class="placed-pin-surface">
          <div class="pin-head-row">
            <div class="pin-time-meta">
              <button type="button" class="pin-neon-dot" data-action="cycle-category" title="Сменить категорию и цвет" aria-label="Сменить категорию пина"></button>
              <span class="pin-time-range"></span>
              <span class="pin-duration-chip"></span>
              <span class="pin-category">${escapeHtml(ev.category)}</span>
            </div>
            <div class="pin-micro-actions">
              <button type="button" class="pin-act-btn" data-action="duplicate" title="Дублировать (⌘D)" aria-label="Дублировать пин">⧉</button>
              <button type="button" class="pin-act-btn del" data-action="delete" title="Удалить (⌫)" aria-label="Удалить пин">×</button>
            </div>
          </div>

          <div class="pin-editor-area">
            <input type="text" class="pin-title-input" value="${escapeHtml(ev.title)}" placeholder="${escapeHtml(ev.category)} — что планируете?" aria-label="Название задачи" maxlength="200" />
            <textarea class="pin-note-input" rows="1" placeholder="Заметка или детали…" aria-label="Заметка к задаче" maxlength="2000">${escapeHtml(ev.note)}</textarea>
          </div>

          <div class="placed-neon-bar" aria-hidden="true"><div class="placed-neon-ticks"></div></div>
        </div>

        <div class="pin-resize-handle handle-bottom" data-resize="bottom" title="Потяните, чтобы изменить длительность"></div>
      `;

      placePinEl(pinEl, ev);
      wirePlacedPinEvents(pinEl, ev);
      frag.appendChild(pinEl);
    });

    dom.placedPinsLayer.replaceChildren(frag);

    if (focusPinId) {
      const targetInput = dom.placedPinsLayer.querySelector(`[data-pin-id="${CSS.escape(focusPinId)}"] .pin-title-input`);
      if (targetInput) requestAnimationFrame(() => targetInput.focus());
    }
  }

  function selectPin(pinId) {
    if (state.selectedPinId === pinId) return;
    state.selectedPinId = pinId;
    dom.placedPinsLayer.querySelectorAll('.placed-pin').forEach((el) => {
      el.classList.toggle('is-selected', el.dataset.pinId === pinId);
    });
    updateFeaturedCard();
  }

  function wirePlacedPinEvents(pinEl, ev) {
    const titleInput = pinEl.querySelector('.pin-title-input');
    const noteInput  = pinEl.querySelector('.pin-note-input');

    pinEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      selectPin(ev.id);

      const resizeHandle = e.target.closest('[data-resize]');
      if (resizeHandle) {
        e.preventDefault();
        e.stopPropagation();
        startPinResize(e, ev, resizeHandle.dataset.resize, pinEl);
        return;
      }

      if (e.target.closest('button')) return;

      // Text fields: if already editing, let the user select text; otherwise a press can still drag the pin
      const field = e.target.closest('input, textarea');
      if (field && document.activeElement === field) return;

      e.preventDefault();
      if (!field && document.activeElement && isTypingTarget(document.activeElement)) document.activeElement.blur();
      pinEl.focus({ preventScroll: true });
      startPlacedPinMove(e, ev, pinEl, field);
    });

    let editSnap = null;
    const onFocus = (e) => {
      editSnap = snapshot();
      e.target.editSnapshot = editSnap;
      selectPin(ev.id);
    };
    const onBlur = () => {
      if (editSnap && editSnap !== snapshot()) {
        pushHistory(editSnap);
        saveStateDebounced.flush();
        saveState();
        scheduleStatsRender();
      }
      editSnap = null;
    };


    titleInput.addEventListener('focus', onFocus);
    titleInput.addEventListener('blur', onBlur);
    titleInput.addEventListener('input', () => {
      ev.title = titleInput.value;
      pinEl.setAttribute('aria-label', `${ev.title || ev.category}, ${formatTime(ev.startMin)} — ${formatTime(ev.endMin)}`);
      saveStateDebounced();
      if (state.selectedPinId === ev.id) updateFeaturedCard();
    });
    titleInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault();
        titleInput.blur();
      }
    });

    noteInput.addEventListener('focus', onFocus);
    noteInput.addEventListener('blur', onBlur);
    noteInput.addEventListener('input', () => {
      ev.note = noteInput.value;
      saveStateDebounced();
      if (state.selectedPinId === ev.id) updateFeaturedCard();
    });
    noteInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        noteInput.blur();
      }
    });

    pinEl.querySelector('[data-action="cycle-category"]').addEventListener('click', (e) => {
      e.stopPropagation();
      cyclePinCategory(ev.id);
    });

    pinEl.querySelector('[data-action="duplicate"]').addEventListener('click', (e) => {
      e.stopPropagation();
      duplicatePin(ev.id);
    });

    pinEl.querySelector('[data-action="delete"]').addEventListener('click', (e) => {
      e.stopPropagation();
      deletePinById(ev.id);
    });
  }

  // Cycles through palette templates so category and colour always stay consistent
  function cyclePinCategory(pinId) {
    const ev = findEvent(pinId);
    if (!ev || !state.templates.length) return;
    pushHistory();
    const idx = state.templates.findIndex((t) => t.category === ev.category && t.themeId === ev.themeId);
    const next = state.templates[(idx + 1) % state.templates.length];
    ev.themeId = next.themeId;
    ev.category = next.category;
    saveState();
    renderAll();
  }

  function duplicatePin(pinId) {
    const ev = findEvent(pinId);
    if (!ev) return;
    pushHistory();
    const dur = ev.endMin - ev.startMin;
    const events = getDayEvents();
    const start = findFreeSlot(events, dur, ev.endMin);
    const clone = { ...ev, id: uid(), startMin: start, endMin: start + dur };
    ensureDayEvents().push(clone);
    state.selectedPinId = clone.id;
    saveState();
    renderAll();
    const el = dom.placedPinsLayer.querySelector(`[data-pin-id="${CSS.escape(clone.id)}"]`);
    if (el) el.focus({ preventScroll: true });
    ensureMinuteVisible(clone.startMin);
  }

  function deletePinById(pinId) {
    const arr = getDayEvents();
    const idx = arr.findIndex((x) => x.id === pinId);
    if (idx === -1) return;
    pushHistory();
    const [removed] = state.eventsByDate[state.selectedDateKey].splice(idx, 1);
    if (state.selectedPinId === pinId) state.selectedPinId = null;
    saveState();
    renderAll();
    showToast(`Пин «${removed.title || removed.category}» удалён`, { actionLabel: 'Отменить', onAction: undo });
  }

  function nudgeSelectedPin(deltaMin, resizeEnd) {
    const ev = state.selectedPinId && findEvent(state.selectedPinId);
    if (!ev) return;
    pushHistory();
    const dur = ev.endMin - ev.startMin;
    if (resizeEnd) {
      ev.endMin = clamp(ev.endMin + deltaMin, ev.startMin + STEP_MIN, DAY_END_MIN);
    } else {
      ev.startMin = clamp(ev.startMin + deltaMin, DAY_START_MIN, DAY_END_MIN - dur);
      ev.endMin = ev.startMin + dur;
    }
    saveStateDebounced();
    renderPlacedPins();
    renderFreeTimeAndStats();
    renderMonthCalendar();
    const el = dom.placedPinsLayer.querySelector(`[data-pin-id="${CSS.escape(ev.id)}"]`);
    if (el) el.focus({ preventScroll: true });
    ensureMinuteVisible(resizeEnd ? ev.endMin : ev.startMin);
  }

  // ==========================================================================
  // 6. Drag-from-Palette, Move-on-Grid, Stretch, & Draw-on-Grid
  // ==========================================================================
  let autoScrollRaf = null;
  let lastPointerX = 0;
  let lastPointerY = 0;

  function isPointOverTrack(clientX, clientY) {
    const r = dom.timelineScroll.getBoundingClientRect();
    return clientX >= r.left - 20 && clientX <= r.right + 20 && clientY >= r.top - 24 && clientY <= r.bottom + 24;
  }

  function startAutoScrollLoop(onTick) {
    const step = () => {
      const rect = dom.timelineScroll.getBoundingClientRect();
      const edgeZone = 54;
      if (isPointOverTrack(lastPointerX, lastPointerY)) {
        const before = dom.timelineScroll.scrollTop;
        if (lastPointerY <= rect.top + edgeZone) {
          const speed = Math.ceil(((rect.top + edgeZone - lastPointerY) / edgeZone) * 14);
          dom.timelineScroll.scrollTop -= Math.min(speed, 20);
        } else if (lastPointerY >= rect.bottom - edgeZone) {
          const speed = Math.ceil(((lastPointerY - (rect.bottom - edgeZone)) / edgeZone) * 14);
          dom.timelineScroll.scrollTop += Math.min(speed, 20);
        }
        if (dom.timelineScroll.scrollTop !== before) onTick();
      }
      autoScrollRaf = requestAnimationFrame(step);
    };
    autoScrollRaf = requestAnimationFrame(step);
  }

  function stopAutoScrollLoop() {
    if (autoScrollRaf) cancelAnimationFrame(autoScrollRaf);
    autoScrollRaf = null;
  }

  function getHoveredMonthTile(clientX, clientY) {
    const el = document.elementFromPoint(clientX, clientY);
    return el ? el.closest('.day-tile[data-date-key]') : null;
  }

  function showGhostPreview(startMin, endMin, themeColor) {
    const g = dom.dropPreviewGhost;
    g.classList.remove('hidden');
    g.style.setProperty('--ghost-color', themeColor);
    g.style.setProperty('--s', String(minToSlot(startMin)));
    g.style.setProperty('--n', String((endMin - startMin) / STEP_MIN));
    dom.ghostBadge.textContent = `${formatTime(startMin)} — ${formatTime(endMin)} · ${formatDurationRu(endMin - startMin)}`;
  }

  function hideGhostPreview() {
    dom.dropPreviewGhost.classList.add('hidden');
  }

  // Generic pointer session helper (handles move/up/cancel and cleanup)
  function trackPointer({ onMove, onEnd }) {
    const move = (ev) => {
      lastPointerX = ev.clientX;
      lastPointerY = ev.clientY;
      onMove(ev);
    };
    const end = (ev) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      stopAutoScrollLoop();
      onEnd(ev, ev.type === 'pointercancel');
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  }

  // A) Drag a New Neon Pin from the Palette (or click to quick-add)
  function startPaletteDrag(e, tpl) {
    e.preventDefault();
    const theme = getTheme(tpl.themeId);
    const dur = tpl.defaultMin;
    const startX = e.clientX;
    const startY = e.clientY;
    let dragging = false;
    let candidateStart = null;
    let hoveredDateTile = null;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;

    const computeCandidate = () => {
      const relY = getTrackRelativeY(lastPointerY) - Math.min((dur / STEP_MIN) * state.slotHeight, 60) * 0.5;
      const next = clamp(pxToSnappedMin(relY), DAY_START_MIN, DAY_END_MIN - dur);
      if (next !== candidateStart) {
        candidateStart = next;
        showGhostPreview(candidateStart, candidateStart + dur, theme.color);
      }
    };

    const update = (clientX, clientY) => {
      dom.floatingDragProxy.style.transform = `translate3d(${clientX - 110}px, ${clientY - 30}px, 0) rotate(-2deg) scale(0.92)`;
      if (hoveredDateTile) {
        hoveredDateTile.classList.remove('is-drop-target');
        hoveredDateTile = null;
      }
      if (isPointOverTrack(clientX, clientY)) {
        computeCandidate();
      } else {
        candidateStart = null;
        hideGhostPreview();
        const tile = getHoveredMonthTile(clientX, clientY);
        if (tile) {
          hoveredDateTile = tile;
          hoveredDateTile.classList.add('is-drop-target');
        }
      }
    };

    trackPointer({
      onMove: (mv) => {
        if (!dragging) {
          if (Math.hypot(mv.clientX - startX, mv.clientY - startY) < 5) return;
          dragging = true;
          dom.floatingDragProxy.innerHTML = `<div class="ref2-palette-pin">${createPalettePinHTML(tpl, false)}</div>`;
          dom.floatingDragProxy.classList.remove('hidden');
          document.body.classList.add('is-dragging');
          startAutoScrollLoop(() => { if (candidateStart !== null) computeCandidate(); });
        }
        update(mv.clientX, mv.clientY);
      },
      onEnd: (_ev, cancelled) => {
        dom.floatingDragProxy.classList.add('hidden');
        document.body.classList.remove('is-dragging');
        hideGhostPreview();

        if (!dragging) {
          if (!cancelled) quickAddFromTemplate(tpl);
          return;
        }

        if (hoveredDateTile) {
          hoveredDateTile.classList.remove('is-drop-target');
          if (cancelled) return;
          const targetKey = hoveredDateTile.dataset.dateKey;
          pushHistory();
          const start = findFreeSlot(getDayEvents(targetKey), dur, 9 * 60);
          const pin = createPinFromTemplate(tpl, start, targetKey);
          saveState();
          selectDate(targetKey, pin.id);
          scrollToMinute(pin.startMin - 30);
          return;
        }

        if (candidateStart !== null && !cancelled) {
          pushHistory();
          const pin = createPinFromTemplate(tpl, candidateStart);
          state.selectedPinId = pin.id;
          saveState();
          renderAll(pin.id);
        }
      }
    });
  }

  // B) Stretch Top or Bottom Edge of a Placed Pin in Exact 5-Minute Increments
  function startPinResize(e, evObj, edge, pinEl) {
    const theme = getTheme(evObj.themeId);
    const before = snapshot();
    const orig = { startMin: evObj.startMin, endMin: evObj.endMin };
    pinEl.classList.add('is-interacting');
    document.body.classList.add('is-resizing');
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;

    const updateStretch = () => {
      const snappedMin = pxToSnappedMin(getTrackRelativeY(lastPointerY));
      const prev = `${evObj.startMin}-${evObj.endMin}`;
      if (edge === 'bottom') evObj.endMin = clamp(snappedMin, evObj.startMin + STEP_MIN, DAY_END_MIN);
      else evObj.startMin = clamp(snappedMin, DAY_START_MIN, evObj.endMin - STEP_MIN);
      if (prev === `${evObj.startMin}-${evObj.endMin}`) return;
      placePinEl(pinEl, evObj);
      showGhostPreview(evObj.startMin, evObj.endMin, theme.color);
      scheduleStatsRender();
    };

    startAutoScrollLoop(updateStretch);
    trackPointer({
      onMove: updateStretch,
      onEnd: (_ev, cancelled) => {
        hideGhostPreview();
        pinEl.classList.remove('is-interacting');
        document.body.classList.remove('is-resizing');
        if (cancelled) Object.assign(evObj, orig);
        if (snapshot() !== before) {
          pushHistory(before);
          saveState();
        }
        renderAll();
      }
    });
  }

  // C) Move an Existing Placed Pin across 5-Minute Slots (or onto another Month Day)
  function startPlacedPinMove(e, evObj, pinEl, focusFieldOnClick) {
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const before = snapshot();
    const orig = { startMin: evObj.startMin, endMin: evObj.endMin };
    const durationMin = evObj.endMin - evObj.startMin;
    const grabOffsetPx = getTrackRelativeY(e.clientY) - minToPx(evObj.startMin);
    const theme = getTheme(evObj.themeId);
    let isDragging = false;
    let hoveredDateTile = null;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;

    const applyPosition = () => {
      const newStart = clamp(pxToSnappedMin(getTrackRelativeY(lastPointerY) - grabOffsetPx), DAY_START_MIN, DAY_END_MIN - durationMin);
      if (newStart === evObj.startMin && !dom.dropPreviewGhost.classList.contains('hidden')) return;
      evObj.startMin = newStart;
      evObj.endMin = newStart + durationMin;
      placePinEl(pinEl, evObj);
      showGhostPreview(evObj.startMin, evObj.endMin, theme.color);
      scheduleStatsRender();
    };

    trackPointer({
      onMove: (mv) => {
        if (!isDragging) {
          if (Math.hypot(mv.clientX - startClientX, mv.clientY - startClientY) < 4) return;
          isDragging = true;
          pinEl.classList.add('is-interacting');
          document.body.classList.add('is-dragging');
          startAutoScrollLoop(() => { if (!hoveredDateTile) applyPosition(); });
        }

        if (hoveredDateTile) {
          hoveredDateTile.classList.remove('is-drop-target');
          hoveredDateTile = null;
        }
        const tile = getHoveredMonthTile(mv.clientX, mv.clientY);
        if (tile && tile.dataset.dateKey !== state.selectedDateKey) {
          hoveredDateTile = tile;
          hoveredDateTile.classList.add('is-drop-target');
          hideGhostPreview();
          return;
        }
        applyPosition();
      },
      onEnd: (_ev, cancelled) => {
        hideGhostPreview();
        pinEl.classList.remove('is-interacting');
        document.body.classList.remove('is-dragging');

        if (!isDragging) {
          if (focusFieldOnClick && !cancelled) {
            focusFieldOnClick.focus();
            const len = focusFieldOnClick.value.length;
            focusFieldOnClick.setSelectionRange(len, len);
          }
          return;
        }

        if (cancelled) {
          Object.assign(evObj, orig);
          if (hoveredDateTile) hoveredDateTile.classList.remove('is-drop-target');
          renderAll();
          return;
        }

        if (hoveredDateTile) {
          hoveredDateTile.classList.remove('is-drop-target');
          const targetKey = hoveredDateTile.dataset.dateKey;
          Object.assign(evObj, orig);
          const curArr = state.eventsByDate[state.selectedDateKey];
          const idx = curArr.findIndex((p) => p.id === evObj.id);
          if (idx !== -1) curArr.splice(idx, 1);
          const targetEvents = getDayEvents(targetKey);
          const overlaps = targetEvents.some((t) => t.startMin < evObj.endMin && evObj.startMin < t.endMin);
          if (overlaps) {
            evObj.startMin = findFreeSlot(targetEvents, durationMin, orig.startMin);
            evObj.endMin = evObj.startMin + durationMin;
          }
          ensureDayEvents(targetKey).push(evObj);
          pushHistory(before);
          saveState();
          selectDate(targetKey, evObj.id, false);
          scrollToMinute(evObj.startMin - 30);
          showToast(`Пин перенесён на ${parseDateKey(targetKey).getDate()} ${MONTHS_RU_GEN[parseDateKey(targetKey).getMonth()]}`, { actionLabel: 'Отменить', onAction: undo });
          return;
        }

        if (snapshot() !== before) {
          pushHistory(before);
          saveState();
        }
        renderAll();
      }
    });
  }

  // D) Drag on empty grid to create a pin of exact length; double-click creates 30 min; click deselects
  function wireGridInteractions() {
    let hoverRaf = 0;
    let hoverY = 0;

    const updateHover = () => {
      hoverRaf = 0;
      const m = pxToFloorMin(getTrackRelativeY(hoverY));
      dom.slotHover.classList.remove('hidden');
      dom.slotHover.style.setProperty('--s', String(minToSlot(m)));
      dom.slotHoverLabel.textContent = `${formatTime(m)} · протяните или дважды кликните`;
    };

    dom.gridLayer.addEventListener('pointermove', (e) => {
      if (e.buttons) return;
      hoverY = e.clientY;
      if (!hoverRaf) hoverRaf = requestAnimationFrame(updateHover);
    });
    dom.gridLayer.addEventListener('pointerleave', () => dom.slotHover.classList.add('hidden'));

    dom.gridLayer.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      if (document.activeElement && isTypingTarget(document.activeElement)) document.activeElement.blur();
      dom.slotHover.classList.add('hidden');

      const anchorMin = pxToFloorMin(getTrackRelativeY(e.clientY));
      const startY = e.clientY;
      const theme = getTheme(state.templates[0] ? state.templates[0].themeId : 'emerald');
      let curStart = anchorMin;
      let curEnd = anchorMin + STEP_MIN;
      let dragged = false;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;

      const recompute = () => {
        const m = pxToSnappedMin(getTrackRelativeY(lastPointerY));
        if (m > anchorMin) {
          curStart = anchorMin;
          curEnd = clamp(m, anchorMin + STEP_MIN, DAY_END_MIN);
        } else {
          curStart = clamp(m, DAY_START_MIN, anchorMin);
          curEnd = anchorMin + STEP_MIN;
        }
        showGhostPreview(curStart, curEnd, theme.color);
      };

      trackPointer({
        onMove: (mv) => {
          if (!dragged) {
            if (Math.abs(mv.clientY - startY) < 6) return;
            dragged = true;
            document.body.classList.add('is-resizing');
            startAutoScrollLoop(recompute);
          }
          recompute();
        },
        onEnd: (_ev, cancelled) => {
          hideGhostPreview();
          document.body.classList.remove('is-resizing');
          if (!dragged) {
            selectPin(null);
            return;
          }
          if (cancelled) return;
          addPinAt(curStart, curEnd);
        }
      });
    });

    dom.gridLayer.addEventListener('dblclick', (e) => {
      const start = pxToFloorMin(getTrackRelativeY(e.clientY));
      const end = Math.min(DAY_END_MIN, start + 30);
      addPinAt(start, end);
    });
  }

  function addPinAt(startMin, endMin) {
    const tpl = state.templates[0] || DEFAULT_TEMPLATES[0];
    pushHistory();
    const pin = {
      id: uid(),
      title: '',
      note: '',
      startMin,
      endMin,
      themeId: tpl.themeId,
      category: tpl.category
    };
    ensureDayEvents().push(pin);
    state.selectedPinId = pin.id;
    saveState();
    renderAll(pin.id);
  }

  // ==========================================================================
  // 7. Month Calendar
  // ==========================================================================
  function renderMonthCalendar() {
    const { year, month } = state.viewMonthYear;
    dom.monthNameLabel.textContent = MONTHS_TITLE[month];
    dom.monthYearLabel.textContent = String(year);

    const firstDay = new Date(year, month, 1);
    const startOffset = (firstDay.getDay() + 6) % 7; // Monday-based
    const cells = [];
    for (let i = 0; i < 42; i++) {
      const date = new Date(year, month, 1 - startOffset + i);
      cells.push({ date, otherMonth: date.getMonth() !== month });
    }

    dom.monthDaysGrid.innerHTML = cells.map(({ date, otherMonth }) => {
      const key = toDateKey(date);
      const dayEvents = getDayEvents(key);
      const isSelected = key === state.selectedDateKey;
      const dots = dayEvents.slice(0, 3).map((ev) => `<i style="--dot:${getTheme(ev.themeId).color};"></i>`).join('');
      const count = dayEvents.length;
      const label = `${date.getDate()} ${MONTHS_RU_GEN[date.getMonth()]}${count ? `, ${count} ${plural(count, ['план', 'плана', 'планов'])}` : ''}`;
      return `
        <button type="button" class="day-tile${otherMonth ? ' is-other-month' : ''}${key === todayKey ? ' is-today' : ''}${isSelected ? ' is-selected' : ''}"
          data-date-key="${key}" aria-label="${label}" aria-pressed="${isSelected}"${key === todayKey ? ' aria-current="date"' : ''}>
          <span>${date.getDate()}</span>
          <span class="day-dots" aria-hidden="true">${dots}</span>
        </button>
      `;
    }).join('');
  }

  function selectDate(dateKey, focusPinId = null, focusTitle = true) {
    state.selectedDateKey = dateKey;
    const d = parseDateKey(dateKey);
    state.viewMonthYear = { year: d.getFullYear(), month: d.getMonth() };
    state.selectedPinId = focusPinId;
    renderAll(focusTitle ? focusPinId : null);
  }

  function renderHeaderDate() {
    const d = parseDateKey(state.selectedDateKey);
    dom.headerDateLabel.textContent = `${WEEKDAYS_RU[d.getDay()]}, ${d.getDate()} ${MONTHS_RU_GEN[d.getMonth()]} ${d.getFullYear()}`;
    dom.todayBtn.classList.toggle('is-current', state.selectedDateKey === todayKey);
  }

  // ==========================================================================
  // 8. Now Needle, Zoom & Scroll Navigation
  // ==========================================================================
  function updateNowNeedle() {
    const curMin = getNowMin();
    const isToday = state.selectedDateKey === getTodayKey();
    const visible = isToday && curMin >= DAY_START_MIN && curMin <= DAY_END_MIN;
    dom.nowNeedle.classList.toggle('hidden', !visible);
    dom.jumpNowBtn.disabled = !visible;
    if (visible) {
      dom.nowNeedle.style.setProperty('--s', String(minToSlot(curMin)));
      dom.nowTimePill.textContent = formatTime(curMin, true);
    }
  }

  function scrollToMinute(targetMin, smooth = true) {
    const y = Math.max(0, minToPx(clamp(targetMin, DAY_START_MIN, DAY_END_MIN)));
    dom.timelineScroll.scrollTo({ top: y, behavior: smooth ? scrollBehavior() : 'auto' });
  }

  function ensureMinuteVisible(min) {
    const top = minToPx(min);
    const st = dom.timelineScroll.scrollTop;
    const h = dom.timelineScroll.clientHeight;
    if (top < st + 40 || top > st + h - 60) scrollToMinute(min - 60);
  }

  function scrollToInitialPosition() {
    const nowMin = getNowMin();
    if (state.selectedDateKey === getTodayKey() && nowMin >= DAY_START_MIN && nowMin < DAY_END_MIN) {
      scrollToMinute(nowMin - 60, false);
      return;
    }
    const events = getDayEvents();
    const first = events.length ? Math.min(...events.map((e) => e.startMin)) : DAY_START_MIN;
    scrollToMinute(first - 30, false);
  }

  function updateMinimapViewport() {
    const total = TOTAL_SLOTS * state.slotHeight;
    const st = dom.timelineScroll.scrollTop;
    const h = dom.timelineScroll.clientHeight;
    const left = clamp(st / total, 0, 1) * 100;
    const width = clamp(h / total, 0, 1) * 100;
    dom.minimapViewport.style.left = `${left}%`;
    dom.minimapViewport.style.width = `${Math.min(width, 100 - left)}%`;
  }

  function applyZoom(newHeight, anchorClientY = null) {
    const h = clamp(Math.round(newHeight), ZOOM_MIN, ZOOM_MAX);
    if (h === state.slotHeight) return;
    const scrollRect = dom.timelineScroll.getBoundingClientRect();
    const anchorY = anchorClientY ?? (scrollRect.top + dom.timelineScroll.clientHeight / 2);
    const anchorMin = DAY_START_MIN + (getTrackRelativeY(anchorY) / state.slotHeight) * STEP_MIN;

    state.slotHeight = h;
    document.documentElement.style.setProperty('--slot-height', `${h}px`);
    dom.timelineCanvas.dataset.zoom = zoomDensity(h);
    dom.slotHeightSlider.value = String(h);

    getDayEvents().forEach((ev) => {
      const el = dom.placedPinsLayer.querySelector(`[data-pin-id="${CSS.escape(ev.id)}"]`);
      if (el) pinSizeClasses(el, ev.endMin - ev.startMin);
    });
    dom.freeWindowsLayer.querySelectorAll('.free-window-zone').forEach((zone) => {
      zone.className = 'free-window-zone' + freeZoneClass(Number(zone.dataset.dur));
    });

    const trackOffset = dom.timelineTrack.getBoundingClientRect().top - scrollRect.top + dom.timelineScroll.scrollTop;
    dom.timelineScroll.scrollTop = Math.max(0, trackOffset + minToPx(anchorMin) - (anchorY - scrollRect.top));
    updateMinimapViewport();
    saveStateDebounced();
  }

  // ==========================================================================
  // 9. Controls, Keyboard, Menu, Template Modal, Backup & .ICS Export
  // ==========================================================================
  function applyAppearance() {
    const scheme = state.appearance === 'auto' ? (prefersDark.matches ? 'dark' : 'light') : state.appearance;
    document.documentElement.dataset.scheme = scheme;
    postNative({ type: 'scheme', value: scheme });
    dom.moreMenu.querySelectorAll('[data-appearance]').forEach((b) => {
      b.setAttribute('aria-checked', String(b.dataset.appearance === state.appearance));
    });
  }

  function applyWallpaper() {
    document.body.dataset.wallpaper = state.wallpaper;
    document.querySelectorAll('.wp-dot').forEach((b) => {
      const active = b.dataset.wp === state.wallpaper;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    });
  }

  function applyFreeToggle() {
    dom.toggleFreeHighlightBtn.classList.toggle('active', state.showFreeWindows);
    dom.toggleFreeHighlightBtn.setAttribute('aria-pressed', String(state.showFreeWindows));
  }

  function goToDay(delta) {
    selectDate(shiftDateKey(state.selectedDateKey, delta));
    scrollToInitialPosition();
  }

  function clearDay() {
    const arr = getDayEvents();
    if (!arr.length) {
      showToast('В этом дне нет планов');
      return;
    }
    pushHistory();
    const count = arr.length;
    delete state.eventsByDate[state.selectedDateKey];
    state.selectedPinId = null;
    saveState();
    renderAll();
    showToast(`День очищен: удалено ${count} ${plural(count, ['пин', 'пина', 'пинов'])}`, { actionLabel: 'Отменить', onAction: undo });
  }

  // --- More menu ---
  function openMenu() {
    dom.moreMenu.classList.remove('hidden');
    dom.moreMenuBtn.setAttribute('aria-expanded', 'true');
    const first = dom.moreMenu.querySelector('.menu-item');
    if (first) first.focus();
  }

  function closeMenu(returnFocus = false) {
    if (dom.moreMenu.classList.contains('hidden')) return;
    dom.moreMenu.classList.add('hidden');
    dom.moreMenuBtn.setAttribute('aria-expanded', 'false');
    if (returnFocus) dom.moreMenuBtn.focus();
  }

  function isMenuOpen() {
    return !dom.moreMenu.classList.contains('hidden');
  }

  // --- Template modal ---
  let selectedModalTheme = NEON_THEMES[0].id;
  let modalReturnFocus = null;

  function setModalTheme(themeId) {
    selectedModalTheme = themeId;
    dom.tplColorSwatches.querySelectorAll('.swatch-btn').forEach((b) => {
      const active = b.dataset.theme === themeId;
      b.classList.toggle('active', active);
      b.setAttribute('aria-checked', String(active));
      b.tabIndex = active ? 0 : -1;
    });
  }

  function openTemplateModal() {
    modalReturnFocus = document.activeElement;
    dom.tplTitleInput.value = '';
    dom.tplDurationSelect.value = '30';
    setModalTheme(NEON_THEMES[0].id);
    dom.templateModal.classList.remove('hidden');
    requestAnimationFrame(() => dom.tplTitleInput.focus());
  }

  function closeTemplateModal() {
    dom.templateModal.classList.add('hidden');
    if (modalReturnFocus && document.contains(modalReturnFocus)) modalReturnFocus.focus();
    modalReturnFocus = null;
  }

  function isModalOpen() {
    return !dom.templateModal.classList.contains('hidden');
  }

  function trapModalFocus(e) {
    const focusables = [...dom.templateForm.querySelectorAll('input, select, button')].filter((el) => !el.disabled && el.tabIndex !== -1);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  // --- Downloads, backup & import ---
  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function exportBackup() {
    saveStateDebounced.flush();
    const payload = {
      app: 'ChronoGlass',
      schemaVersion: SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      templates: state.templates,
      eventsByDate: state.eventsByDate
    };
    downloadBlob(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }), `ChronoGlass-backup-${getTodayKey()}.json`);
    const days = Object.keys(state.eventsByDate).length;
    showToast(`Резервная копия сохранена: ${days} ${plural(days, ['день', 'дня', 'дней'])} с планами`);
  }

  function importBackupFile(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!parsed || typeof parsed !== 'object' || (!parsed.eventsByDate && !parsed.templates)) {
          throw new Error('Неизвестный формат файла');
        }
        const eventsByDate = sanitizeEventsByDate(parsed.eventsByDate);
        const templates = sanitizeTemplates(parsed.templates);
        pushHistory();
        state.eventsByDate = eventsByDate;
        state.templates = templates;
        state.selectedPinId = null;
        saveState();
        renderPalette();
        renderAll();
        const days = Object.keys(eventsByDate).length;
        showToast(`Копия восстановлена: ${days} ${plural(days, ['день', 'дня', 'дней'])} с планами`, { actionLabel: 'Отменить', onAction: undo });
      } catch (err) {
        console.warn('Import failed:', err);
        showToast('Не удалось прочитать файл резервной копии');
      }
    };
    reader.onerror = () => showToast('Не удалось открыть файл');
    reader.readAsText(file);
  }

  // RFC 5545 helpers
  function icsEscape(text) {
    return String(text).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  }

  function icsFold(line) {
    const encoder = new TextEncoder();
    const parts = [];
    let current = '';
    let bytes = 0;
    for (const ch of line) {
      const len = encoder.encode(ch).length;
      const limit = parts.length ? 74 : 75;
      if (bytes + len > limit) {
        parts.push(current);
        current = '';
        bytes = 0;
      }
      current += ch;
      bytes += len;
    }
    parts.push(current);
    return parts.join('\r\n ');
  }

  function icsUtcStamp(date) {
    return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  }

  function icsLocal(dateKey, mins) {
    let key = dateKey;
    let m = mins;
    if (m >= 1440) {
      key = shiftDateKey(dateKey, 1);
      m -= 1440;
    }
    const hh = String(Math.floor(m / 60)).padStart(2, '0');
    const mm = String(m % 60).padStart(2, '0');
    return `${key.replace(/-/g, '')}T${hh}${mm}00`;
  }

  function exportCurrentDayToICS() {
    const events = getDayEvents();
    if (!events.length) {
      showToast('В этом дне нет планов для экспорта');
      return;
    }
    const stamp = icsUtcStamp(new Date());
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ChronoGlass//5-Min Mac Calendar//RU', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:ChronoGlass'];
    [...events].sort((a, b) => a.startMin - b.startMin).forEach((ev) => {
      lines.push(
        'BEGIN:VEVENT',
        `UID:${ev.id}@chronoglass.mac`,
        `DTSTAMP:${stamp}`,
        `DTSTART:${icsLocal(state.selectedDateKey, ev.startMin)}`,
        `DTEND:${icsLocal(state.selectedDateKey, ev.endMin)}`,
        `SUMMARY:${icsEscape(ev.title || ev.category || 'Запланировано')}`,
        `CATEGORIES:${icsEscape(ev.category || getTheme(ev.themeId).name)}`
      );
      if (ev.note) lines.push(`DESCRIPTION:${icsEscape(ev.note)}`);
      lines.push('END:VEVENT');
    });
    lines.push('END:VCALENDAR');
    const body = lines.map(icsFold).join('\r\n') + '\r\n';
    downloadBlob(new Blob([body], { type: 'text/calendar;charset=utf-8' }), `ChronoGlass-${state.selectedDateKey}.ics`);
    showToast(`Экспортировано ${events.length} ${plural(events.length, ['событие', 'события', 'событий'])}`);
  }

  function wireControls() {
    dom.prevDayBtn.addEventListener('click', () => goToDay(-1));
    dom.nextDayBtn.addEventListener('click', () => goToDay(1));
    dom.todayBtn.addEventListener('click', () => {
      selectDate(getTodayKey());
      scrollToInitialPosition();
    });

    dom.prevMonthBtn.addEventListener('click', () => {
      const { year, month } = state.viewMonthYear;
      state.viewMonthYear = month === 0 ? { year: year - 1, month: 11 } : { year, month: month - 1 };
      renderMonthCalendar();
    });
    dom.nextMonthBtn.addEventListener('click', () => {
      const { year, month } = state.viewMonthYear;
      state.viewMonthYear = month === 11 ? { year: year + 1, month: 0 } : { year, month: month + 1 };
      renderMonthCalendar();
    });

    dom.monthDaysGrid.addEventListener('click', (e) => {
      const tile = e.target.closest('.day-tile[data-date-key]');
      if (!tile) return;
      selectDate(tile.dataset.dateKey);
      scrollToInitialPosition();
    });

    // Zoom: slider + ⌘/Ctrl + wheel (also trackpad pinch)
    dom.slotHeightSlider.value = String(state.slotHeight);
    dom.slotHeightSlider.addEventListener('input', () => applyZoom(Number(dom.slotHeightSlider.value)));
    dom.timelineScroll.addEventListener('wheel', (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      applyZoom(state.slotHeight * Math.exp(-e.deltaY * 0.01), e.clientY);
    }, { passive: false });

    let scrollRaf = 0;
    dom.timelineScroll.addEventListener('scroll', () => {
      if (!scrollRaf) scrollRaf = requestAnimationFrame(() => { scrollRaf = 0; updateMinimapViewport(); });
    }, { passive: true });
    window.addEventListener('resize', updateMinimapViewport);

    dom.toggleFreeHighlightBtn.addEventListener('click', () => {
      state.showFreeWindows = !state.showFreeWindows;
      applyFreeToggle();
      dom.freeWindowsLayer.classList.toggle('hidden-free', !state.showFreeWindows);
      saveState();
    });

    document.querySelectorAll('.wp-dot').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.wallpaper = btn.dataset.wp;
        applyWallpaper();
        saveState();
      });
    });

    document.querySelectorAll('[data-jump-min]').forEach((btn) => {
      btn.addEventListener('click', () => scrollToMinute(Number(btn.dataset.jumpMin)));
    });
    dom.jumpNowBtn.addEventListener('click', () => scrollToMinute(getNowMin() - 60));

    const minimapJump = (clientX) => {
      const rect = dom.dayMinimap.getBoundingClientRect();
      const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
      const visibleMin = (dom.timelineScroll.clientHeight / state.slotHeight) * STEP_MIN;
      scrollToMinute(DAY_START_MIN + ratio * TOTAL_MIN - visibleMin / 2);
    };
    dom.dayMinimap.addEventListener('click', (e) => minimapJump(e.clientX));
    dom.dayMinimap.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        const delta = (e.key === 'ArrowLeft' ? -60 : 60) / STEP_MIN * state.slotHeight;
        dom.timelineScroll.scrollBy({ top: delta, behavior: scrollBehavior() });
      }
    });

    dom.freeWindowsList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-scroll-min]');
      if (btn) scrollToMinute(Number(btn.dataset.scrollMin) - 15);
    });

    dom.clearDayBtn.addEventListener('click', clearDay);
    dom.exportIcsBtn.addEventListener('click', exportCurrentDayToICS);

    dom.tipsDetails.open = state.tipsOpen;
    dom.tipsDetails.addEventListener('toggle', () => {
      state.tipsOpen = dom.tipsDetails.open;
      saveState();
    });

    // More menu
    dom.moreMenuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (isMenuOpen()) closeMenu();
      else openMenu();
    });
    dom.moreMenu.addEventListener('click', (e) => {
      const item = e.target.closest('[data-menu]');
      const appearanceBtn = e.target.closest('[data-appearance]');
      if (appearanceBtn) {
        state.appearance = appearanceBtn.dataset.appearance;
        applyAppearance();
        saveState();
        return;
      }
      if (!item) return;
      closeMenu();
      if (item.dataset.menu === 'backup') exportBackup();
      if (item.dataset.menu === 'restore') dom.importFileInput.click();
      if (item.dataset.menu === 'ics') exportCurrentDayToICS();
    });
    dom.moreMenu.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const items = [...dom.moreMenu.querySelectorAll('button')];
      const idx = items.indexOf(document.activeElement);
      const next = items[(idx + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length];
      next.focus();
    });
    document.addEventListener('pointerdown', (e) => {
      if (isMenuOpen() && !e.target.closest('.menu-anchor')) closeMenu();
    });

    dom.importFileInput.addEventListener('change', () => {
      const file = dom.importFileInput.files && dom.importFileInput.files[0];
      if (file) importBackupFile(file);
      dom.importFileInput.value = '';
    });

    // Appearance follows the system when set to "auto"
    prefersDark.addEventListener('change', applyAppearance);

    // Template modal
    dom.tplColorSwatches.innerHTML = NEON_THEMES.map((t) =>
      `<button type="button" class="swatch-btn" role="radio" data-theme="${t.id}" style="background:${t.color};" title="${t.name}" aria-label="${t.name}" aria-checked="false"></button>`
    ).join('');
    dom.tplColorSwatches.addEventListener('click', (e) => {
      const btn = e.target.closest('.swatch-btn');
      if (btn) setModalTheme(btn.dataset.theme);
    });
    dom.tplColorSwatches.addEventListener('keydown', (e) => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
      e.preventDefault();
      const idx = NEON_THEMES.findIndex((t) => t.id === selectedModalTheme);
      const delta = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1;
      const next = NEON_THEMES[(idx + delta + NEON_THEMES.length) % NEON_THEMES.length];
      setModalTheme(next.id);
      dom.tplColorSwatches.querySelector(`[data-theme="${next.id}"]`).focus();
    });

    dom.addCustomTemplateBtn.addEventListener('click', openTemplateModal);
    dom.cancelTplBtn.addEventListener('click', closeTemplateModal);
    dom.templateModal.addEventListener('pointerdown', (e) => {
      if (e.target === dom.templateModal) closeTemplateModal();
    });
    dom.templateForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = dom.tplTitleInput.value.trim() || 'Свой пин';
      const dur = Number(dom.tplDurationSelect.value) || 30;
      pushHistory();
      state.templates.push({ id: 'tpl_' + uid(), category: name, defaultMin: dur, themeId: selectedModalTheme });
      saveState();
      renderPalette();
      closeTemplateModal();
      showToast(`Шаблон «${name}» добавлен`);
    });

    // Global keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      const mod = e.metaKey || e.ctrlKey;
      const active = document.activeElement;
      const typing = isTypingTarget(active);

      if (isModalOpen()) {
        if (e.key === 'Escape') {
          e.preventDefault();
          closeTemplateModal();
        } else if (e.key === 'Tab') {
          trapModalFocus(e);
        }
        return;
      }

      if (isMenuOpen() && e.key === 'Escape') {
        e.preventDefault();
        closeMenu(true);
        return;
      }

      // ⌘Z inside an untouched pin field undoes the last app action (e.g. the pin creation itself)
      const isUndoKey = mod && e.code === 'KeyZ';
      const untouchedPinField = isUndoKey && typing && active.closest('.placed-pin') && active.editSnapshot === snapshot();
      if (isUndoKey && (!typing || untouchedPinField)) {
        if (typing) active.blur();
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && e.code === 'KeyY' && !typing) {
        e.preventDefault();
        redo();
        return;
      }
      if (mod && e.code === 'KeyD' && !typing && state.selectedPinId) {
        e.preventDefault();
        duplicatePin(state.selectedPinId);
        return;
      }

      if (typing || mod) return;

      const selectedEl = state.selectedPinId
        ? dom.placedPinsLayer.querySelector(`[data-pin-id="${CSS.escape(state.selectedPinId)}"]`)
        : null;
      const focusOnPinOrBody = active === document.body || active === null || (selectedEl && selectedEl.contains(active) && active.tagName !== 'BUTTON');

      if ((e.key === 'Delete' || e.key === 'Backspace') && state.selectedPinId && focusOnPinOrBody) {
        e.preventDefault();
        deletePinById(state.selectedPinId);
        return;
      }

      if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && state.selectedPinId) {
        e.preventDefault();
        nudgeSelectedPin(e.key === 'ArrowUp' ? -STEP_MIN : STEP_MIN, e.shiftKey);
        return;
      }

      if (e.altKey) return;

      if (e.key === 'Escape') {
        selectPin(null);
        if (active && active !== document.body) active.blur();
        return;
      }

      const onControl = active && active.closest && active.closest('button, [role="button"], summary, a');
      if (e.key === 'ArrowLeft' && !onControl) {
        e.preventDefault();
        goToDay(-1);
      } else if (e.key === 'ArrowRight' && !onControl) {
        e.preventDefault();
        goToDay(1);
      } else if (e.code === 'KeyT' && !e.shiftKey) {
        e.preventDefault();
        selectDate(getTodayKey());
        scrollToInitialPosition();
      }
    });

    // Persist any pending text edits when the window is hidden or closed
    window.addEventListener('beforeunload', () => saveStateDebounced.flush());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') saveStateDebounced.flush();
    });
  }

  // ==========================================================================
  // Master Render & Boot
  // ==========================================================================
  function renderAll(focusPinId = null) {
    renderHeaderDate();
    renderPlacedPins(focusPinId);
    renderFreeTimeAndStats();
    renderMonthCalendar();
    updateNowNeedle();
  }

  function tick() {
    const key = getTodayKey();
    if (key !== todayKey) {
      todayKey = key;
      renderHeaderDate();
      renderMonthCalendar();
    }
    updateNowNeedle();
    if (state.selectedDateKey === key) scheduleStatsRender();
  }

  function init() {
    loadState();
    document.documentElement.style.setProperty('--slot-height', `${state.slotHeight}px`);
    dom.timelineCanvas.dataset.zoom = zoomDensity(state.slotHeight);
    applyAppearance();
    applyWallpaper();
    applyFreeToggle();
    buildTimeRuler();
    renderPalette();
    wirePalette();
    wireGridInteractions();
    wireControls();
    renderAll();
    scrollToInitialPosition();
    updateMinimapViewport();

    requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.remove('is-booting')));
    wireNativeShell();
    setInterval(tick, 30000);

    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  // Native macOS shell: drag the window by the app's own titlebar, open days from the widget
  function wireNativeShell() {
    if (!IS_NATIVE) return;
    const bar = document.querySelector('.mac-titlebar');
    const interactive = 'button, input, label, select, textarea, a, [role="menu"], .glass-menu';
    bar.addEventListener('mousedown', (e) => {
      if (e.button === 0 && !e.target.closest(interactive)) postNative({ type: 'drag' });
    });
    bar.addEventListener('dblclick', (e) => {
      if (!e.target.closest(interactive)) postNative({ type: 'zoom' });
    });
    window.ChronoGlassBridge = {
      openDate(key) {
        if (!DATE_KEY_RE.test(String(key))) return;
        selectDate(key);
        scrollToInitialPosition();
      },
    };
    postNative({ type: 'ready' });
  }

  init();
})();

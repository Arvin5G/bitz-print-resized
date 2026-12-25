// Bundled offline fonts (zero CDN requests, 100% offline-ready)
import '@fontsource/audiowide/400.css';
import '@fontsource/lato/300.css';
import '@fontsource/lato/400.css';
import '@fontsource/lato/700.css';
import '@fontsource/lato/900.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/700.css';

import './styles/app.css';

import { registerSW } from 'virtual:pwa-register';
import {
  UNITS,
  toMm,
  fromMm,
  formatUnitValue,
  formatDimPair,
  safePositiveNumber,
  clamp,
} from './core/units.js';
import {
  PAPER_PRESETS,
  PHOTO_PRESETS,
  COLOR_PALETTES,
  BG_THEMES,
  CROP_ANCHORS,
} from './core/presets.js';
import {
  computeLayout,
  computeMaxPerPage,
  getPrintableArea,
  normalizeCopies,
} from './core/layout.js';
import { loadImageElement, renderPageToCanvas } from './core/renderer.js';
import {
  computeSafeExportDpi,
  exportPDF,
  exportImages,
  exportDOCX,
  printDirectly,
} from './core/exporter.js';
import {
  loadPrefs,
  savePrefs,
  loadItemsSession,
  saveItemsSession,
  clearItemsSession,
} from './core/storage.js';
import { iconSvg } from './core/icons.js';

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const VALID_PALETTE_IDS = COLOR_PALETTES.map((p) => p.id);

const DEFAULT_PREFS = {
  theme: 'light',
  palette: 'default',
  bgTheme: 'studio',
  customBgColor: '#F0F3F8',
  showGrain: true,
  defaultUnit: 'in',
  dpi: 300,
  exportName: 'BITZ-PRINT-RESIZED',
  transparentPng: false,
  paper: {
    presetId: 'a4',
    widthMm: 210,
    heightMm: 297,
    orientation: 'portrait',
    unit: 'mm',
    marginTopMm: 6,
    marginRightMm: 6,
    marginBottomMm: 6,
    marginLeftMm: 6,
    marginLinked: true,
    gapXMm: 3,
    gapYMm: 3,
    alignH: 'center',
    alignV: 'top',
    showCutBorder: true,
    showCropMarks: false,
    showMarginGuide: true,
    paperBgColor: '#ffffff',
  },
};

const saved = loadPrefs();
const state = {
  theme: saved?.theme === 'dark' ? 'dark' : 'light',
  palette: VALID_PALETTE_IDS.includes(saved?.palette) ? saved.palette : 'default',
  bgTheme: saved?.bgTheme || DEFAULT_PREFS.bgTheme,
  customBgColor: saved?.customBgColor || DEFAULT_PREFS.customBgColor,
  showGrain: saved?.showGrain !== undefined ? Boolean(saved.showGrain) : true,
  defaultUnit: saved?.defaultUnit || 'in',
  dpi: [150, 300, 600].includes(Number(saved?.dpi)) ? Number(saved.dpi) : 300,
  exportName: saved?.exportName || 'BITZ-PRINT-RESIZED',
  transparentPng: Boolean(saved?.transparentPng),
  paper: { ...DEFAULT_PREFS.paper, ...(saved?.paper || {}) },

  items: [], // Array of photo items
  selectedId: null,
  activeTab: 'photos', // 'photos' | 'paper' | 'export'
  currentPage: 0,
  previewZoom: 1, // Display zoom button only (never changes print size!)

  showBgPopover: false,
  showExportModal: false,
  showInstallModal: false,
  exportBusy: false,
  exportMessage: '',
  swReady: false,
  isOnline: navigator.onLine,
  deferredInstallPrompt: null,
};

// Cached HTMLImageElement instances keyed by item.id
const imageMap = new Map();
let latestLayout = computeLayout(state.items, state.paper);
let sessionSaveTimer = null;

function persistPrefs() {
  savePrefs({
    theme: state.theme,
    palette: state.palette,
    bgTheme: state.bgTheme,
    customBgColor: state.customBgColor,
    showGrain: state.showGrain,
    defaultUnit: state.defaultUnit,
    dpi: state.dpi,
    exportName: state.exportName,
    transparentPng: state.transparentPng,
    paper: state.paper,
  });
}

function scheduleSessionSave() {
  if (sessionSaveTimer) clearTimeout(sessionSaveTimer);
  sessionSaveTimer = setTimeout(() => {
    saveItemsSession(state.items);
  }, 300);
}

function getActivePalette() {
  return COLOR_PALETTES.find((p) => p.id === state.palette) || COLOR_PALETTES[0];
}

function getActiveAccentColor() {
  return getActivePalette().primary;
}

function applyThemeAttrs() {
  const html = document.documentElement;
  html.setAttribute('data-theme', state.theme);
  html.setAttribute('data-palette', state.palette);
  html.setAttribute('data-bg', state.bgTheme);
  if (state.bgTheme === 'custom') {
    html.style.setProperty('--custom-stage-bg', state.customBgColor);
  }
  const palette = getActivePalette();
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', state.theme === 'dark' ? palette.darkBg : palette.primary);
  }
}

function cyclePalette() {
  const idx = COLOR_PALETTES.findIndex((p) => p.id === state.palette);
  const next = COLOR_PALETTES[(idx + 1) % COLOR_PALETTES.length];
  state.palette = next.id;
  applyThemeAttrs();
  persistPrefs();
  renderPreview();
  if (state.showBgPopover) renderModalLayer();
  showToast(`Theme: ${next.name}`);
}

function uid() {
  return 'p_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ---------------------------------------------------------------------------
// Toast System
// ---------------------------------------------------------------------------

function showToast(message, type = 'info', duration = 2800) {
  let stack = document.getElementById('toast-stack');
  if (!stack) {
    stack = document.createElement('div');
    stack.id = 'toast-stack';
    stack.className = 'toast-stack';
    document.body.appendChild(stack);
  }
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  const ic = type === 'warn' ? 'alert' : type === 'error' ? 'x' : 'check';
  el.innerHTML = `${iconSvg(ic, 14, 2.5)}<span>${escapeHtml(message)}</span>`;
  stack.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(8px)';
    el.style.transition = 'opacity 180ms ease, transform 180ms ease';
    setTimeout(() => el.remove(), 200);
  }, duration);
}

// ---------------------------------------------------------------------------
// File Upload & Image Ingestion (Multiple uploads always allowed!)
// ---------------------------------------------------------------------------

async function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error('Read failed'));
    reader.readAsDataURL(file);
  });
}

async function handleFiles(fileList) {
  const files = Array.from(fileList || []).filter((f) => f.type.startsWith('image/'));
  if (files.length === 0) {
    showToast('Please select valid image files (JPG, PNG, WebP).', 'warn');
    return;
  }

  let added = 0;
  for (const file of files) {
    try {
      const dataUrl = await fileToDataUrl(file);
      const img = await loadImageElement(dataUrl);
      const natW = img.naturalWidth || 1000;
      const natH = img.naturalHeight || 1000;
      const aspect = natW / natH;

      // Default print width: 2 in (or proportional to fit cleanly on paper)
      const area = getPrintableArea(state.paper);
      let defaultW = toMm(2, 'in');
      let defaultH = defaultW / aspect;
      // Keep initial upload comfortably inside printable paper so it never starts oversize
      if (defaultH > area.printableH * 0.65) {
        defaultH = area.printableH * 0.4;
        defaultW = defaultH * aspect;
      }
      if (defaultW > area.printableW * 0.8) {
        defaultW = area.printableW * 0.45;
        defaultH = defaultW / aspect;
      }

      const id = uid();
      imageMap.set(id, img);
      state.items.push({
        id,
        name: file.name.replace(/\.[^.]+$/, '') || `Photo ${state.items.length + 1}`,
        dataUrl,
        naturalWidth: natW,
        naturalHeight: natH,
        widthMm: Math.max(5, Number(defaultW.toFixed(2))),
        heightMm: Math.max(5, Number(defaultH.toFixed(2))),
        unit: state.defaultUnit,
        lockAspect: true,
        copies: 1,
        fitMode: 'fit', // Default: NO CUT (Fit)
        cropX: 50,
        cropY: 50,
        rotation: 0,
        presetId: 'custom',
      });
      state.selectedId = id;
      added++;
    } catch {
      showToast(`Could not load "${file.name}".`, 'error');
    }
  }

  if (added > 0) {
    state.activeTab = 'photos';
    scheduleSessionSave();
    refreshLayoutAndUI();
    showToast(
      added === 1 ? 'Photo added. Ready to type exact size!' : `${added} photos added to layout.`
    );
  }
}

function openFilePicker() {
  const input = document.getElementById('hidden-file-input');
  if (input) {
    input.value = '';
    input.click();
  }
}

// ---------------------------------------------------------------------------
// Layout Mutations
// ---------------------------------------------------------------------------

function getSelectedPaperLabel() {
  const preset = PAPER_PRESETS.find((p) => p.id === state.paper.presetId);
  return preset ? preset.name.replace(' Photo Paper', '').replace('…', '') : 'Custom';
}

function recompute() {
  latestLayout = computeLayout(state.items, state.paper);
  const maxPage = Math.max(0, latestLayout.pages.length - 1);
  if (state.currentPage > maxPage) state.currentPage = maxPage;
}

function getPaperDisplayUnit() {
  return state.paper.unit || 'mm';
}

function updateItem(id, patch, rerenderSidebar = false) {
  const idx = state.items.findIndex((i) => i.id === id);
  if (idx === -1) return;
  const normalizedPatch = { ...patch };
  if (Object.prototype.hasOwnProperty.call(normalizedPatch, 'copies')) {
    normalizedPatch.copies = normalizeCopies(normalizedPatch.copies);
  }
  state.items[idx] = { ...state.items[idx], ...normalizedPatch };
  scheduleSessionSave();
  recompute();
  renderPreview();
  updateHeaderBadges();
  if (rerenderSidebar) {
    renderSidebarBody();
  } else {
    updateCardReadouts(state.items[idx]);
  }
}

function updateCardReadouts(item) {
  const normalizedCopies = normalizeCopies(item.copies);
  const dimEl = document.querySelector(`[data-card-dim="${item.id}"]`);
  if (dimEl) {
    dimEl.textContent = formatDimPair(item.widthMm, item.heightMm, item.unit, state.dpi);
  }
  // Keep every copy count badge & sibling input in sync for this photo
  document.querySelectorAll(`[data-card-copies="${item.id}"]`).forEach((el) => {
    el.textContent = `×${normalizedCopies}`;
  });
  document.querySelectorAll(`[data-field="copies"][data-id="${item.id}"]`).forEach((inp) => {
    if (document.activeElement !== inp) {
      inp.value = String(normalizedCopies);
    }
  });
  // Refresh per-card total hint when multiple photos are loaded
  document.querySelectorAll('[data-card-total-hint]').forEach((el) => {
    const itemId = el.dataset.cardTotalHint;
    const owner = state.items.find((x) => x.id === itemId);
    if (!owner) return;
    if (state.items.length > 1) {
      el.textContent = `This: ${normalizeCopies(owner.copies)} • Sheet: ${latestLayout.totalPlaced}`;
    }
  });
  const card = document.querySelector(`[data-card="${item.id}"]`);
  if (card) {
    const isOver = latestLayout.oversizeIds.has(item.id);
    const wasOver = card.classList.contains('oversize');
    if (isOver !== wasOver) {
      // Structural banner visibility changed -> cleanly re-render sidebar
      renderSidebarBody();
    }
  }
}

function fitItemInsidePage(itemId) {
  const item = state.items.find((i) => i.id === itemId);
  if (!item) return;
  const area = getPrintableArea(state.paper);
  const rot = ((Number(item.rotation) || 0) % 360 + 360) % 360;
  const swapped = rot === 90 || rot === 270;
  const availW = swapped ? area.printableH : area.printableW;
  const availH = swapped ? area.printableW : area.printableH;
  const scale = Math.min(availW / item.widthMm, availH / item.heightMm, 1);
  updateItem(
    item.id,
    {
      widthMm: Math.max(5, Number((item.widthMm * scale - 0.1).toFixed(2))),
      heightMm: Math.max(5, Number((item.heightMm * scale - 0.1).toFixed(2))),
      presetId: 'custom',
    },
    true
  );
  showToast('Resized to fit safely inside printable area.');
}

function autoFillPageCopies(itemId) {
  const item = state.items.find((i) => i.id === itemId);
  if (!item) return;
  const { cols, rows, maxCopies } = computeMaxPerPage(item, state.paper);
  if (maxCopies === 0) {
    showToast('Photo is larger than the paper. Resize it smaller first.', 'warn');
    return;
  }
  updateItem(item.id, { copies: maxCopies }, true);
  showToast(`Auto-filled ${maxCopies} copies (${cols} × ${rows} grid) per page!`);
}

// ---------------------------------------------------------------------------
// Rendering: Preview Stage & Canvas
// ---------------------------------------------------------------------------

function renderPreview() {
  const stageScroll = document.getElementById('stage-scroll');
  const paperSheet = document.getElementById('paper-sheet');
  const canvas = document.getElementById('paper-canvas');
  const marginGuide = document.getElementById('paper-margin-guide');
  const emptyOverlay = document.getElementById('empty-paper-overlay');
  const stageEl = document.getElementById('stage');

  if (!stageScroll || !paperSheet || !canvas) return;

  stageEl?.classList.toggle('no-grain', !state.showGrain);

  const area = latestLayout.area;
  const page = latestLayout.pages[state.currentPage] || latestLayout.pages[0];

  // Fit paper sheet cleanly inside available stage area
  const availW = Math.max(160, stageScroll.clientWidth - 36);
  const availH = Math.max(140, stageScroll.clientHeight - 36);
  const baseScale = Math.min(availW / area.pageW, availH / area.pageH);
  const cssPxPerMm = Math.max(0.25, baseScale * state.previewZoom);

  const sheetW = Math.round(area.pageW * cssPxPerMm);
  const sheetH = Math.round(area.pageH * cssPxPerMm);

  paperSheet.style.width = `${sheetW}px`;
  paperSheet.style.height = `${sheetH}px`;
  paperSheet.style.background = state.paper.paperBgColor || '#ffffff';

  // Margin guide overlay (preview only — never exported)
  if (marginGuide) {
    if (state.paper.showMarginGuide) {
      marginGuide.style.display = 'block';
      marginGuide.style.left = `${area.left * cssPxPerMm}px`;
      marginGuide.style.top = `${area.top * cssPxPerMm}px`;
      marginGuide.style.width = `${Math.max(0, area.printableW * cssPxPerMm)}px`;
      marginGuide.style.height = `${Math.max(0, area.printableH * cssPxPerMm)}px`;
    } else {
      marginGuide.style.display = 'none';
    }
  }

  // Render crisp HiDPI canvas
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  renderPageToCanvas(canvas, page, area, state.paper, imageMap, {
    pxPerMm: cssPxPerMm * dpr,
    transparent: false,
    isPreview: true,
    selectedItemId: state.selectedId,
    accentColor: getActiveAccentColor(),
  });

  if (emptyOverlay) {
    emptyOverlay.style.display = state.items.length === 0 ? 'flex' : 'none';
  }

  // Update pager & stage info chip
  const pageCount = latestLayout.pages.length;
  const pagerText = document.getElementById('pager-text');
  const prevBtn = document.getElementById('pager-prev');
  const nextBtn = document.getElementById('pager-next');
  if (pagerText) pagerText.textContent = `${state.currentPage + 1} / ${pageCount}`;
  if (prevBtn) prevBtn.disabled = state.currentPage <= 0;
  if (nextBtn) nextBtn.disabled = state.currentPage >= pageCount - 1;

  const chip = document.getElementById('stage-info-chip');
  if (chip) {
    const unit = getPaperDisplayUnit();
    const total = latestLayout.totalPlaced;
    const photoCount = state.items.length;
    const copyLabel =
      photoCount > 1
        ? `${photoCount} photos • ${total} total`
        : `${total} ${total === 1 ? 'copy' : 'copies'}`;
    chip.title =
      photoCount > 1
        ? `${total} total printed copies across ${photoCount} uploaded photos`
        : `${total} printed ${total === 1 ? 'copy' : 'copies'} on this layout`;
    chip.innerHTML = `
      <span class="mono">${escapeHtml(getSelectedPaperLabel())}</span>
      <span class="hide-mobile">•</span>
      <span class="hide-mobile">${escapeHtml(formatDimPair(area.pageW, area.pageH, unit, state.dpi))}</span>
      <span class="chip-count"><span class="mono">${escapeHtml(copyLabel)}</span></span>
    `;
  }

  const zoomLabel = document.getElementById('zoom-label');
  if (zoomLabel) zoomLabel.textContent = `${Math.round(state.previewZoom * 100)}%`;
}

function updateHeaderBadges() {
  const photosBadge = document.getElementById('tab-photos-badge');
  if (photosBadge) photosBadge.textContent = String(state.items.length);

  const exportTopBtn = document.getElementById('topbar-export-btn');
  if (exportTopBtn) exportTopBtn.disabled = state.items.length === 0;

  const mobileExportBtn = document.getElementById('mobile-export-btn');
  if (mobileExportBtn) mobileExportBtn.disabled = state.items.length === 0;

  const offlineSub = document.getElementById('offline-status-text');
  const offlineDot = document.getElementById('offline-status-dot');
  if (offlineSub && offlineDot) {
    if (!state.isOnline) {
      offlineSub.textContent = 'Offline mode • Ready';
      offlineDot.classList.add('offline');
    } else if (state.swReady) {
      offlineSub.textContent = 'Installed • Offline ready';
      offlineDot.classList.remove('offline');
    } else {
      offlineSub.textContent = 'Exact Print Layout Studio';
      offlineDot.classList.remove('offline');
    }
  }
}

function refreshLayoutAndUI() {
  recompute();
  renderSidebarBody();
  renderPreview();
  updateHeaderBadges();
}

// ---------------------------------------------------------------------------
// Shell & Modals HTML Rendering
// ---------------------------------------------------------------------------

function renderShell() {
  const app = document.getElementById('app');
  app.innerHTML = `
    <input
      id="hidden-file-input"
      type="file"
      accept="image/*"
      multiple
      hidden
    />

    <header class="topbar">
      <div class="brand">
        <div class="brand-icon">
          <img src="./icons/icon-192.png" alt="BITZ PRINT RESIZED logo" />
        </div>
        <div class="brand-text">
          <h1 class="brand-title">BITZ PRINT RESIZED</h1>
          <div class="brand-sub">
            <span id="offline-status-dot" class="status-dot"></span>
            <span id="offline-status-text">Exact Print Layout Studio</span>
          </div>
        </div>
      </div>

      <div class="topbar-actions">
        <button
          id="install-btn"
          class="icon-btn"
          title="Install App on Phone / Offline"
          aria-label="Install App on Phone"
        >
          ${iconSvg('smartphone', 18)}
        </button>
        <button
          id="bg-btn"
          class="icon-btn"
          title="Change Workspace Background"
          aria-label="Change Background"
        >
          ${iconSvg('palette', 18)}
        </button>
        <button
          id="theme-btn"
          class="icon-btn"
          title="Toggle Dark / Light Mode"
          aria-label="Toggle Dark or Light Mode"
        >
          ${iconSvg(state.theme === 'dark' ? 'sun' : 'moon', 18)}
        </button>
        <button
          id="topbar-export-btn"
          class="btn btn-primary"
          ${state.items.length === 0 ? 'disabled' : ''}
        >
          ${iconSvg('download', 16)}
          <span class="topbar-export-text">Save / Export</span>
        </button>
      </div>
    </header>

    <main class="workspace">
      <aside class="sidebar">
        <nav class="tab-nav" aria-label="Workspace Tabs">
          <button class="tab-btn ${state.activeTab === 'photos' ? 'active' : ''}" data-tab="photos">
            ${iconSvg('image', 15)}
            <span>Photos</span>
            <span id="tab-photos-badge" class="tab-badge">${state.items.length}</span>
          </button>
          <button class="tab-btn ${state.activeTab === 'paper' ? 'active' : ''}" data-tab="paper">
            ${iconSvg('sliders', 15)}
            <span>Paper</span>
          </button>
          <button class="tab-btn ${state.activeTab === 'export' ? 'active' : ''}" data-tab="export">
            ${iconSvg('download', 15)}
            <span>Save</span>
          </button>
        </nav>
        <div id="sidebar-body" class="sidebar-body"></div>
      </aside>

      <section id="stage" class="stage" aria-label="Print Sheet Preview">
        <div class="stage-toolbar">
          <div id="stage-info-chip" class="stage-chip"></div>
          <div class="stage-controls">
            <div class="pager" role="group" aria-label="Preview Zoom">
              <button id="zoom-out-btn" class="pager-btn" title="Preview zoom out">${iconSvg('zoomOut', 14)}</button>
              <span id="zoom-label" class="pager-text">100%</span>
              <button id="zoom-in-btn" class="pager-btn" title="Preview zoom in">${iconSvg('zoomIn', 14)}</button>
            </div>
            <div class="pager" role="group" aria-label="Pages">
              <button id="pager-prev" class="pager-btn" title="Previous page">${iconSvg('chevronLeft', 15)}</button>
              <span id="pager-text" class="pager-text">1 / 1</span>
              <button id="pager-next" class="pager-btn" title="Next page">${iconSvg('chevronRight', 15)}</button>
            </div>
          </div>
        </div>

        <div id="stage-scroll" class="stage-scroll">
          <div class="paper-frame">
            <div id="paper-sheet" class="paper-sheet">
              <div id="paper-margin-guide" class="paper-margin-guide"></div>
              <canvas id="paper-canvas" class="paper-canvas"></canvas>
              <div id="empty-paper-overlay" class="empty-paper-overlay">
                <div class="empty-icon">${iconSvg('imagePlus', 24)}</div>
                <strong>Ready to lay out your photos</strong>
                <p>Upload one or more pictures, type the exact print size, choose copies, and export ready to print.</p>
                <button id="empty-upload-btn" class="btn btn-primary btn-sm">
                  ${iconSvg('upload', 14)}
                  <span>Upload Photos</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        <button
          id="palette-fab"
          class="palette-fab"
          title="Switch Color Theme (Medusa / Vintage / Funky / Eco)"
          aria-label="Switch Color Theme"
        >
          ${iconSvg('palette', 20)}
        </button>
      </section>
    </main>

    <div class="mobile-footer">
      <button id="mobile-add-btn" class="btn btn-secondary">
        ${iconSvg('imagePlus', 16)}
        <span>Add Photo</span>
      </button>
      <button id="mobile-export-btn" class="btn btn-primary" ${state.items.length === 0 ? 'disabled' : ''}>
        ${iconSvg('download', 16)}
        <span>Save / Export</span>
      </button>
    </div>

    <div id="drop-overlay" class="drop-overlay">
      <div class="drop-overlay-card">
        <div class="upload-icon-wrap">${iconSvg('imagePlus', 24)}</div>
        <strong>Drop photos to add</strong>
        <span>Supports JPG, PNG, WebP — multiple files allowed</span>
      </div>
    </div>

    <div id="modal-layer"></div>
  `;

  bindShellEvents();
  renderSidebarBody();
  renderPreview();
  updateHeaderBadges();
}

// ---------------------------------------------------------------------------
// Sidebar Tab Rendering
// ---------------------------------------------------------------------------

function renderSidebarBody() {
  const container = document.getElementById('sidebar-body');
  if (!container) return;

  // Sync active tab classes
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === state.activeTab);
  });

  if (state.activeTab === 'photos') {
    container.innerHTML = buildPhotosTabHtml();
    bindPhotosTabEvents(container);
  } else if (state.activeTab === 'paper') {
    container.innerHTML = buildPaperTabHtml();
    bindPaperTabEvents(container);
  } else {
    container.innerHTML = buildExportTabHtml();
    bindExportTabEvents(container);
  }
}

function buildPhotosTabHtml() {
  const hasItems = state.items.length > 0;
  const uploadHtml = hasItems
    ? `
      <div class="section-header">
        <button id="add-more-photos-btn" class="btn btn-primary btn-block">
          ${iconSvg('imagePlus', 16)}
          <span>Add More Photos</span>
        </button>
      </div>
    `
    : `
      <button id="add-more-photos-btn" class="upload-box">
        <div class="upload-icon-wrap">${iconSvg('upload', 20)}</div>
        <strong>Upload Photos</strong>
        <span>Tap to choose one or multiple pictures</span>
      </button>
    `;

  const noteHtml = `
    <div class="mode-note">
      ${iconSvg('keyboard', 14)}
      <span>Type-mode exact resizing — pinch resize is disabled for accuracy.</span>
    </div>
  `;

  if (!hasItems) {
    return `${uploadHtml}${noteHtml}
      <div class="panel-section">
        <div class="section-header">
          <h3 class="section-title">Quick Tips</h3>
        </div>
        <div style="font-size:12px;color:var(--ink-secondary);line-height:1.5;display:flex;flex-direction:column;gap:6px;">
          <div>• Upload multiple pictures anytime — they auto-align neatly on your sheet.</div>
          <div>• Choose <strong>Fit (No Cut)</strong> to keep 100% of every photo visible, or <strong>Cut / Crop</strong> to fill the exact box.</div>
          <div>• Default export is <strong>300 DPI</strong> print-sharp at exact real-world size.</div>
        </div>
      </div>
    `;
  }

  const cardsHtml = state.items
    .map((item, index) => buildPhotoCardHtml(item, index))
    .join('');

  return `
    ${uploadHtml}
    ${noteHtml}
    <div class="photo-list">${cardsHtml}</div>
    <div class="panel-section" style="padding-top:6px;">
      <button id="clear-all-btn" class="btn btn-danger-soft btn-sm btn-block">
        ${iconSvg('trash', 14)}
        <span>Clear All Photos</span>
      </button>
    </div>
  `;
}

function buildPhotoCardHtml(item, index) {
  const isSelected = item.id === state.selectedId;
  const isOver = latestLayout.oversizeIds.has(item.id);
  const { cols, rows, maxCopies } = computeMaxPerPage(item, state.paper);
  const wVal = formatUnitValue(item.widthMm, item.unit, state.dpi);
  const hVal = formatUnitValue(item.heightMm, item.unit, state.dpi);

  const unitOpts = UNITS.map(
    (u) => `<option value="${u.id}" ${item.unit === u.id ? 'selected' : ''}>${u.label}</option>`
  ).join('');

  const presetOpts = PHOTO_PRESETS.map(
    (p) => `<option value="${p.id}" ${item.presetId === p.id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`
  ).join('');

  const fitLabel = item.fitMode === 'cut' ? 'Cut' : item.fitMode === 'stretch' ? 'Stretch' : 'No Cut';

  let bodyHtml = '';
  if (isSelected) {
    const oversizeBanner = isOver
      ? `
        <div class="oversize-banner">
          <strong>${iconSvg('alert', 14)} Larger than printable paper area</strong>
          <span>To avoid cutting off your photo, resize it to fit or switch paper orientation.</span>
          <div class="oversize-actions">
            <button class="btn btn-secondary btn-sm" data-action="fit-page" data-id="${item.id}">Fit inside page</button>
            <button class="btn btn-secondary btn-sm" data-action="toggle-orient">
              Switch to ${state.paper.orientation === 'portrait' ? 'Landscape' : 'Portrait'}
            </button>
          </div>
        </div>
      `
      : '';

    const cropControls =
      item.fitMode === 'cut'
        ? `
          <div class="crop-panel">
            <div style="display:flex;flex-direction:column;gap:4px;flex:1;">
              <span class="field-label">Crop Focus Position</span>
              <div class="grid-2">
                <div class="input-group">
                  <input class="input input-mono" type="number" inputmode="numeric" min="0" max="100" step="1"
                    data-field="cropX" data-id="${item.id}" value="${Math.round(item.cropX ?? 50)}" aria-label="Crop X percent" />
                  <span class="input-suffix">X%</span>
                </div>
                <div class="input-group">
                  <input class="input input-mono" type="number" inputmode="numeric" min="0" max="100" step="1"
                    data-field="cropY" data-id="${item.id}" value="${Math.round(item.cropY ?? 50)}" aria-label="Crop Y percent" />
                  <span class="input-suffix">Y%</span>
                </div>
              </div>
            </div>
            <div class="anchor-grid" aria-label="Crop anchor presets">
              ${CROP_ANCHORS.map(
                (a) =>
                  `<button class="anchor-dot ${Math.round(item.cropX ?? 50) === a.x && Math.round(item.cropY ?? 50) === a.y ? 'active' : ''}"
                    title="${a.label}" data-action="crop-anchor" data-id="${item.id}" data-x="${a.x}" data-y="${a.y}"></button>`
              ).join('')}
            </div>
          </div>
        `
        : '';

    bodyHtml = `
      <div class="photo-card-body">
        ${oversizeBanner}

        <div class="field">
          <label class="field-label">Quick Print Size Preset</label>
          <select class="select" data-field="presetId" data-id="${item.id}">${presetOpts}</select>
        </div>

        <div class="field">
          <div class="field-label">
            <span>Exact Size (type mode)</span>
            <span class="field-hint">${item.naturalWidth} × ${item.naturalHeight} px original</span>
          </div>
          <div class="dim-row">
            <div class="input-group">
              <input class="input input-mono" type="number" inputmode="decimal" step="any" min="0.1"
                data-field="width" data-id="${item.id}" value="${wVal}" aria-label="Width" />
              <span class="input-suffix">W</span>
            </div>
            <button class="lock-btn ${item.lockAspect ? 'active' : ''}"
              data-action="toggle-lock" data-id="${item.id}"
              title="${item.lockAspect ? 'Aspect ratio locked' : 'Aspect ratio unlocked'}">
              ${iconSvg(item.lockAspect ? 'lock' : 'unlock', 14)}
            </button>
            <div class="input-group">
              <input class="input input-mono" type="number" inputmode="decimal" step="any" min="0.1"
                data-field="height" data-id="${item.id}" value="${hVal}" aria-label="Height" />
              <span class="input-suffix">H</span>
            </div>
            <div class="unit-select-wrap">
              <select class="select input-mono" data-field="unit" data-id="${item.id}" aria-label="Size unit">${unitOpts}</select>
            </div>
          </div>
        </div>

        <div class="field">
          <label class="field-label">
            <span>Fit / Cut Option</span>
            <span class="field-hint">${item.fitMode === 'fit' ? 'Zero cropping' : item.fitMode === 'cut' ? 'Fills box (crops edge)' : 'Fills exact W × H'}</span>
          </label>
          <div class="segmented">
            <button class="seg-btn ${item.fitMode === 'fit' ? 'active' : ''}" data-action="fit-mode" data-id="${item.id}" data-mode="fit">
              ${iconSvg('fit', 13)} Fit (No Cut)
            </button>
            <button class="seg-btn ${item.fitMode === 'cut' ? 'active' : ''}" data-action="fit-mode" data-id="${item.id}" data-mode="cut">
              ${iconSvg('crop', 13)} Cut / Fill
            </button>
            <button class="seg-btn ${item.fitMode === 'stretch' ? 'active' : ''}" data-action="fit-mode" data-id="${item.id}" data-mode="stretch">
              ${iconSvg('stretch', 13)} Stretch
            </button>
          </div>
        </div>

        ${cropControls}

        <div class="field">
          <div class="field-label">
            <span>Auto-Copy Quantity</span>
            <span class="field-hint" data-card-total-hint="${item.id}">${
              state.items.length > 1
                ? `This: ${normalizeCopies(item.copies)} • Sheet: ${latestLayout.totalPlaced}`
                : maxCopies > 0
                  ? `Max ${maxCopies}/page (${cols}×${rows})`
                  : 'Oversize'
            }</span>
          </div>
          <div style="display:flex;align-items:center;gap:8px;">
            <div class="stepper" style="flex:1;height:38px;">
              <button class="stepper-btn" style="width:38px;" data-action="copy-dec" data-id="${item.id}" aria-label="Decrease copies">−</button>
              <input class="stepper-input" style="flex:1;width:auto;" type="number" inputmode="numeric" min="1" max="500"
                data-field="copies" data-id="${item.id}" value="${normalizeCopies(item.copies)}" aria-label="Copies count" />
              <button class="stepper-btn" style="width:38px;" data-action="copy-inc" data-id="${item.id}" aria-label="Increase copies">+</button>
            </div>
            <button class="btn btn-soft" data-action="fill-page" data-id="${item.id}" ${maxCopies === 0 ? 'disabled' : ''}>
              ${iconSvg('grid', 14)}
              <span>Fill Page</span>
            </button>
          </div>
        </div>

        <div class="card-actions-bar">
          <div class="card-actions-left">
            <button class="icon-btn" title="Rotate 90°" data-action="rotate" data-id="${item.id}">
              ${iconSvg('rotateCw', 14)}
            </button>
            <button class="icon-btn" title="Duplicate photo item" data-action="duplicate" data-id="${item.id}">
              ${iconSvg('copy', 14)}
            </button>
            <button class="icon-btn" title="Move up" data-action="move-up" data-id="${item.id}" ${index === 0 ? 'disabled' : ''}>
              ${iconSvg('arrowUp', 14)}
            </button>
            <button class="icon-btn" title="Move down" data-action="move-down" data-id="${item.id}" ${index === state.items.length - 1 ? 'disabled' : ''}>
              ${iconSvg('arrowDown', 14)}
            </button>
          </div>
          <button class="btn btn-danger-soft btn-sm" data-action="remove" data-id="${item.id}">
            ${iconSvg('trash', 13)}
            <span>Remove</span>
          </button>
        </div>
      </div>
    `;
  }

  const safeCopies = normalizeCopies(item.copies);
  const headerControlHtml = isSelected
    ? `<span class="copies-pill" data-card-copies="${item.id}" title="Copies for this photo">×${safeCopies}</span>`
    : `<div class="stepper" onclick="event.stopPropagation()">
         <button class="stepper-btn" data-action="copy-dec" data-id="${item.id}" aria-label="Decrease copies">−</button>
         <input class="stepper-input" type="number" inputmode="numeric" min="1" max="500"
           data-field="copies" data-id="${item.id}" value="${safeCopies}" aria-label="Copies" />
         <button class="stepper-btn" data-action="copy-inc" data-id="${item.id}" aria-label="Increase copies">+</button>
       </div>`;

  return `
    <div class="photo-card ${isSelected ? 'selected' : ''} ${isOver ? 'oversize' : ''}" data-card="${item.id}">
      <div class="photo-card-head" data-action="select-card" data-id="${item.id}">
        <div class="photo-thumb">
          <img src="${item.dataUrl}" alt="${escapeHtml(item.name)}" style="transform: rotate(${item.rotation || 0}deg);" />
        </div>
        <div class="photo-meta">
          <div class="photo-name">${escapeHtml(item.name)}</div>
          <div class="photo-dims">
            <span data-card-dim="${item.id}">${escapeHtml(formatDimPair(item.widthMm, item.heightMm, item.unit, state.dpi))}</span>
            <span class="mini-tag ${isOver ? 'warn' : ''}">${isOver ? 'Oversize' : fitLabel}</span>
          </div>
        </div>
        ${headerControlHtml}
      </div>
      ${bodyHtml}
    </div>
  `;
}

function buildPaperTabHtml() {
  const p = state.paper;
  const u = getPaperDisplayUnit();
  const unitOpts = UNITS.map(
    (item) => `<option value="${item.id}" ${u === item.id ? 'selected' : ''}>${item.label}</option>`
  ).join('');

  // Group paper presets cleanly
  const groups = ['Standard', 'ISO Paper', 'Photo Paper', 'Custom'];
  const presetOptions = groups
    .map((g) => {
      const list = PAPER_PRESETS.filter((x) => x.group === g);
      return `<optgroup label="${g}">${list
        .map(
          (x) =>
            `<option value="${x.id}" ${p.presetId === x.id ? 'selected' : ''}>${escapeHtml(x.name)} (${x.note})</option>`
        )
        .join('')}</optgroup>`;
    })
    .join('');

  const { pageW, pageH } = getPrintableArea(p);

  return `
    <div class="panel-section">
      <div class="section-header">
        <h3 class="section-title">Document Size</h3>
      </div>

      <div class="field">
        <label class="field-label">Paper Preset</label>
        <select id="paper-preset-select" class="select">${presetOptions}</select>
      </div>

      <div class="field">
        <label class="field-label">Orientation</label>
        <div class="segmented">
          <button class="seg-btn ${p.orientation === 'portrait' ? 'active' : ''}" data-paper-orient="portrait">Portrait</button>
          <button class="seg-btn ${p.orientation === 'landscape' ? 'active' : ''}" data-paper-orient="landscape">Landscape</button>
        </div>
      </div>

      <div class="field">
        <label class="field-label">Exact Paper Dimensions (type mode)</label>
        <div class="dim-row">
          <div class="input-group">
            <input id="paper-w-input" class="input input-mono" type="number" inputmode="decimal" step="any" min="1"
              value="${formatUnitValue(pageW, u, state.dpi)}" />
            <span class="input-suffix">W</span>
          </div>
          <span style="text-align:center;color:var(--ink-muted);font-weight:700;padding-bottom:9px;">×</span>
          <div class="input-group">
            <input id="paper-h-input" class="input input-mono" type="number" inputmode="decimal" step="any" min="1"
              value="${formatUnitValue(pageH, u, state.dpi)}" />
            <span class="input-suffix">H</span>
          </div>
          <div class="unit-select-wrap">
            <select id="paper-unit-select" class="select input-mono">${unitOpts}</select>
          </div>
        </div>
      </div>

      <div class="field">
        <label class="field-label">Default Unit for New Photos</label>
        <div class="segmented">
          ${['in', 'mm', 'cm', 'px'].map(
            (unitId) =>
              `<button class="seg-btn ${state.defaultUnit === unitId ? 'active' : ''}" data-default-unit="${unitId}">${unitId}</button>`
          ).join('')}
        </div>
      </div>
    </div>

    <div class="panel-section">
      <div class="section-header">
        <h3 class="section-title">Auto Alignment</h3>
      </div>

      <div class="align-row">
        <div class="field">
          <label class="field-label">Horizontal</label>
          <div class="segmented">
            <button class="seg-btn ${p.alignH === 'left' ? 'active' : ''}" data-align-h="left" title="Align Left">${iconSvg('alignLeft', 14)}</button>
            <button class="seg-btn ${p.alignH === 'center' ? 'active' : ''}" data-align-h="center" title="Align Center">${iconSvg('alignCenter', 14)}</button>
            <button class="seg-btn ${p.alignH === 'right' ? 'active' : ''}" data-align-h="right" title="Align Right">${iconSvg('alignRight', 14)}</button>
            <button class="seg-btn ${p.alignH === 'between' ? 'active' : ''}" data-align-h="between" title="Spread Evenly">${iconSvg('stretch', 14)}</button>
          </div>
        </div>
        <div class="field">
          <label class="field-label">Vertical</label>
          <div class="segmented">
            <button class="seg-btn ${p.alignV === 'top' ? 'active' : ''}" data-align-v="top" title="Align Top">${iconSvg('alignTop', 14)}</button>
            <button class="seg-btn ${p.alignV === 'center' ? 'active' : ''}" data-align-v="center" title="Align Center">${iconSvg('alignMiddle', 14)}</button>
            <button class="seg-btn ${p.alignV === 'bottom' ? 'active' : ''}" data-align-v="bottom" title="Align Bottom">${iconSvg('alignBottom', 14)}</button>
          </div>
        </div>
      </div>
    </div>

    <div class="panel-section">
      <div class="section-header">
        <h3 class="section-title">Margins & Spacing (${u})</h3>
        <button id="margin-link-btn" class="btn btn-sm ${p.marginLinked ? 'btn-soft' : 'btn-secondary'}">
          ${iconSvg(p.marginLinked ? 'lock' : 'unlock', 12)}
          <span>${p.marginLinked ? 'Uniform' : 'Custom'}</span>
        </button>
      </div>

      ${
        p.marginLinked
          ? `
            <div class="grid-3">
              <div class="field">
                <label class="field-label">Margin</label>
                <div class="input-group">
                  <input id="margin-all-input" class="input input-mono" type="number" inputmode="decimal" step="any" min="0"
                    value="${formatUnitValue(p.marginTopMm, u, state.dpi)}" />
                </div>
              </div>
              <div class="field">
                <label class="field-label">Gap X</label>
                <div class="input-group">
                  <input id="gap-x-input" class="input input-mono" type="number" inputmode="decimal" step="any" min="0"
                    value="${formatUnitValue(p.gapXMm, u, state.dpi)}" />
                </div>
              </div>
              <div class="field">
                <label class="field-label">Gap Y</label>
                <div class="input-group">
                  <input id="gap-y-input" class="input input-mono" type="number" inputmode="decimal" step="any" min="0"
                    value="${formatUnitValue(p.gapYMm, u, state.dpi)}" />
                </div>
              </div>
            </div>
          `
          : `
            <div class="grid-4">
              <div class="field">
                <label class="field-label">Top</label>
                <input id="margin-top-input" class="input input-mono" type="number" inputmode="decimal" step="any" min="0"
                  value="${formatUnitValue(p.marginTopMm, u, state.dpi)}" />
              </div>
              <div class="field">
                <label class="field-label">Right</label>
                <input id="margin-right-input" class="input input-mono" type="number" inputmode="decimal" step="any" min="0"
                  value="${formatUnitValue(p.marginRightMm, u, state.dpi)}" />
              </div>
              <div class="field">
                <label class="field-label">Bottom</label>
                <input id="margin-bottom-input" class="input input-mono" type="number" inputmode="decimal" step="any" min="0"
                  value="${formatUnitValue(p.marginBottomMm, u, state.dpi)}" />
              </div>
              <div class="field">
                <label class="field-label">Left</label>
                <input id="margin-left-input" class="input input-mono" type="number" inputmode="decimal" step="any" min="0"
                  value="${formatUnitValue(p.marginLeftMm, u, state.dpi)}" />
              </div>
            </div>
            <div class="grid-2">
              <div class="field">
                <label class="field-label">Horizontal Gap</label>
                <input id="gap-x-input" class="input input-mono" type="number" inputmode="decimal" step="any" min="0"
                  value="${formatUnitValue(p.gapXMm, u, state.dpi)}" />
              </div>
              <div class="field">
                <label class="field-label">Vertical Gap</label>
                <input id="gap-y-input" class="input input-mono" type="number" inputmode="decimal" step="any" min="0"
                  value="${formatUnitValue(p.gapYMm, u, state.dpi)}" />
              </div>
            </div>
          `
      }
    </div>

    <div class="panel-section">
      <div class="section-header">
        <h3 class="section-title">Print Guides & Sheet Color</h3>
      </div>

      <div class="toggle-row" data-toggle-paper="showCutBorder">
        <div class="toggle-label">
          <strong>Cut Border Lines</strong>
          <span>Thin frame around each photo slot (included in export)</span>
        </div>
        <div class="switch ${p.showCutBorder ? 'on' : ''}"></div>
      </div>

      <div class="toggle-row" data-toggle-paper="showCropMarks">
        <div class="toggle-label">
          <strong>Corner Crop Marks</strong>
          <span>Print-shop corner tick marks for crisp scissor cutting</span>
        </div>
        <div class="switch ${p.showCropMarks ? 'on' : ''}"></div>
      </div>

      <div class="toggle-row" data-toggle-paper="showMarginGuide">
        <div class="toggle-label">
          <strong>Safe Margin Guide</strong>
          <span>Dashed preview line only (never printed)</span>
        </div>
        <div class="switch ${p.showMarginGuide ? 'on' : ''}"></div>
      </div>

      <div class="color-picker-row">
        <div class="toggle-label">
          <strong>Paper Sheet Background</strong>
          <span>Color of the exported print sheet</span>
        </div>
        <div style="display:flex;align-items:center;gap:6px;">
          <button id="paper-bg-reset" class="btn btn-secondary btn-sm">White</button>
          <input id="paper-bg-color" class="color-input" type="color" value="${p.paperBgColor || '#ffffff'}" />
        </div>
      </div>
    </div>
  `;
}

function buildExportInnerHtml() {
  const safe = computeSafeExportDpi(latestLayout.area, state.dpi);
  const pageCount = latestLayout.pages.length;
  const hasItems = state.items.length > 0;
  const hasOversize = latestLayout.oversizeIds.size > 0;

  return `
    ${
      hasOversize
        ? `<div class="oversize-banner">
             <strong>${iconSvg('alert', 14)} One or more photos are larger than the paper</strong>
             <span>Go back to <b>Photos</b> tab and tap <b>Fit inside page</b> before printing to prevent cutting.</span>
           </div>`
        : ''
    }

    <div class="export-stats">
      <span>Paper: <code>${escapeHtml(getSelectedPaperLabel())}</code></span>
      <span>Pages: <code>${pageCount}</code></span>
      <span>Copies: <code>${latestLayout.totalPlaced}</code></span>
      <span>Output: <code>${safe.widthPx} × ${safe.heightPx} px</code></span>
    </div>

    ${
      safe.clamped
        ? `<div class="mode-note">
             ${iconSvg('alert', 14)}
             <span>Auto-adjusted to <b>${safe.safeDpi} DPI</b> for safe phone memory. Exact physical size is preserved.</span>
           </div>`
        : ''
    }

    <div class="field">
      <label class="field-label">File Name</label>
      <input class="input" type="text" data-export-name value="${escapeHtml(state.exportName)}" placeholder="BITZ-PRINT-RESIZED" />
    </div>

    <div class="field">
      <label class="field-label">Print Quality (DPI)</label>
      <div class="segmented">
        <button class="seg-btn ${state.dpi === 150 ? 'active' : ''}" data-export-dpi="150">150 DPI</button>
        <button class="seg-btn ${state.dpi === 300 ? 'active' : ''}" data-export-dpi="300">300 DPI (Best)</button>
        <button class="seg-btn ${state.dpi === 600 ? 'active' : ''}" data-export-dpi="600">600 DPI</button>
      </div>
    </div>

    <div class="toggle-row" data-toggle-transparent>
      <div class="toggle-label">
        <strong>Transparent Background (PNG / WebP)</strong>
        <span>Great for stickers & Cricut/Silhouette cuts</span>
      </div>
      <div class="switch ${state.transparentPng ? 'on' : ''}"></div>
    </div>

    ${
      state.exportBusy
        ? `<div class="progress-box"><div class="spinner"></div><span>${escapeHtml(state.exportMessage)}</span></div>`
        : ''
    }

    <div class="export-grid">
      <button class="export-card" data-export-format="pdf" ${!hasItems || state.exportBusy ? 'disabled' : ''}>
        <div class="export-card-icon">${iconSvg('fileText', 18)}</div>
        <div class="export-card-info">
          <strong>PDF Document (.pdf)</strong>
          <span>Exact print size, best for printing shops & multi-page</span>
        </div>
      </button>

      <button class="export-card" data-export-format="jpg" ${!hasItems || state.exportBusy ? 'disabled' : ''}>
        <div class="export-card-icon">${iconSvg('fileImage', 18)}</div>
        <div class="export-card-info">
          <strong>JPG Image (.jpg)</strong>
          <span>${pageCount > 1 ? 'All pages auto-packed into ZIP' : 'High-quality photo sheet'}</span>
        </div>
      </button>

      <button class="export-card" data-export-format="png" ${!hasItems || state.exportBusy ? 'disabled' : ''}>
        <div class="export-card-icon">${iconSvg('layers', 18)}</div>
        <div class="export-card-info">
          <strong>PNG Image (.png)</strong>
          <span>${pageCount > 1 ? 'Lossless sheets packed into ZIP' : 'Lossless sharp edges'}</span>
        </div>
      </button>

      <button class="export-card" data-export-format="docx" ${!hasItems || state.exportBusy ? 'disabled' : ''}>
        <div class="export-card-icon">${iconSvg('fileType', 18)}</div>
        <div class="export-card-info">
          <strong>Word Doc (.docx)</strong>
          <span>Exact size for Word, WPS Office & Google Docs</span>
        </div>
      </button>

      <button class="export-card" data-export-format="webp" ${!hasItems || state.exportBusy ? 'disabled' : ''}>
        <div class="export-card-icon">${iconSvg('sparkles', 18)}</div>
        <div class="export-card-info">
          <strong>WebP Image (.webp)</strong>
          <span>Compact file size with sharp detail</span>
        </div>
      </button>

      <button class="export-card" data-export-format="zip-png" ${!hasItems || state.exportBusy ? 'disabled' : ''}>
        <div class="export-card-icon">${iconSvg('archive', 18)}</div>
        <div class="export-card-info">
          <strong>ZIP Bundle (.zip)</strong>
          <span>All ${pageCount} page${pageCount === 1 ? '' : 's'} as PNG inside one ZIP</span>
        </div>
      </button>

      <button class="export-card" style="grid-column:1 / -1;" data-export-format="print" ${!hasItems || state.exportBusy ? 'disabled' : ''}>
        <div class="export-card-icon">${iconSvg('printer', 18)}</div>
        <div class="export-card-info">
          <strong>Direct Print (Actual Size / 100%)</strong>
          <span>Print straight to your printer — remember to pick Scale: 100% / Actual Size</span>
        </div>
      </button>
    </div>
  `;
}

function buildExportTabHtml() {
  return `<div class="panel-section">${buildExportInnerHtml()}</div>`;
}

// ---------------------------------------------------------------------------
// Export Handler
// ---------------------------------------------------------------------------

async function runExport(format) {
  if (state.items.length === 0 || state.exportBusy) return;
  state.exportBusy = true;
  state.exportMessage = 'Starting export...';
  renderSidebarBody();
  renderModalLayer();

  try {
    const common = {
      layout: latestLayout,
      paper: state.paper,
      imageMap,
      dpi: state.dpi,
      baseName: state.exportName,
      onProgress: (msg) => {
        state.exportMessage = msg;
        const els = document.querySelectorAll('.progress-box span');
        els.forEach((el) => {
          el.textContent = msg;
        });
      },
    };

    let result;
    if (format === 'pdf') {
      result = await exportPDF(common);
    } else if (format === 'jpg') {
      result = await exportImages({ ...common, format: 'jpg' });
    } else if (format === 'png') {
      result = await exportImages({ ...common, format: 'png', transparent: state.transparentPng });
    } else if (format === 'webp') {
      result = await exportImages({ ...common, format: 'webp', transparent: state.transparentPng });
    } else if (format === 'zip-png') {
      result = await exportImages({
        ...common,
        format: 'png',
        transparent: state.transparentPng,
        forceZip: true,
      });
    } else if (format === 'docx') {
      result = await exportDOCX(common);
    } else if (format === 'print') {
      result = await printDirectly(common);
    }

    if (result) {
      showToast(
        result.format === 'PRINT'
          ? 'Print dialog opened — set Scale to 100% / Actual Size.'
          : `Saved ${result.format} (${result.pages} page${result.pages === 1 ? '' : 's'} @ ${result.safeDpi} DPI)!`
      );
    }
  } catch (err) {
    console.error(err);
    showToast(`Export failed: ${err?.message || 'Unknown error'}`, 'error', 4000);
  } finally {
    state.exportBusy = false;
    state.exportMessage = '';
    renderSidebarBody();
    renderModalLayer();
  }
}

// ---------------------------------------------------------------------------
// Popovers & Modals (Background Theme, Export Dialog, Install Offline Guide)
// ---------------------------------------------------------------------------

function renderModalLayer() {
  const layer = document.getElementById('modal-layer');
  if (!layer) return;

  if (state.showBgPopover) {
    const paletteSwatches = COLOR_PALETTES.map((p) => {
      const swatchBg = state.theme === 'dark' ? p.darkBg : p.lightBg;
      return `
        <button class="palette-btn ${state.palette === p.id ? 'active' : ''}" data-palette-choice="${p.id}">
          <span class="palette-swatch" style="background:linear-gradient(135deg, ${p.primary} 55%, ${swatchBg} 55%);"></span>
          <span class="swatch-name">${p.name}</span>
        </button>
      `;
    }).join('');

    const swatches = BG_THEMES.map((t) => {
      const bg = state.theme === 'dark' ? t.previewDark : t.previewLight;
      return `
        <button class="swatch-btn ${state.bgTheme === t.id ? 'active' : ''}" data-bg-choice="${t.id}">
          <span class="swatch-circle" style="background:${bg};"></span>
          <span class="swatch-name">${t.name}</span>
        </button>
      `;
    }).join('');

    layer.innerHTML = `
      <div class="popover-backdrop" id="bg-backdrop">
        <div class="popover-card" onclick="event.stopPropagation()">
          <div class="section-header">
            <strong style="font-family:var(--font-display);font-size:13px;letter-spacing:0.03em;">Theme &amp; Backdrop</strong>
            <button class="icon-btn" style="width:30px;height:30px;" id="close-bg-popover">${iconSvg('x', 15)}</button>
          </div>

          <div class="field">
            <span class="field-label">Color Theme</span>
            <div class="palette-grid">${paletteSwatches}</div>
          </div>

          <div class="segmented">
            <button class="seg-btn ${state.theme === 'light' ? 'active' : ''}" data-mode-choice="light">
              ${iconSvg('sun', 13)} Light
            </button>
            <button class="seg-btn ${state.theme === 'dark' ? 'active' : ''}" data-mode-choice="dark">
              ${iconSvg('moon', 13)} Dark
            </button>
          </div>

          <div class="field">
            <span class="field-label">Workspace Backdrop</span>
            <div class="swatch-grid">${swatches}</div>
          </div>

          <div class="color-picker-row">
            <span style="font-size:12px;font-weight:700;">Custom Backdrop</span>
            <div style="display:flex;align-items:center;gap:6px;">
              <input id="custom-bg-input" class="color-input" type="color" value="${state.customBgColor}" />
            </div>
          </div>
          <div class="toggle-row" id="toggle-grain-row" style="padding:2px 0 0;">
            <div class="toggle-label">
              <strong>Subtle Studio Dots</strong>
              <span>Soft texture on preview backdrop</span>
            </div>
            <div class="switch ${state.showGrain ? 'on' : ''}"></div>
          </div>
        </div>
      </div>
    `;

    layer.querySelector('#bg-backdrop')?.addEventListener('click', () => {
      state.showBgPopover = false;
      renderModalLayer();
    });
    layer.querySelector('#close-bg-popover')?.addEventListener('click', () => {
      state.showBgPopover = false;
      renderModalLayer();
    });
    layer.querySelectorAll('[data-palette-choice]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.palette = btn.dataset.paletteChoice;
        applyThemeAttrs();
        persistPrefs();
        renderPreview();
        renderModalLayer();
      });
    });
    layer.querySelectorAll('[data-mode-choice]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.theme = btn.dataset.modeChoice === 'dark' ? 'dark' : 'light';
        applyThemeAttrs();
        persistPrefs();
        const themeBtn = document.getElementById('theme-btn');
        if (themeBtn) themeBtn.innerHTML = iconSvg(state.theme === 'dark' ? 'sun' : 'moon', 18);
        renderPreview();
        renderModalLayer();
      });
    });
    layer.querySelectorAll('[data-bg-choice]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.bgTheme = btn.dataset.bgChoice;
        applyThemeAttrs();
        persistPrefs();
        renderModalLayer();
      });
    });
    layer.querySelector('#custom-bg-input')?.addEventListener('input', (e) => {
      state.customBgColor = e.target.value;
      state.bgTheme = 'custom';
      applyThemeAttrs();
      persistPrefs();
    });
    layer.querySelector('#toggle-grain-row')?.addEventListener('click', () => {
      state.showGrain = !state.showGrain;
      persistPrefs();
      renderPreview();
      renderModalLayer();
    });
    return;
  }

  if (state.showExportModal) {
    layer.innerHTML = `
      <div class="modal-backdrop" id="export-backdrop">
        <div class="modal-card" onclick="event.stopPropagation()">
          <div class="modal-head">
            <h2>Save / Export Document</h2>
            <button class="icon-btn" style="width:32px;height:32px;" id="close-export-modal">${iconSvg('x', 18)}</button>
          </div>
          <div class="modal-body" id="export-modal-body">
            ${buildExportInnerHtml()}
          </div>
        </div>
      </div>
    `;
    layer.querySelector('#export-backdrop')?.addEventListener('click', () => {
      if (!state.exportBusy) {
        state.showExportModal = false;
        renderModalLayer();
      }
    });
    layer.querySelector('#close-export-modal')?.addEventListener('click', () => {
      if (!state.exportBusy) {
        state.showExportModal = false;
        renderModalLayer();
      }
    });
    bindExportTabEvents(layer.querySelector('#export-modal-body'));
    return;
  }

  if (state.showInstallModal) {
    const canNativeInstall = Boolean(state.deferredInstallPrompt);
    layer.innerHTML = `
      <div class="modal-backdrop" id="install-backdrop">
        <div class="modal-card" onclick="event.stopPropagation()">
          <div class="modal-head">
            <h2>Install on Phone (Offline)</h2>
            <button class="icon-btn" style="width:32px;height:32px;" id="close-install-modal">${iconSvg('x', 18)}</button>
          </div>
          <div class="modal-body">
            <div class="mode-note">
              ${iconSvg('check', 14)}
              <span><b>BITZ PRINT RESIZED</b> works 100% offline once installed — no internet needed!</span>
            </div>

            ${
              canNativeInstall
                ? `<button id="native-install-btn" class="btn btn-primary btn-lg btn-block">
                     ${iconSvg('smartphone', 18)}
                     <span>Install App Now</span>
                   </button>`
                : ''
            }

            <div class="field">
              <strong style="font-size:13px;">Android (Chrome / Edge / Brave)</strong>
              <div class="install-steps">
                <div class="install-step"><span class="step-num">1</span><span>Open this app link in <b>Chrome</b> on your phone.</span></div>
                <div class="install-step"><span class="step-num">2</span><span>Tap the <b>⋮ Menu</b> icon in the top-right corner.</span></div>
                <div class="install-step"><span class="step-num">3</span><span>Tap <b>Install app</b> or <b>Add to Home screen</b>.</span></div>
              </div>
            </div>

            <div class="field">
              <strong style="font-size:13px;">iPhone / iPad (Safari)</strong>
              <div class="install-steps">
                <div class="install-step"><span class="step-num">1</span><span>Open this app link in <b>Safari</b>.</span></div>
                <div class="install-step"><span class="step-num">2</span><span>Tap the <b>Share</b> button at the bottom.</span></div>
                <div class="install-step"><span class="step-num">3</span><span>Select <b>Add to Home Screen</b> → tap <b>Add</b>.</span></div>
              </div>
            </div>

            <div style="font-size:11.5px;color:var(--ink-muted);line-height:1.45;">
              Your uploaded photos, sizes, and background preferences are saved privately on your device using offline browser storage. Nothing is ever sent to any server.
            </div>
          </div>
        </div>
      </div>
    `;

    layer.querySelector('#install-backdrop')?.addEventListener('click', () => {
      state.showInstallModal = false;
      renderModalLayer();
    });
    layer.querySelector('#close-install-modal')?.addEventListener('click', () => {
      state.showInstallModal = false;
      renderModalLayer();
    });
    layer.querySelector('#native-install-btn')?.addEventListener('click', async () => {
      if (!state.deferredInstallPrompt) return;
      state.deferredInstallPrompt.prompt();
      const choice = await state.deferredInstallPrompt.userChoice;
      state.deferredInstallPrompt = null;
      state.showInstallModal = false;
      renderModalLayer();
      if (choice.outcome === 'accepted') {
        showToast('BITZ PRINT RESIZED installed!');
      }
    });
    return;
  }

  layer.innerHTML = '';
}

// ---------------------------------------------------------------------------
// Event Binding
// ---------------------------------------------------------------------------

function bindShellEvents() {
  document.getElementById('hidden-file-input')?.addEventListener('change', (e) => {
    handleFiles(e.target.files);
  });

  document.getElementById('empty-upload-btn')?.addEventListener('click', openFilePicker);
  document.getElementById('mobile-add-btn')?.addEventListener('click', openFilePicker);

  document.getElementById('theme-btn')?.addEventListener('click', () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    applyThemeAttrs();
    persistPrefs();
    document.getElementById('theme-btn').innerHTML = iconSvg(state.theme === 'dark' ? 'sun' : 'moon', 18);
    renderPreview();
  });

  document.getElementById('palette-fab')?.addEventListener('click', cyclePalette);

  document.getElementById('bg-btn')?.addEventListener('click', () => {
    state.showBgPopover = !state.showBgPopover;
    state.showExportModal = false;
    state.showInstallModal = false;
    renderModalLayer();
  });

  document.getElementById('install-btn')?.addEventListener('click', () => {
    state.showInstallModal = true;
    state.showBgPopover = false;
    state.showExportModal = false;
    renderModalLayer();
  });

  const openExport = () => {
    if (state.items.length === 0) return;
    state.showExportModal = true;
    state.showBgPopover = false;
    state.showInstallModal = false;
    renderModalLayer();
  };
  document.getElementById('topbar-export-btn')?.addEventListener('click', openExport);
  document.getElementById('mobile-export-btn')?.addEventListener('click', openExport);

  // Tabs
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeTab = btn.dataset.tab;
      renderSidebarBody();
    });
  });

  // Pager & Preview Zoom Buttons (strictly buttons, zero pinch resize)
  document.getElementById('pager-prev')?.addEventListener('click', () => {
    if (state.currentPage > 0) {
      state.currentPage--;
      renderPreview();
    }
  });
  document.getElementById('pager-next')?.addEventListener('click', () => {
    if (state.currentPage < latestLayout.pages.length - 1) {
      state.currentPage++;
      renderPreview();
    }
  });
  document.getElementById('zoom-out-btn')?.addEventListener('click', () => {
    state.previewZoom = clamp(Number((state.previewZoom - 0.15).toFixed(2)), 0.5, 2.5);
    renderPreview();
  });
  document.getElementById('zoom-in-btn')?.addEventListener('click', () => {
    state.previewZoom = clamp(Number((state.previewZoom + 0.15).toFixed(2)), 0.5, 2.5);
    renderPreview();
  });

  // Strictly block pinch-to-zoom gestures inside preview stage & across canvas
  const stage = document.getElementById('stage');
  if (stage) {
    stage.addEventListener(
      'touchmove',
      (e) => {
        if (e.touches && e.touches.length > 1) {
          e.preventDefault();
        }
      },
      { passive: false }
    );
    stage.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
    stage.addEventListener('gesturechange', (e) => e.preventDefault(), { passive: false });
    stage.addEventListener('gestureend', (e) => e.preventDefault(), { passive: false });
    stage.addEventListener(
      'wheel',
      (e) => {
        if (e.ctrlKey) e.preventDefault();
      },
      { passive: false }
    );
  }

  // Global drag-and-drop upload
  let dragCounter = 0;
  const overlay = document.getElementById('drop-overlay');
  window.addEventListener('dragenter', (e) => {
    if (e.dataTransfer?.types?.includes('Files')) {
      dragCounter++;
      overlay?.classList.add('show');
    }
  });
  window.addEventListener('dragleave', () => {
    dragCounter = Math.max(0, dragCounter - 1);
    if (dragCounter === 0) overlay?.classList.remove('show');
  });
  window.addEventListener('dragover', (e) => {
    e.preventDefault();
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dragCounter = 0;
    overlay?.classList.remove('show');
    if (e.dataTransfer?.files?.length) {
      handleFiles(e.dataTransfer.files);
    }
  });

  // Keep preview sized properly on resize / orientation change
  const ro = new ResizeObserver(() => renderPreview());
  const stageScroll = document.getElementById('stage-scroll');
  if (stageScroll) ro.observe(stageScroll);
}

function bindPhotosTabEvents(container) {
  container.querySelector('#add-more-photos-btn')?.addEventListener('click', openFilePicker);

  container.querySelector('#clear-all-btn')?.addEventListener('click', async () => {
    if (!window.confirm('Remove all uploaded photos from this layout?')) return;
    state.items = [];
    state.selectedId = null;
    state.currentPage = 0;
    imageMap.clear();
    await clearItemsSession();
    refreshLayoutAndUI();
    showToast('Cleared all photos.');
  });

  // Action buttons
  container.querySelectorAll('[data-action]').forEach((el) => {
    el.addEventListener('click', (e) => {
      const action = el.dataset.action;
      const id = el.dataset.id;
      const item = state.items.find((x) => x.id === id);

      if (action === 'select-card') {
        state.selectedId = state.selectedId === id ? null : id;
        renderSidebarBody();
        renderPreview();
        return;
      }

      if (action === 'toggle-orient') {
        state.paper.orientation = state.paper.orientation === 'portrait' ? 'landscape' : 'portrait';
        persistPrefs();
        refreshLayoutAndUI();
        showToast(`Switched paper to ${state.paper.orientation}.`);
        return;
      }

      if (!item) return;

      switch (action) {
        case 'copy-inc':
          updateItem(id, { copies: Math.min(500, (Number(item.copies) || 1) + 1) }, true);
          break;
        case 'copy-dec':
          updateItem(id, { copies: Math.max(1, (Number(item.copies) || 1) - 1) }, true);
          break;
        case 'fill-page':
          autoFillPageCopies(id);
          break;
        case 'fit-page':
          fitItemInsidePage(id);
          break;
        case 'toggle-lock':
          updateItem(id, { lockAspect: !item.lockAspect }, true);
          break;
        case 'fit-mode':
          updateItem(id, { fitMode: el.dataset.mode }, true);
          break;
        case 'crop-anchor':
          updateItem(
            id,
            { cropX: Number(el.dataset.x), cropY: Number(el.dataset.y) },
            true
          );
          break;
        case 'rotate':
          updateItem(id, { rotation: ((item.rotation || 0) + 90) % 360 }, true);
          break;
        case 'duplicate': {
          const cloneId = uid();
          const img = imageMap.get(id);
          if (img) imageMap.set(cloneId, img);
          const idx = state.items.findIndex((x) => x.id === id);
          state.items.splice(idx + 1, 0, {
            ...item,
            id: cloneId,
            name: `${item.name} (Copy)`,
          });
          state.selectedId = cloneId;
          scheduleSessionSave();
          refreshLayoutAndUI();
          showToast('Duplicated photo settings.');
          break;
        }
        case 'move-up': {
          const idx = state.items.findIndex((x) => x.id === id);
          if (idx > 0) {
            const [m] = state.items.splice(idx, 1);
            state.items.splice(idx - 1, 0, m);
            scheduleSessionSave();
            refreshLayoutAndUI();
          }
          break;
        }
        case 'move-down': {
          const idx = state.items.findIndex((x) => x.id === id);
          if (idx < state.items.length - 1) {
            const [m] = state.items.splice(idx, 1);
            state.items.splice(idx + 1, 0, m);
            scheduleSessionSave();
            refreshLayoutAndUI();
          }
          break;
        }
        case 'remove': {
          e.stopPropagation();
          state.items = state.items.filter((x) => x.id !== id);
          imageMap.delete(id);
          if (state.selectedId === id) {
            state.selectedId = state.items[0]?.id || null;
          }
          scheduleSessionSave();
          refreshLayoutAndUI();
          showToast('Photo removed.');
          break;
        }
      }
    });
  });

  // Type-mode numeric inputs & selects
  container.querySelectorAll('[data-field]').forEach((input) => {
    const field = input.dataset.field;
    const id = input.dataset.id;

    if (field === 'unit' || field === 'presetId') {
      input.addEventListener('change', () => {
        const item = state.items.find((x) => x.id === id);
        if (!item) return;

        if (field === 'unit') {
          updateItem(id, { unit: input.value }, true);
        } else if (field === 'presetId') {
          const preset = PHOTO_PRESETS.find((p) => p.id === input.value);
          if (preset && preset.widthMm) {
            // Respect current orientation ratio if helpful, exact preset sizes
            updateItem(
              id,
              {
                presetId: preset.id,
                widthMm: preset.widthMm,
                heightMm: preset.heightMm,
              },
              true
            );
            showToast(`Set size to ${preset.name}`);
          } else {
            updateItem(id, { presetId: 'custom' }, true);
          }
        }
      });
      return;
    }

    const handleTyped = () => {
      const item = state.items.find((x) => x.id === id);
      if (!item) return;

      if (field === 'copies') {
        const val = parseInt(input.value, 10);
        if (Number.isFinite(val) && val >= 1) {
          updateItem(id, { copies: normalizeCopies(val) }, false);
        }
        return;
      }

      if (field === 'cropX' || field === 'cropY') {
        const val = parseFloat(input.value);
        if (Number.isFinite(val)) {
          updateItem(id, { [field]: clamp(val, 0, 100) }, false);
        }
        return;
      }

      if (field === 'width' || field === 'height') {
        const parsed = parseFloat(String(input.value).replace(',', '.'));
        if (!Number.isFinite(parsed) || parsed <= 0) return;
        const mm = safePositiveNumber(toMm(parsed, item.unit, state.dpi), item.widthMm, 2, 2000);
        const ratio = item.naturalWidth / Math.max(1, item.naturalHeight);

        if (field === 'width') {
          const patch = { widthMm: mm, presetId: 'custom' };
          if (item.lockAspect) {
            patch.heightMm = Math.max(2, Number((mm / ratio).toFixed(2)));
            const hInput = container.querySelector(`[data-field="height"][data-id="${id}"]`);
            if (hInput) hInput.value = formatUnitValue(patch.heightMm, item.unit, state.dpi);
          }
          updateItem(id, patch, false);
        } else {
          const patch = { heightMm: mm, presetId: 'custom' };
          if (item.lockAspect) {
            patch.widthMm = Math.max(2, Number((mm * ratio).toFixed(2)));
            const wInput = container.querySelector(`[data-field="width"][data-id="${id}"]`);
            if (wInput) wInput.value = formatUnitValue(patch.widthMm, item.unit, state.dpi);
          }
          updateItem(id, patch, false);
        }
      }
    };

    input.addEventListener('input', handleTyped);
    input.addEventListener('change', () => {
      // Normalize blank/invalid numeric fields safely on blur/change
      const item = state.items.find((x) => x.id === id);
      if (!item) return;
      if (field === 'copies') {
        input.value = String(item.copies);
      } else if (field === 'width') {
        input.value = formatUnitValue(item.widthMm, item.unit, state.dpi);
      } else if (field === 'height') {
        input.value = formatUnitValue(item.heightMm, item.unit, state.dpi);
      }
    });
  });
}

function bindPaperTabEvents(container) {
  const p = state.paper;
  const u = getPaperDisplayUnit();

  container.querySelector('#paper-preset-select')?.addEventListener('change', (e) => {
    const preset = PAPER_PRESETS.find((x) => x.id === e.target.value);
    if (!preset) return;
    p.presetId = preset.id;
    if (preset.id !== 'custom') {
      p.widthMm = preset.widthMm;
      p.heightMm = preset.heightMm;
    }
    persistPrefs();
    refreshLayoutAndUI();
  });

  container.querySelectorAll('[data-paper-orient]').forEach((btn) => {
    btn.addEventListener('click', () => {
      p.orientation = btn.dataset.paperOrient;
      persistPrefs();
      refreshLayoutAndUI();
    });
  });

  container.querySelector('#paper-unit-select')?.addEventListener('change', (e) => {
    p.unit = e.target.value;
    persistPrefs();
    refreshLayoutAndUI();
  });

  container.querySelectorAll('[data-default-unit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.defaultUnit = btn.dataset.defaultUnit;
      persistPrefs();
      renderSidebarBody();
      showToast(`Default unit for new photos: ${state.defaultUnit}`);
    });
  });

  const bindPaperDim = (selector, isWidth) => {
    const el = container.querySelector(selector);
    el?.addEventListener('input', () => {
      const val = parseFloat(String(el.value).replace(',', '.'));
      if (!Number.isFinite(val) || val <= 0) return;
      const mm = clamp(toMm(val, u, state.dpi), 20, 2000);
      const isLandscape = p.orientation === 'landscape';
      if ((isWidth && !isLandscape) || (!isWidth && isLandscape)) {
        p.widthMm = mm;
      } else {
        p.heightMm = mm;
      }
      // Keep orientation consistent with typed numbers
      if (p.widthMm > p.heightMm) {
        const tmp = p.widthMm;
        p.widthMm = p.heightMm;
        p.heightMm = tmp;
        p.orientation = 'landscape';
      } else {
        p.orientation = 'portrait';
      }
      p.presetId = 'custom';
      persistPrefs();
      recompute();
      renderPreview();
      updateHeaderBadges();
    });
  };
  bindPaperDim('#paper-w-input', true);
  bindPaperDim('#paper-h-input', false);

  container.querySelectorAll('[data-align-h]').forEach((btn) => {
    btn.addEventListener('click', () => {
      p.alignH = btn.dataset.alignH;
      persistPrefs();
      refreshLayoutAndUI();
    });
  });

  container.querySelectorAll('[data-align-v]').forEach((btn) => {
    btn.addEventListener('click', () => {
      p.alignV = btn.dataset.alignV;
      persistPrefs();
      refreshLayoutAndUI();
    });
  });

  container.querySelector('#margin-link-btn')?.addEventListener('click', () => {
    p.marginLinked = !p.marginLinked;
    persistPrefs();
    renderSidebarBody();
  });

  const bindMmInput = (selector, cb) => {
    const el = container.querySelector(selector);
    el?.addEventListener('input', () => {
      const val = parseFloat(String(el.value).replace(',', '.'));
      if (!Number.isFinite(val) || val < 0) return;
      const mm = clamp(toMm(val, u, state.dpi), 0, 120);
      cb(mm);
      persistPrefs();
      recompute();
      renderPreview();
      updateHeaderBadges();
    });
  };

  bindMmInput('#margin-all-input', (mm) => {
    p.marginTopMm = mm;
    p.marginRightMm = mm;
    p.marginBottomMm = mm;
    p.marginLeftMm = mm;
  });
  bindMmInput('#margin-top-input', (mm) => { p.marginTopMm = mm; });
  bindMmInput('#margin-right-input', (mm) => { p.marginRightMm = mm; });
  bindMmInput('#margin-bottom-input', (mm) => { p.marginBottomMm = mm; });
  bindMmInput('#margin-left-input', (mm) => { p.marginLeftMm = mm; });
  bindMmInput('#gap-x-input', (mm) => { p.gapXMm = mm; });
  bindMmInput('#gap-y-input', (mm) => { p.gapYMm = mm; });

  container.querySelectorAll('[data-toggle-paper]').forEach((row) => {
    row.addEventListener('click', () => {
      const key = row.dataset.togglePaper;
      p[key] = !p[key];
      persistPrefs();
      renderSidebarBody();
      renderPreview();
    });
  });

  container.querySelector('#paper-bg-color')?.addEventListener('input', (e) => {
    p.paperBgColor = e.target.value;
    persistPrefs();
    renderPreview();
  });

  container.querySelector('#paper-bg-reset')?.addEventListener('click', () => {
    p.paperBgColor = '#ffffff';
    persistPrefs();
    renderSidebarBody();
    renderPreview();
  });
}

function bindExportTabEvents(container) {
  if (!container) return;

  container.querySelector('[data-export-name]')?.addEventListener('input', (e) => {
    state.exportName = e.target.value;
    persistPrefs();
  });

  container.querySelectorAll('[data-export-dpi]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.dpi = Number(btn.dataset.exportDpi);
      persistPrefs();
      renderSidebarBody();
      if (state.showExportModal) renderModalLayer();
      renderPreview();
    });
  });

  container.querySelector('[data-toggle-transparent]')?.addEventListener('click', () => {
    state.transparentPng = !state.transparentPng;
    persistPrefs();
    renderSidebarBody();
    if (state.showExportModal) renderModalLayer();
  });

  container.querySelectorAll('[data-export-format]').forEach((btn) => {
    btn.addEventListener('click', () => {
      runExport(btn.dataset.exportFormat);
    });
  });
}

// ---------------------------------------------------------------------------
// PWA Service Worker & Offline Init
// ---------------------------------------------------------------------------

function initPWA() {
  try {
    registerSW({
      immediate: true,
      onOfflineReady() {
        state.swReady = true;
        updateHeaderBadges();
        showToast('Ready for offline use!');
      },
      onNeedRefresh() {
        // Silent auto-update configured via skipWaiting
      },
    });
  } catch {
    // Running in dev or unsupported browser
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    const installBtn = document.getElementById('install-btn');
    if (installBtn) installBtn.classList.add('active');
  });

  window.addEventListener('appinstalled', () => {
    state.deferredInstallPrompt = null;
    const installBtn = document.getElementById('install-btn');
    if (installBtn) installBtn.classList.remove('active');
    showToast('BITZ PRINT RESIZED installed on your device!');
  });

  window.addEventListener('online', () => {
    state.isOnline = true;
    updateHeaderBadges();
  });
  window.addEventListener('offline', () => {
    state.isOnline = false;
    updateHeaderBadges();
  });
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

async function boot() {
  applyThemeAttrs();
  renderShell();
  initPWA();

  // Restore saved offline photo session from IndexedDB
  const savedItems = await loadItemsSession();
  if (savedItems.length > 0) {
    const valid = [];
    for (const item of savedItems) {
      try {
        const img = await loadImageElement(item.dataUrl);
        imageMap.set(item.id, img);
        valid.push({ ...item, copies: normalizeCopies(item.copies) });
      } catch {
        // Skip corrupted image entry safely
      }
    }
    if (valid.length > 0) {
      state.items = valid;
      state.selectedId = valid[0].id;
      refreshLayoutAndUI();
    }
  }
}

boot();

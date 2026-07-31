/* ======================================================
   Cardo — app.js  v1.3
   • Pointer-event drag (replaces broken HTML5 drag API)
   • Sticky note custom colour picker
   • Settings modal with tabs
   ====================================================== */
'use strict';

// ── Storage ──────────────────────────────────────────────────────────────────
const Store = {
  async get(key) {
    if (typeof chrome !== 'undefined' && chrome.storage)
      return new Promise(r => chrome.storage.local.get([key], res => r(res[key])));
    const v = localStorage.getItem(key);
    return v ? JSON.parse(v) : undefined;
  },
  async set(key, value) {
    if (typeof chrome !== 'undefined' && chrome.storage)
      return new Promise(r => chrome.storage.local.set({ [key]: value }, r));
    localStorage.setItem(key, JSON.stringify(value));
  }
};

// ── Helpers ───────────────────────────────────────────────────────────────────
function uid()    { return Math.random().toString(36).slice(2, 9); }
function esc(str) {
  return String(str ?? '')
    .replace(/&/g,'&amp;').replace(/</g,'&lt;')
    .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function faviconUrl(url) {
  try { return `https://www.google.com/s2/favicons?sz=32&domain_url=${encodeURIComponent(new URL(url).origin)}`; }
  catch { return null; }
}

// ── Accent colour extraction ──────────────────────────────────────────────────
const FALLBACK_ACCENT = '#4f8ef7';

function hslToHex(h, s, l) {
  s /= 100; l /= 100;
  const k = n => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const x = v => Math.round(v * 255).toString(16).padStart(2,'0');
  return `#${x(f(0))}${x(f(8))}${x(f(4))}`;
}

function extractAccentFromDataUrl(dataUrl) {
  return new Promise(resolve => {
    if (!dataUrl) { resolve(FALLBACK_ACCENT); return; }
    const img = new Image();
    img.onload = () => {
      try {
        const S = 80, canvas = document.createElement('canvas');
        canvas.width = canvas.height = S;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, S, S);
        const data = ctx.getImageData(0, 0, S, S).data;
        const buckets = new Float32Array(36);
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i]/255, g = data[i+1]/255, b = data[i+2]/255;
          const max = Math.max(r,g,b), min = Math.min(r,g,b);
          const l = (max+min)/2;
          const s = max===min ? 0 : (max-min)/(l>.5 ? 2-max-min : max+min);
          if (s < .15 || l < .08 || l > .92) continue;
          let h = 0;
          if (max===r)      h = ((g-b)/(max-min)+6)%6;
          else if (max===g) h = (b-r)/(max-min)+2;
          else              h = (r-g)/(max-min)+4;
          buckets[Math.floor((h*60)%360/10)] += s;
        }
        let best=0, bestIdx=0;
        buckets.forEach((v,i)=>{ if(v>best){best=v;bestIdx=i;} });
        resolve(best===0 ? FALLBACK_ACCENT : hslToHex(bestIdx*10+5, 72, 62));
      } catch { resolve(FALLBACK_ACCENT); }
    };
    img.onerror = () => resolve(FALLBACK_ACCENT);
    img.src = dataUrl;
  });
}

// ── State ─────────────────────────────────────────────────────────────────────
const NOTE_PRESET_COLOURS = [
  { bg: 'rgba(251,211,88,0.10)',  border: 'rgba(251,211,88,0.28)',  text: 'rgba(255,243,180,0.88)', accent: '#fbd358', label: 'Yellow'  },
  { bg: 'rgba(88,211,170,0.10)',  border: 'rgba(88,211,170,0.28)',  text: 'rgba(180,255,236,0.88)', accent: '#58d3aa', label: 'Mint'    },
  { bg: 'rgba(120,150,255,0.10)', border: 'rgba(120,150,255,0.28)', text: 'rgba(200,210,255,0.88)', accent: '#7896ff', label: 'Indigo'  },
  { bg: 'rgba(255,120,160,0.10)', border: 'rgba(255,120,160,0.28)', text: 'rgba(255,200,215,0.88)', accent: '#ff78a0', label: 'Rose'    },
  { bg: 'rgba(255,160,80,0.10)',  border: 'rgba(255,160,80,0.28)',  text: 'rgba(255,225,190,0.88)', accent: '#ffa050', label: 'Peach'   },
  { bg: 'rgba(180,180,180,0.08)', border: 'rgba(180,180,180,0.22)', text: 'rgba(220,220,220,0.80)', accent: '#aaaaaa', label: 'Slate'   },
];
const DEFAULT_NOTE_COLOUR_IDX = 0;

const DEFAULT_BLOCKS = [];

let state = { blocks:[], bgDataUrl:null, gridCols:3, accentColour:FALLBACK_ACCENT };

// ── Persist ───────────────────────────────────────────────────────────────────
async function save() {
  await Store.set('cardo_blocks',   state.blocks);
  await Store.set('cardo_bg',       state.bgDataUrl);
  await Store.set('cardo_gridcols', state.gridCols);
  await Store.set('cardo_accent',   state.accentColour);
}
async function load() {
  state.blocks       = await Store.get('cardo_blocks')   ?? DEFAULT_BLOCKS;
  state.bgDataUrl    = await Store.get('cardo_bg')        ?? null;
  state.gridCols     = await Store.get('cardo_gridcols')  ?? 3;
  state.accentColour = await Store.get('cardo_accent')    ?? FALLBACK_ACCENT;
  // migrate old notes without colourIdx
  state.blocks.forEach(b => { if (b.type==='note' && b.colourIdx==null) b.colourIdx=0; });
}

// ── Accent / BG ───────────────────────────────────────────────────────────────
function applyAccent(colour) {
  state.accentColour = colour || FALLBACK_ACCENT;
  document.documentElement.style.setProperty('--card-accent', state.accentColour);
  document.querySelectorAll('.block-accent:not(.note-accent-bar)')
    .forEach(el => el.style.background = state.accentColour);
}
async function applyBg(dataUrl) {
  const bg = document.getElementById('bg-layer');
  const ov = document.getElementById('bg-overlay');
  if (dataUrl) {
    bg.style.backgroundImage = `url(${dataUrl})`;
    ov.style.display = 'block';
    applyAccent(await extractAccentFromDataUrl(dataUrl));
  } else {
    bg.style.backgroundImage = '';
    ov.style.display = 'none';
    applyAccent(FALLBACK_ACCENT);
  }
}
function updateBgPreview(dataUrl) {
  const img  = document.getElementById('bg-preview-img');
  const hint = document.getElementById('bg-preview-hint');
  img.style.backgroundImage = dataUrl ? `url(${dataUrl})` : '';
  hint.style.display = dataUrl ? 'none' : '';
}
function applyGridCols(n) {
  document.documentElement.style.setProperty('--grid-cols', n);
  document.querySelectorAll('.col-btn')
    .forEach(b => b.classList.toggle('active', Number(b.dataset.cols)===n));
}

// ── Render all ────────────────────────────────────────────────────────────────
async function renderAll() {
  applyGridCols(state.gridCols);
  applyAccent(state.accentColour);
  await applyBg(state.bgDataUrl);
  renderBlocks();
}

// ── SVG icons (inline helpers) ────────────────────────────────────────────────
const ICON = {
  edit:   `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`,
  trash:  `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/></svg>`,
  grip:   `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="9" cy="5" r="1" fill="currentColor"/><circle cx="15" cy="5" r="1" fill="currentColor"/><circle cx="9" cy="12" r="1" fill="currentColor"/><circle cx="15" cy="12" r="1" fill="currentColor"/><circle cx="9" cy="19" r="1" fill="currentColor"/><circle cx="15" cy="19" r="1" fill="currentColor"/></svg>`,
  plus:   `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  bmgrip: `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="8" y1="6" x2="16" y2="6"/><line x1="8" y1="12" x2="16" y2="12"/><line x1="8" y1="18" x2="16" y2="18"/></svg>`,
  palette:`<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/></svg>`
};

// ── Apply note colour ─────────────────────────────────────────────────────────
function applyNoteColour(card, colourIdx) {
  const c = NOTE_PRESET_COLOURS[colourIdx] ?? NOTE_PRESET_COLOURS[0];
  card.style.setProperty('--note-bg-local',     c.bg);
  card.style.setProperty('--note-border-local', c.border);
  card.style.setProperty('--note-text-local',   c.text);
  card.style.setProperty('--note-accent-local', c.accent);
}

// ── Render blocks ─────────────────────────────────────────────────────────────
function renderBlocks() {
  const grid = document.getElementById('blocks-grid');
  grid.innerHTML = '';

  if (state.blocks.length === 0) {
    grid.innerHTML = `<div class="empty-state"><h3>No blocks yet</h3><p>Open Settings to add a Collection or Sticky Note.</p></div>`;
    return;
  }

  state.blocks.forEach(block => {
    const card = block.type === 'note'
      ? makeNoteCard(block)
      : makeCollectionCard(block);
    grid.appendChild(card);
  });

  initPointerDrag();
}

// ── Collection card ───────────────────────────────────────────────────────────
function makeCollectionCard(block) {
  const card = document.createElement('div');
  card.className = 'block-card';
  card.dataset.blockId = block.id;
  card.dataset.blockType = 'collection';

  card.innerHTML = `
    <div class="drag-handle" title="Drag to reorder">${ICON.grip}</div>
    <div class="block-accent" style="background:${state.accentColour}"></div>
    <div class="block-header">
      <span class="block-title" title="${esc(block.title)}">${esc(block.title)}</span>
      <div class="block-actions">
        <button class="icon-btn edit-block-btn" title="Rename">${ICON.edit}</button>
        <button class="icon-btn danger delete-block-btn" title="Delete">${ICON.trash}</button>
      </div>
    </div>
    <ul class="bookmark-list" id="bm-list-${block.id}"></ul>
    <button class="add-bm-btn" data-block-id="${block.id}">${ICON.plus} Add bookmark</button>`;

  card.querySelector('.edit-block-btn').addEventListener('click', () => openEditBlock(block.id));
  card.querySelector('.delete-block-btn').addEventListener('click', () => confirmDeleteBlock(block.id));
  card.querySelector('.add-bm-btn').addEventListener('click', () => openAddBookmark(block.id));
  card.querySelector('.block-title').addEventListener('dblclick', () => openEditBlock(block.id));

  renderBookmarks(block, card);
  return card;
}

// ── Sticky note card ──────────────────────────────────────────────────────────
function makeNoteCard(block) {
  const card = document.createElement('div');
  card.className = 'block-card note-card';
  card.dataset.blockId = block.id;
  card.dataset.blockType = 'note';

  card.innerHTML = `
    <div class="drag-handle" title="Drag to reorder">${ICON.grip}</div>
    <div class="block-accent note-accent-bar"></div>
    <div class="block-header">
      <span class="block-title" title="${esc(block.title)}">${esc(block.title)}</span>
      <div class="block-actions">
        <button class="icon-btn palette-btn" title="Note colour">${ICON.palette}</button>
        <button class="icon-btn edit-block-btn" title="Rename">${ICON.edit}</button>
        <button class="icon-btn danger delete-block-btn" title="Delete">${ICON.trash}</button>
      </div>
    </div>
    <div class="colour-picker hidden">
      ${NOTE_PRESET_COLOURS.map((c,i)=>`
        <button class="colour-swatch${i===(block.colourIdx??0)?' active':''}"
          data-idx="${i}" title="${c.label}"
          style="background:${c.accent}"></button>`).join('')}
    </div>
    <textarea class="note-textarea" placeholder="Start typing…" spellcheck="false">${esc(block.content ?? '')}</textarea>`;

  applyNoteColour(card, block.colourIdx ?? 0);

  // colour picker toggle
  const picker = card.querySelector('.colour-picker');
  card.querySelector('.palette-btn').addEventListener('click', e => {
    e.stopPropagation();
    picker.classList.toggle('hidden');
  });
  picker.querySelectorAll('.colour-swatch').forEach(sw => {
    sw.addEventListener('click', async () => {
      const idx = parseInt(sw.dataset.idx, 10);
      block.colourIdx = idx;
      applyNoteColour(card, idx);
      picker.querySelectorAll('.colour-swatch').forEach(s => s.classList.remove('active'));
      sw.classList.add('active');
      picker.classList.add('hidden');
      await save();
    });
  });

  // close picker when clicking outside
  document.addEventListener('click', function closePicker(e) {
    if (!card.contains(e.target)) {
      picker.classList.add('hidden');
    }
  });

  const ta = card.querySelector('.note-textarea');
  let saveTimer;
  ta.addEventListener('input', () => {
    block.content = ta.value;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 600);
  });
  // prevent drag from starting inside textarea
  ta.addEventListener('pointerdown', e => e.stopPropagation());

  card.querySelector('.edit-block-btn').addEventListener('click',   () => openEditBlock(block.id));
  card.querySelector('.delete-block-btn').addEventListener('click', () => confirmDeleteBlock(block.id));
  card.querySelector('.block-title').addEventListener('dblclick',   () => openEditBlock(block.id));

  return card;
}

// ── Render bookmarks ──────────────────────────────────────────────────────────
function renderBookmarks(block, card) {
  card = card ?? document.querySelector(`[data-block-id="${block.id}"]`);
  const ul = card?.querySelector(`#bm-list-${block.id}`);
  if (!ul) return;
  ul.innerHTML = '';

  if (block.bookmarks.length === 0) {
    ul.innerHTML = `<li class="bm-empty-drop" data-block-id="${block.id}"><span style="padding:8px 10px;font-size:12px;color:var(--text-muted);display:block">No bookmarks yet</span></li>`;
    return;
  }

  block.bookmarks.forEach(bm => {
    const li = document.createElement('li');
    li.className = 'bookmark-item';
    li.dataset.bmId  = bm.id;
    li.dataset.blockId = block.id;

    const favSrc = faviconUrl(bm.url);
    const fc     = (bm.name||'?')[0].toUpperCase();
    const favHtml = favSrc
      ? `<img class="bm-favicon" src="${esc(favSrc)}" alt="" loading="lazy"
             onerror="this.style.display='none';this.nextElementSibling.style.display='flex'">
         <span class="bm-favicon-fallback" style="display:none">${fc}</span>`
      : `<span class="bm-favicon-fallback">${fc}</span>`;

    li.innerHTML = `
      <span class="bm-drag-handle" title="Drag to move">${ICON.bmgrip}</span>
      <a class="bm-link" href="${esc(bm.url)}" target="_blank" rel="noopener">
        ${favHtml}
        <span class="bm-name" title="${esc(bm.name)}">${esc(bm.name)}</span>
      </a>
      <div class="bm-actions">
        <button class="icon-btn edit-bm-btn" title="Edit">${ICON.edit.replace('13','12')}</button>
        <button class="icon-btn danger delete-bm-btn" title="Delete">${ICON.trash.replace('13','12')}</button>
      </div>`;

    li.querySelector('.edit-bm-btn').addEventListener('click', e => { e.preventDefault(); openEditBookmark(block.id, bm.id); });
    li.querySelector('.delete-bm-btn').addEventListener('click', e => { e.preventDefault(); confirmDeleteBookmark(block.id, bm.id); });
    ul.appendChild(li);
  });

  // init bookmark pointer-drag after rendering
  initBookmarkPointerDrag(ul, block);
}

// ══════════════════════════════════════════════════════════════════════════════
// POINTER DRAG — blocks
// Uses cursor-position insertion-line logic. No drop-zone divs in the grid.
// ══════════════════════════════════════════════════════════════════════════════
function initPointerDrag() {
  const ghost = document.getElementById('drag-ghost');
  let dragging = null;   // { blockId, origEl, clone, offsetX, offsetY }
  let indicator = null;  // { card, pos: 'before'|'after' }

  // Draw a 2px line above or below a card
  function setIndicator(targetCard, pos) {
    if (indicator && indicator.card === targetCard && indicator.pos === pos) return;
    clearIndicator();
    targetCard.classList.add(pos === 'before' ? 'block-insert-before' : 'block-insert-after');
    indicator = { card: targetCard, pos };
  }

  function clearIndicator() {
    if (!indicator) return;
    indicator.card.classList.remove('block-insert-before', 'block-insert-after');
    indicator = null;
  }

  // Find which card the cursor is closest to, and whether to insert before/after
  function getInsertTarget(cx, cy) {
    const cards = [...document.querySelectorAll('.block-card:not(.dragging-source)')];
    if (!cards.length) return null;

    let best = null, bestDist = Infinity;

    cards.forEach(card => {
      const r = card.getBoundingClientRect();
      // closest point on the card rect to cursor
      const nearX = Math.max(r.left, Math.min(cx, r.right));
      const nearY = Math.max(r.top,  Math.min(cy, r.bottom));
      const dist  = Math.hypot(cx - nearX, cy - nearY);
      if (dist < bestDist) { bestDist = dist; best = card; }
    });

    if (!best) return null;
    const r = best.getBoundingClientRect();
    const midY = r.top + r.height / 2;
    return { card: best, pos: cy < midY ? 'before' : 'after' };
  }

  document.querySelectorAll('.block-card').forEach(card => {
    const handle = card.querySelector('.drag-handle');

    handle.addEventListener('pointerdown', e => {
      e.preventDefault();
      e.stopPropagation();
      handle.setPointerCapture(e.pointerId);

      const rect = card.getBoundingClientRect();
      const clone = card.cloneNode(true);
      clone.style.cssText = `
        position:fixed; z-index:9998; pointer-events:none;
        width:${rect.width}px; opacity:0.72;
        left:${rect.left}px; top:${rect.top}px;
        border-radius:var(--radius-card);
        box-shadow:0 16px 48px rgba(0,0,0,.55);
        transform:rotate(-1.5deg) scale(1.03);
        transition:none;
      `;
      document.body.appendChild(clone);
      card.classList.add('dragging-source');
      document.body.classList.add('block-dragging');

      ghost.textContent = card.querySelector('.block-title')?.textContent ?? '';

      dragging = {
        blockId: card.dataset.blockId,
        origEl:  card,
        clone,
        offsetX: e.clientX - rect.left,
        offsetY: e.clientY - rect.top,
      };
    });

    handle.addEventListener('pointermove', e => {
      if (!dragging || dragging.blockId !== card.dataset.blockId) return;
      e.preventDefault();

      dragging.clone.style.left = (e.clientX - dragging.offsetX) + 'px';
      dragging.clone.style.top  = (e.clientY - dragging.offsetY) + 'px';
      ghost.style.left = (e.clientX + 14) + 'px';
      ghost.style.top  = (e.clientY - 16) + 'px';
      ghost.classList.add('visible');

      const target = getInsertTarget(e.clientX, e.clientY);
      if (target) setIndicator(target.card, target.pos);
      else clearIndicator();
    });

    handle.addEventListener('pointerup', async e => {
      if (!dragging || dragging.blockId !== card.dataset.blockId) return;

      dragging.clone.remove();
      card.classList.remove('dragging-source');
      document.body.classList.remove('block-dragging');
      ghost.classList.remove('visible');

      const target = indicator
        ? { ...indicator }   // capture before clearIndicator wipes it
        : getInsertTarget(e.clientX, e.clientY);
      clearIndicator();

      if (target) {
        const fromIdx   = state.blocks.findIndex(b => b.id === dragging.blockId);
        const targetIdx = state.blocks.findIndex(b => b.id === target.card.dataset.blockId);

        if (fromIdx !== -1 && targetIdx !== -1 && fromIdx !== targetIdx) {
          // Calculate destination index in the array *after* removal
          const [block] = state.blocks.splice(fromIdx, 1);
          // After splice, targetIdx may have shifted by -1 if fromIdx < targetIdx
          let insertAt = state.blocks.findIndex(b => b.id === target.card.dataset.blockId);
          if (target.pos === 'after') insertAt++;
          state.blocks.splice(insertAt, 0, block);
          await save();
          renderBlocks();
        }
      }

      dragging = null;
    });

    handle.addEventListener('pointercancel', () => {
      if (!dragging || dragging.blockId !== card.dataset.blockId) return;
      dragging.clone.remove();
      card.classList.remove('dragging-source');
      document.body.classList.remove('block-dragging');
      ghost.classList.remove('visible');
      clearIndicator();
      dragging = null;
    });
  });
}

// ══════════════════════════════════════════════════════════════════════════════
// POINTER DRAG — bookmarks
// ══════════════════════════════════════════════════════════════════════════════
function initBookmarkPointerDrag(ul, block) {
  const ghost = document.getElementById('drag-ghost');
  let dragging = null; // { bmId, blockId, li, clone }
  let indicator = null; // { li, pos:'above'|'below' }

  function clearIndicator() {
    if (indicator) {
      indicator.li.classList.remove('bm-drop-above','bm-drop-below');
      indicator = null;
    }
  }

  ul.querySelectorAll('.bookmark-item').forEach(li => {
    const bmHandle = li.querySelector('.bm-drag-handle');

    bmHandle.addEventListener('pointerdown', e => {
      e.preventDefault();
      e.stopPropagation();
      bmHandle.setPointerCapture(e.pointerId);

      const rect = li.getBoundingClientRect();
      const clone = li.cloneNode(true);
      clone.style.cssText = `
        position:fixed; z-index:9998; pointer-events:none;
        width:${rect.width}px; opacity:0.7;
        left:${rect.left}px; top:${rect.top}px;
        border-radius:var(--radius-sm);
        background:var(--surface-hover);
        box-shadow:0 8px 24px rgba(0,0,0,.4);
        transform:rotate(-1deg);
        transition:none; list-style:none;
      `;
      document.body.appendChild(clone);
      li.classList.add('bm-dragging');

      const name = li.querySelector('.bm-name')?.textContent ?? '';
      ghost.textContent = name;

      dragging = {
        bmId:    li.dataset.bmId,
        blockId: li.dataset.blockId,
        li, clone,
        offsetX: e.clientX - rect.left,
        offsetY: e.clientY - rect.top,
      };
    });

    bmHandle.addEventListener('pointermove', e => {
      if (!dragging || dragging.bmId !== li.dataset.bmId) return;
      e.preventDefault();

      dragging.clone.style.left = (e.clientX - dragging.offsetX) + 'px';
      dragging.clone.style.top  = (e.clientY - dragging.offsetY) + 'px';
      ghost.style.left = (e.clientX + 14) + 'px';
      ghost.style.top  = (e.clientY - 16) + 'px';
      ghost.classList.add('visible');

      // find target li under cursor
      dragging.clone.style.pointerEvents = 'none';
      const el = document.elementFromPoint(e.clientX, e.clientY);
      dragging.clone.style.pointerEvents = '';

      const targetLi = el?.closest('.bookmark-item');
      clearIndicator();

      if (targetLi && targetLi !== dragging.li) {
        const rect = targetLi.getBoundingClientRect();
        const pos  = e.clientY < rect.top + rect.height / 2 ? 'above' : 'below';
        targetLi.classList.add(pos === 'above' ? 'bm-drop-above' : 'bm-drop-below');
        indicator = { li: targetLi, pos };
      }
    });

    bmHandle.addEventListener('pointerup', async e => {
      if (!dragging || dragging.bmId !== li.dataset.bmId) return;

      dragging.clone.remove();
      dragging.li.classList.remove('bm-dragging');
      ghost.classList.remove('visible');

      // find drop target
      dragging.clone.style.pointerEvents = 'none';
      const el = document.elementFromPoint(e.clientX, e.clientY);

      const targetLi    = el?.closest('.bookmark-item');
      const targetCard  = el?.closest('.block-card[data-block-type="collection"]');
      const targetBlockId = targetLi?.dataset.blockId ?? targetCard?.dataset.blockId;

      if (targetBlockId) {
        await moveBm(
          dragging.bmId,
          dragging.blockId,
          targetBlockId,
          targetLi && targetLi !== dragging.li ? targetLi.dataset.bmId : null,
          indicator?.pos === 'above'
        );
      }

      clearIndicator();
      dragging = null;
    });

    bmHandle.addEventListener('pointercancel', () => {
      if (!dragging || dragging.bmId !== li.dataset.bmId) return;
      dragging.clone.remove();
      dragging.li.classList.remove('bm-dragging');
      ghost.classList.remove('visible');
      clearIndicator();
      dragging = null;
    });
  });
}

async function moveBm(bmId, fromBlockId, toBlockId, targetBmId, insertAbove) {
  const fromBlock = state.blocks.find(b => b.id === fromBlockId);
  const toBlock   = state.blocks.find(b => b.id === toBlockId);
  if (!fromBlock || !toBlock) return;

  const bmIdx = fromBlock.bookmarks.findIndex(b => b.id === bmId);
  if (bmIdx === -1) return;
  const [bm] = fromBlock.bookmarks.splice(bmIdx, 1);

  if (!targetBmId) {
    toBlock.bookmarks.push(bm);
  } else {
    let targetIdx = toBlock.bookmarks.findIndex(b => b.id === targetBmId);
    if (targetIdx === -1) targetIdx = toBlock.bookmarks.length;
    else if (!insertAbove) targetIdx++;
    toBlock.bookmarks.splice(targetIdx, 0, bm);
  }

  await save();
  const ids = fromBlockId === toBlockId ? [fromBlockId] : [fromBlockId, toBlockId];
  ids.forEach(id => {
    const block = state.blocks.find(b => b.id === id);
    if (block) renderBookmarks(block);
  });
}

// ── Modal helpers ─────────────────────────────────────────────────────────────
function openModal(id)  { document.getElementById(id).classList.remove('hidden'); }
function closeModal(id) { document.getElementById(id).classList.add('hidden'); }

document.querySelectorAll('.modal-close').forEach(btn =>
  btn.addEventListener('click', () => closeModal(btn.dataset.close)));
document.querySelectorAll('.modal-overlay').forEach(ov =>
  ov.addEventListener('click', e => { if (e.target===ov) closeModal(ov.id); }));

// ── Settings tabs ─────────────────────────────────────────────────────────────
document.querySelectorAll('.settings-tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.tab;
    document.querySelectorAll('.settings-tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.settings-tab-panel').forEach(p => p.classList.add('hidden'));
    btn.classList.add('active');
    document.getElementById(target).classList.remove('hidden');
  });
});

// ── Settings ──────────────────────────────────────────────────────────────────
document.getElementById('settings-btn').addEventListener('click', () => {
  updateBgPreview(state.bgDataUrl);
  applyGridCols(state.gridCols);
  // always open to first tab
  document.querySelectorAll('.settings-tab-btn')[0]?.click();
  openModal('settings-modal');
});
document.getElementById('bg-file-input').addEventListener('change', async e => {
  const file = e.target.files[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = async ev => {
    state.bgDataUrl = ev.target.result;
    await applyBg(state.bgDataUrl);
    updateBgPreview(state.bgDataUrl);
    await save();
  };
  reader.readAsDataURL(file);
  e.target.value = '';
});
document.getElementById('bg-clear-btn').addEventListener('click', async () => {
  state.bgDataUrl = null;
  await applyBg(null);
  updateBgPreview(null);
  await save();
});
document.querySelectorAll('.col-btn').forEach(btn =>
  btn.addEventListener('click', async () => {
    state.gridCols = Number(btn.dataset.cols);
    applyGridCols(state.gridCols);
    await save();
  }));
document.getElementById('export-btn').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify({blocks:state.blocks,gridCols:state.gridCols},null,2)],{type:'application/json'});
  Object.assign(document.createElement('a'),{href:URL.createObjectURL(blob),download:`cardo-backup-${Date.now()}.json`}).click();
});
document.getElementById('import-file-input').addEventListener('change', e => {
  const file = e.target.files[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = async ev => {
    try {
      const data = JSON.parse(ev.target.result);
      if (!Array.isArray(data.blocks)) { alert('Invalid backup format.'); return; }
      state.blocks   = data.blocks;
      state.gridCols = data.gridCols ?? 3;
      await save(); renderAll(); closeModal('settings-modal');
    } catch { alert('Failed to read backup file.'); }
  };
  reader.readAsText(file);
  e.target.value = '';
});

// ── Add block / note ──────────────────────────────────────────────────────────
document.getElementById('add-block-btn').addEventListener('click', () => {
  closeModal('settings-modal'); openAddBlock();
});
document.getElementById('add-note-btn').addEventListener('click', async () => {
  closeModal('settings-modal');
  state.blocks.push({ id:uid(), type:'note', title:'Notes', content:'', colourIdx:0 });
  await save(); renderBlocks();
});

// ── Block modal ───────────────────────────────────────────────────────────────
let _blockEditId = null;

function openAddBlock() {
  _blockEditId = null;
  document.getElementById('block-modal-title').textContent = 'New Collection';
  document.getElementById('block-name-input').value = '';
  openModal('block-modal');
  setTimeout(() => document.getElementById('block-name-input').focus(), 50);
}
function openEditBlock(blockId) {
  _blockEditId = blockId;
  const block = state.blocks.find(b => b.id === blockId);
  if (!block) return;
  document.getElementById('block-modal-title').textContent =
    block.type === 'note' ? 'Rename Note' : 'Rename Collection';
  document.getElementById('block-name-input').value = block.title;
  openModal('block-modal');
  setTimeout(() => document.getElementById('block-name-input').focus(), 50);
}
document.getElementById('block-modal-cancel').addEventListener('click',  () => closeModal('block-modal'));
document.getElementById('block-name-input').addEventListener('keydown',  e  => { if(e.key==='Enter') document.getElementById('block-modal-confirm').click(); });
document.getElementById('block-modal-confirm').addEventListener('click', async () => {
  const name = document.getElementById('block-name-input').value.trim();
  if (!name) { document.getElementById('block-name-input').focus(); return; }
  if (_blockEditId) {
    const block = state.blocks.find(b => b.id === _blockEditId);
    if (block) block.title = name;
  } else {
    state.blocks.push({ id:uid(), type:'collection', title:name, bookmarks:[] });
  }
  closeModal('block-modal');
  await save(); renderBlocks();
});

// ── Bookmark modal ────────────────────────────────────────────────────────────
let _bmBlockId = null, _bmEditId = null;

function openAddBookmark(blockId) {
  _bmBlockId = blockId; _bmEditId = null;
  document.getElementById('bookmark-modal-title').textContent = 'New Bookmark';
  document.getElementById('bm-name-input').value = '';
  document.getElementById('bm-url-input').value  = '';
  openModal('bookmark-modal');
  setTimeout(() => document.getElementById('bm-name-input').focus(), 50);
}
function openEditBookmark(blockId, bmId) {
  _bmBlockId = blockId; _bmEditId = bmId;
  const block = state.blocks.find(b => b.id === blockId);
  const bm    = block?.bookmarks.find(b => b.id === bmId);
  if (!bm) return;
  document.getElementById('bookmark-modal-title').textContent = 'Edit Bookmark';
  document.getElementById('bm-name-input').value = bm.name;
  document.getElementById('bm-url-input').value  = bm.url;
  openModal('bookmark-modal');
  setTimeout(() => document.getElementById('bm-name-input').focus(), 50);
}
document.getElementById('bm-modal-cancel').addEventListener('click',  () => closeModal('bookmark-modal'));
document.getElementById('bm-url-input').addEventListener('keydown',   e  => { if(e.key==='Enter') document.getElementById('bm-modal-confirm').click(); });
document.getElementById('bm-modal-confirm').addEventListener('click', async () => {
  const name = document.getElementById('bm-name-input').value.trim();
  let   url  = document.getElementById('bm-url-input').value.trim();
  if (!name) { document.getElementById('bm-name-input').focus(); return; }
  if (!url)  { document.getElementById('bm-url-input').focus();  return; }
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  const block = state.blocks.find(b => b.id === _bmBlockId);
  if (!block) return;
  if (_bmEditId) {
    const bm = block.bookmarks.find(b => b.id === _bmEditId);
    if (bm) { bm.name = name; bm.url = url; }
  } else {
    block.bookmarks.push({ id:uid(), name, url });
  }
  closeModal('bookmark-modal');
  await save(); renderBookmarks(block);
});

// ── Delete confirm ────────────────────────────────────────────────────────────
let _confirmCb = null;
function showConfirm(title, msg, cb) {
  document.getElementById('confirm-title').textContent = title;
  document.getElementById('confirm-msg').textContent   = msg;
  _confirmCb = cb; openModal('confirm-modal');
}
function confirmDeleteBlock(blockId) {
  const block = state.blocks.find(b => b.id === blockId);
  const label = block?.type === 'note' ? 'note' : 'collection';
  showConfirm(`Delete ${label}`,
    `Delete "${block?.title}"${label==='collection' ? ' and all its bookmarks' : ''}? This cannot be undone.`,
    async () => { state.blocks = state.blocks.filter(b => b.id !== blockId); await save(); renderBlocks(); }
  );
}
function confirmDeleteBookmark(blockId, bmId) {
  const block = state.blocks.find(b => b.id === blockId);
  const bm    = block?.bookmarks.find(b => b.id === bmId);
  showConfirm('Delete Bookmark', `Delete "${bm?.name}"?`,
    async () => { block.bookmarks = block.bookmarks.filter(b => b.id !== bmId); await save(); renderBookmarks(block); }
  );
}
document.getElementById('confirm-cancel').addEventListener('click', () => closeModal('confirm-modal'));
document.getElementById('confirm-ok').addEventListener('click',     async () => {
  closeModal('confirm-modal');
  if (_confirmCb) { await _confirmCb(); _confirmCb = null; }
});

// ── Keyboard ──────────────────────────────────────────────────────────────────
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  ['confirm-modal','bookmark-modal','block-modal','settings-modal']
    .forEach(id => { if (!document.getElementById(id).classList.contains('hidden')) closeModal(id); });
});

// ── Boot ──────────────────────────────────────────────────────────────────────
(async () => { await load(); await renderAll(); })();

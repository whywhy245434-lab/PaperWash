(function () {
  'use strict';

  const Processor = window.PaperWashProcessor;
  const Deskew = window.PaperWashDeskew;
  const PDFExporter = window.PaperWashPDF;
  const SampleGen = window.PaperWashSample;

  const PRESETS = {
    all: {
      shadowRemoval: true,
      whitening: 62,
      contrast: 55,
      sharpen: 45,
      removeRed: true,
      redStrength: 68,
      removeBlue: true,
      blueStrength: 68
    },
    redOnly: {
      shadowRemoval: true,
      whitening: 60,
      contrast: 52,
      sharpen: 45,
      removeRed: true,
      redStrength: 72,
      removeBlue: false,
      blueStrength: 68
    },
    shadowOnly: {
      shadowRemoval: true,
      whitening: 65,
      contrast: 58,
      sharpen: 50,
      removeRed: false,
      redStrength: 68,
      removeBlue: false,
      blueStrength: 68
    },
    heavyShadow: {
      shadowRemoval: true,
      whitening: 78,
      contrast: 68,
      sharpen: 55,
      removeRed: true,
      redStrength: 76,
      removeBlue: true,
      blueStrength: 76
    }
  };

  // Application State
  const state = {
    pages: [],          // { id, name, origSourceCanvas, origPreviewCanvas, sourceCanvas, previewCanvas, width, height, restoreStrokes, thumbUrl, deskewPoints8, deskewRot90, deskewFineAngle, isDeskewed }
    activeIndex: 0,
    mode: 'compare',    // 'compare' | 'brush' | 'deskew'
    deskewSubMode: 'coons8', // 'coons8' | 'quad4'
    splitPos: 50,       // 0..100
    brushRadiusPx: 28,  // display px (12..60)
    options: Object.assign({}, PRESETS.all),
    isDraggingSplit: false,
    isPainting: false,
    activeDeskewHandle: -1,
    hoverDeskewHandle: -1,
    currentStroke: null,
    // Offscreen processed preview buffers for active page
    previewWhitenedCanvas: document.createElement('canvas'),
    previewWashedCanvas: document.createElement('canvas'),
    processTimer: null,
    toastTimer: null,
    nextId: 1
  };

  // DOM Elements
  const els = {
    btnUpload: document.getElementById('btnUpload'),
    btnExportPng: document.getElementById('btnExportPng'),
    btnExportPdf: document.getElementById('btnExportPdf'),
    fileInput: document.getElementById('fileInput'),

    tabCompare: document.getElementById('tabCompare'),
    tabBrush: document.getElementById('tabBrush'),
    tabDeskew: document.getElementById('tabDeskew'),
    brushControls: document.getElementById('brushControls'),
    brushRadius: document.getElementById('brushRadius'),
    brushRadiusVal: document.getElementById('brushRadiusVal'),
    btnBrushUndo: document.getElementById('btnBrushUndo'),
    btnBrushClear: document.getElementById('btnBrushClear'),
    brushHint: document.getElementById('brushHint'),

    deskewControls: document.getElementById('deskewControls'),
    btnModeQuad4: document.getElementById('btnModeQuad4'),
    btnModeCoons8: document.getElementById('btnModeCoons8'),
    btnStraightenEdges: document.getElementById('btnStraightenEdges'),
    btnDeskewAuto: document.getElementById('btnDeskewAuto'),
    btnRotateLeft: document.getElementById('btnRotateLeft'),
    btnRotateRight: document.getElementById('btnRotateRight'),
    deskewAngle: document.getElementById('deskewAngle'),
    deskewAngleVal: document.getElementById('deskewAngleVal'),
    btnDeskewReset: document.getElementById('btnDeskewReset'),
    btnDeskewApply: document.getElementById('btnDeskewApply'),
    deskewHint: document.getElementById('deskewHint'),
    canvasDeskew: document.getElementById('canvasDeskew'),
    deskewOverlay: document.getElementById('deskewOverlay'),
    deskewOverlayCanvas: document.getElementById('deskewOverlayCanvas'),

    metaResolution: document.getElementById('metaResolution'),
    metaTiming: document.getElementById('metaTiming'),

    canvasStage: document.getElementById('canvasStage'),
    canvasWrap: document.getElementById('canvasWrap'),
    canvasBefore: document.getElementById('canvasBefore'),
    canvasAfter: document.getElementById('canvasAfter'),
    beforeClip: document.getElementById('beforeClip'),
    labelBefore: document.getElementById('labelBefore'),
    labelAfter: document.getElementById('labelAfter'),
    splitHandle: document.getElementById('splitHandle'),
    brushCursor: document.getElementById('brushCursor'),
    dropOverlay: document.getElementById('dropOverlay'),

    queueCount: document.getElementById('queueCount'),
    queueList: document.getElementById('queueList'),

    btnResetParams: document.getElementById('btnResetParams'),
    presetBtns: Array.from(document.querySelectorAll('.preset-btn')),
    optShadowRemoval: document.getElementById('optShadowRemoval'),
    optWhitening: document.getElementById('optWhitening'),
    valWhitening: document.getElementById('valWhitening'),
    optContrast: document.getElementById('optContrast'),
    valContrast: document.getElementById('valContrast'),
    optSharpen: document.getElementById('optSharpen'),
    valSharpen: document.getElementById('valSharpen'),
    optRemoveRed: document.getElementById('optRemoveRed'),
    optRedStrength: document.getElementById('optRedStrength'),
    valRedStrength: document.getElementById('valRedStrength'),
    optRemoveBlue: document.getElementById('optRemoveBlue'),
    optBlueStrength: document.getElementById('optBlueStrength'),
    valBlueStrength: document.getElementById('valBlueStrength'),

    toast: document.getElementById('toast')
  };

  function showToast(msg, durationMs) {
    els.toast.textContent = msg;
    els.toast.classList.remove('hidden');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () {
      els.toast.classList.add('hidden');
    }, durationMs || 2600);
  }

  function getActivePage() {
    return state.pages[state.activeIndex] || null;
  }

  function createPreviewCanvas(sourceCanvas) {
    const maxEdge = 1280;
    const sw = sourceCanvas.width;
    const sh = sourceCanvas.height;
    const scale = Math.min(1, maxEdge / Math.max(sw, sh));
    const pw = Math.max(1, Math.round(sw * scale));
    const ph = Math.max(1, Math.round(sh * scale));
    const preview = document.createElement('canvas');
    preview.width = pw;
    preview.height = ph;
    const ctx = preview.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(sourceCanvas, 0, 0, pw, ph);
    return preview;
  }

  function createThumbDataUrl(sourceCanvas) {
    const tw = 160;
    const th = Math.max(1, Math.round((sourceCanvas.height / sourceCanvas.width) * tw));
    const c = document.createElement('canvas');
    c.width = tw;
    c.height = th;
    const ctx = c.getContext('2d');
    ctx.drawImage(sourceCanvas, 0, 0, tw, th);
    return c.toDataURL('image/jpeg', 0.78);
  }

  function addPageFromCanvas(sourceCanvas, name) {
    const initialPreview = createPreviewCanvas(sourceCanvas);
    const page = {
      id: state.nextId++,
      name: name || `试卷_${state.nextId}.png`,
      origSourceCanvas: sourceCanvas,
      origPreviewCanvas: initialPreview,
      sourceCanvas: sourceCanvas,
      previewCanvas: initialPreview,
      width: sourceCanvas.width,
      height: sourceCanvas.height,
      restoreStrokes: [],
      thumbUrl: createThumbDataUrl(sourceCanvas),
      deskewPoints8: null,
      deskewRot90: 0,
      deskewFineAngle: 0,
      isDeskewed: false
    };
    state.pages.push(page);
    return page;
  }

  function loadImageFile(file) {
    return new Promise(function (resolve, reject) {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || img.width;
        canvas.height = img.naturalHeight || img.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        resolve({ canvas, name: file.name });
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error(`无法读取图片：${file.name}`));
      };
      img.src = url;
    });
  }

  async function handleFiles(fileList) {
    const files = Array.from(fileList || []).filter(function (f) {
      return f.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp)$/i.test(f.name);
    });
    if (files.length === 0) {
      showToast('请选择 JPG / PNG / WebP 格式的试卷图片');
      return;
    }

    const firstNewIndex = state.pages.length;
    let loaded = 0;
    for (let i = 0; i < files.length; i++) {
      try {
        const res = await loadImageFile(files[i]);
        addPageFromCanvas(res.canvas, res.name);
        loaded++;
      } catch (err) {
        console.error(err);
      }
    }

    if (loaded > 0) {
      state.activeIndex = firstNewIndex;
      renderQueue();
      processActivePage();
      if (state.mode === 'deskew') {
        renderDeskewStage();
      }
      showToast(`已导入 ${loaded} 张试卷，可批量一键排版 A4 PDF`);
    }
  }

  // Render Batch Queue Strip
  function renderQueue() {
    els.queueCount.textContent = `共 ${state.pages.length} 页`;
    els.queueList.innerHTML = '';

    state.pages.forEach(function (page, idx) {
      const item = document.createElement('div');
      item.className = 'queue-item' + (idx === state.activeIndex ? ' active' : '');
      item.title = `${page.name} (${page.width}×${page.height})`;

      const img = document.createElement('img');
      img.className = 'queue-thumb';
      img.src = page.thumbUrl;
      img.alt = page.name;

      const label = document.createElement('div');
      label.className = 'queue-name';
      label.textContent = `${idx + 1}. ${page.name.replace(/\.[^.]+$/, '')}`;

      item.appendChild(img);
      item.appendChild(label);

      if (state.pages.length > 1) {
        const rmBtn = document.createElement('button');
        rmBtn.type = 'button';
        rmBtn.className = 'queue-remove';
        rmBtn.textContent = '×';
        rmBtn.title = '从队列移除';
        rmBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          state.pages.splice(idx, 1);
          if (state.activeIndex >= state.pages.length) {
            state.activeIndex = Math.max(0, state.pages.length - 1);
          }
          renderQueue();
          processActivePage();
          if (state.mode === 'deskew') {
            renderDeskewStage();
          }
        });
        item.appendChild(rmBtn);
      }

      item.addEventListener('click', function () {
        if (state.activeIndex !== idx) {
          state.activeIndex = idx;
          renderQueue();
          processActivePage();
          if (state.mode === 'deskew') {
            renderDeskewStage();
          }
        }
      });

      els.queueList.appendChild(item);
    });

    // Add More Button
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'queue-add-btn';
    addBtn.innerHTML = '<span style="font-size:20px;line-height:1;">+</span><span>添加多张</span>';
    addBtn.addEventListener('click', function () {
      els.fileInput.click();
    });
    els.queueList.appendChild(addBtn);
  }

  // Process Active Page (Preview Resolution for instant feedback)
  function processActivePage() {
    const page = getActivePage();
    if (!page) return;

    const t0 = performance.now();
    const preview = page.previewCanvas;
    const pw = preview.width;
    const ph = preview.height;

    // Draw Before canvas
    if (els.canvasBefore.width !== pw || els.canvasBefore.height !== ph) {
      els.canvasBefore.width = pw;
      els.canvasBefore.height = ph;
    }
    const beforeCtx = els.canvasBefore.getContext('2d');
    beforeCtx.drawImage(preview, 0, 0);

    // Run CV Processor
    const srcImgData = beforeCtx.getImageData(0, 0, pw, ph);
    const result = Processor.processExamBuffer(srcImgData.data, pw, ph, state.options);

    // Store whitened & washed preview canvases
    state.previewWhitenedCanvas.width = pw;
    state.previewWhitenedCanvas.height = ph;
    state.previewWhitenedCanvas.getContext('2d').putImageData(
      new ImageData(result.whitened, pw, ph),
      0,
      0
    );

    state.previewWashedCanvas.width = pw;
    state.previewWashedCanvas.height = ph;
    state.previewWashedCanvas.getContext('2d').putImageData(
      new ImageData(result.washed, pw, ph),
      0,
      0
    );

    // Composite restore strokes onto visible After canvas
    redrawAfterWithRestore();

    const elapsed = Math.round(performance.now() - t0);
    els.metaResolution.textContent = `${page.width} × ${page.height}`;
    els.metaTiming.textContent = `本地处理 ${elapsed}ms`;
    updateBrushButtons();
  }

  function scheduleProcess() {
    clearTimeout(state.processTimer);
    state.processTimer = setTimeout(processActivePage, 24);
  }

  function redrawAfterWithRestore() {
    const page = getActivePage();
    if (!page) return;
    Processor.compositeWithRestoreStrokes(
      els.canvasAfter,
      state.previewWashedCanvas,
      state.previewWhitenedCanvas,
      page.restoreStrokes
    );
  }

  function updateBrushButtons() {
    const page = getActivePage();
    const count = page ? page.restoreStrokes.length : 0;
    els.btnBrushUndo.disabled = count === 0;
    els.btnBrushClear.disabled = count === 0;
  }

  // Split View & Mode Management
  function setSplitPosition(percent) {
    state.splitPos = Math.max(0, Math.min(100, percent));
    const rightInset = 100 - state.splitPos;
    els.beforeClip.style.clipPath = `inset(0 ${rightInset}% 0 0)`;
    els.splitHandle.style.left = `${state.splitPos}%`;
    els.splitHandle.setAttribute('aria-valuenow', String(Math.round(state.splitPos)));

    // Auto-fade edge labels when slider is very close to edges
    els.labelBefore.style.opacity = state.splitPos < 10 ? '0' : '1';
    els.labelAfter.style.opacity = state.splitPos > 90 ? '0' : '1';
  }

  function formatAngleLabel(deg) {
    const v = Number(deg) || 0;
    return `${v > 0 ? '+' : ''}${v.toFixed(1)}°`;
  }

  const DESKEW_HIT_RADIUS_PX = 38;
  const HANDLE_LABELS = ['左上', '右上', '右下', '左下', '上曲率', '右曲率', '下曲率', '左曲率'];

  function syncDeskewSubModeUI() {
    const isCoons = state.deskewSubMode === 'coons8';
    els.btnModeCoons8.classList.toggle('active', isCoons);
    els.btnModeQuad4.classList.toggle('active', !isCoons);
    els.btnStraightenEdges.classList.toggle('hidden', !isCoons);
    els.deskewHint.innerHTML = isCoons
      ? '<strong>透视与曲面展平模式（Coons 曲面）：</strong>拖动<strong>绿色圆点</strong>对齐试卷四角、拖动<strong>琥珀色菱形中点</strong>贴合卷曲/拱起书脊边缘（拖动时自动弹出 <strong>3× 十字放大镜</strong>精准对位），再点击<strong>「✓ 应用展平并洗卷」</strong>即可拉直展平。'
      : '<strong>四点平面回正模式（单应性矫正）：</strong>拖动四个<strong>绿色圆点</strong>对齐平整斜拍试卷四角（拖动时自动弹出 <strong>3× 十字放大镜</strong>精准对位），再点击<strong>「✓ 应用展平并洗卷」</strong>即可矫正为矩形。';
  }

  function drawLoupeOnOverlay(ctx, dispW, dispH, handleIdx, hx, hy) {
    const R = 64; // 128px circular 3x magnifier loupe
    const dia = R * 2;
    const isMid = handleIdx >= 4;
    const accentColor = isMid ? '#D97706' : '#059669';

    // Position cleanly above the dragged handle so finger/cursor never blocks it;
    // flip below if near the top edge, and clamp horizontally within canvas bounds.
    let lx = Math.max(R + 8, Math.min(dispW - R - 8, hx));
    let ly = hy - R - 34;
    if (ly - R < 8) {
      ly = Math.min(dispH - R - 8, hy + R + 34);
    }

    const srcW = els.canvasDeskew.width;
    const srcH = els.canvasDeskew.height;
    if (srcW < 2 || srcH < 2) return;

    const sxCenter = (hx / Math.max(1, dispW)) * srcW;
    const syCenter = (hy / Math.max(1, dispH)) * srcH;
    // 3x magnification relative to display scale
    const zoom = 3;
    const sampleW = (dia / zoom) * (srcW / Math.max(1, dispW));
    const sampleH = (dia / zoom) * (srcH / Math.max(1, dispH));

    ctx.save();
    // Drop shadow behind loupe
    ctx.shadowColor = 'rgba(17, 24, 39, 0.34)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 5;
    ctx.beginPath();
    ctx.arc(lx, ly, R, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.restore();

    // Clip and draw magnified source pixels
    ctx.save();
    ctx.beginPath();
    ctx.arc(lx, ly, R - 1, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = '#F3F4F6';
    ctx.fillRect(lx - R, ly - R, dia, dia);

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(
      els.canvasDeskew,
      sxCenter - sampleW * 0.5,
      syCenter - sampleH * 0.5,
      sampleW,
      sampleH,
      lx - R,
      ly - R,
      dia,
      dia
    );

    // Subtle concentric reticle ring inside loupe
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(lx, ly, 12, 0, Math.PI * 2);
    ctx.stroke();

    // Razor-thin crosshair with 3px center gap so the exact pixel stays unobstructed
    const gap = 3.5;
    const arm = 26;
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.beginPath();
    ctx.moveTo(lx - arm, ly); ctx.lineTo(lx - gap, ly);
    ctx.moveTo(lx + gap, ly); ctx.lineTo(lx + arm, ly);
    ctx.moveTo(lx, ly - arm); ctx.lineTo(lx, ly - gap);
    ctx.moveTo(lx, ly + gap); ctx.lineTo(lx, ly + arm);
    ctx.stroke();

    ctx.lineWidth = 1.2;
    ctx.strokeStyle = accentColor;
    ctx.beginPath();
    ctx.moveTo(lx - arm, ly); ctx.lineTo(lx - gap, ly);
    ctx.moveTo(lx + gap, ly); ctx.lineTo(lx + arm, ly);
    ctx.moveTo(lx, ly - arm); ctx.lineTo(lx, ly - gap);
    ctx.moveTo(lx, ly + gap); ctx.lineTo(lx, ly + arm);
    ctx.stroke();

    // Bottom badge inside loupe
    const badgeText = `3× ${HANDLE_LABELS[handleIdx] || ''}`;
    ctx.font = '600 10.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(17, 24, 39, 0.78)';
    ctx.fillRect(lx - R, ly + R - 20, dia, 20);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(badgeText, lx, ly + R - 10);

    ctx.restore();

    // Crisp outer ring
    ctx.save();
    ctx.beginPath();
    ctx.arc(lx, ly, R, 0, Math.PI * 2);
    ctx.lineWidth = 3;
    ctx.strokeStyle = accentColor;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(lx, ly, R - 2.2, 0, Math.PI * 2);
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();
    ctx.restore();
  }

  function renderDeskewOverlay(points8) {
    if (!points8 || points8.length < 4) return;
    const canvas = els.deskewOverlayCanvas;
    const rect = els.canvasDeskew.getBoundingClientRect();
    const dispW = rect.width || els.canvasDeskew.width || 600;
    const dispH = rect.height || els.canvasDeskew.height || 800;
    if (dispW < 2 || dispH < 2) return;

    const dpr = Math.min(2.5, window.devicePixelRatio || 1);
    const backingW = Math.round(dispW * dpr);
    const backingH = Math.round(dispH * dpr);
    if (canvas.width !== backingW || canvas.height !== backingH) {
      canvas.width = backingW;
      canvas.height = backingH;
    }

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, dispW, dispH);

    const isCoons = state.deskewSubMode === 'coons8';
    const effNorm = isCoons
      ? Deskew.normalizePoints8(points8)
      : Deskew.makeDefaultPoints8(points8.slice(0, 4));

    const pts = effNorm.map(function (p) {
      return { x: p.x * dispW, y: p.y * dispH };
    });

    const TL = pts[0], TR = pts[1], BR = pts[2], BL = pts[3];
    const TM = pts[4], RM = pts[5], BM = pts[6], LM = pts[7];

    const cTop = Deskew.bezierControlFromMid(TL, TM, TR);
    const cRight = Deskew.bezierControlFromMid(TR, RM, BR);
    const cBot = Deskew.bezierControlFromMid(BL, BM, BR);
    const cLeft = Deskew.bezierControlFromMid(TL, LM, BL);

    // 1. Dimmed outside mask via even-odd fill rule
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, dispW, dispH);
    ctx.moveTo(TL.x, TL.y);
    ctx.quadraticCurveTo(cTop.x, cTop.y, TR.x, TR.y);
    ctx.quadraticCurveTo(cRight.x, cRight.y, BR.x, BR.y);
    ctx.quadraticCurveTo(cBot.x, cBot.y, BL.x, BL.y);
    ctx.quadraticCurveTo(cLeft.x, cLeft.y, TL.x, TL.y);
    ctx.closePath();
    ctx.fillStyle = 'rgba(17, 24, 39, 0.44)';
    ctx.fill('evenodd');
    ctx.restore();

    // 2. Internal 4x4 curved Coons grid (shows curved paper lines straightening in real time)
    ctx.save();
    ctx.strokeStyle = 'rgba(5, 150, 105, 0.45)';
    ctx.lineWidth = 1.25;
    ctx.setLineDash([5, 4]);
    const steps = 24;

    for (let k = 1; k <= 3; k++) {
      const frac = k / 4;
      // Vertical iso-curve u = frac
      ctx.beginPath();
      for (let s = 0; s <= steps; s++) {
        const p = Deskew.evalCoonsPatch(effNorm, frac, s / steps);
        const px = p.x * dispW;
        const py = p.y * dispH;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // Horizontal iso-curve v = frac
      ctx.beginPath();
      for (let s = 0; s <= steps; s++) {
        const p = Deskew.evalCoonsPatch(effNorm, s / steps, frac);
        const px = p.x * dispW;
        const py = p.y * dispH;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    ctx.restore();

    // 3. Smooth curved Bezier boundary (white halo + emerald #059669 stroke)
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(TL.x, TL.y);
    ctx.quadraticCurveTo(cTop.x, cTop.y, TR.x, TR.y);
    ctx.quadraticCurveTo(cRight.x, cRight.y, BR.x, BR.y);
    ctx.quadraticCurveTo(cBot.x, cBot.y, BL.x, BL.y);
    ctx.quadraticCurveTo(cLeft.x, cLeft.y, TL.x, TL.y);
    ctx.closePath();
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.stroke();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = '#059669';
    ctx.stroke();
    ctx.restore();

    // 4. Draw 4 edge midpoint diamond handles (amber #D97706) in 8-point Coons mode
    if (isCoons) {
      for (let i = 4; i < 8; i++) {
        const p = pts[i];
        const isActive = state.activeDeskewHandle === i;
        const isHover = state.hoverDeskewHandle === i;
        const r = isActive ? 10.5 : isHover ? 10 : 9;

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(Math.PI / 4);
        ctx.shadowColor = 'rgba(17, 24, 39, 0.30)';
        ctx.shadowBlur = 6;
        ctx.shadowOffsetY = 2;
        ctx.fillStyle = isActive ? '#B45309' : '#D97706';
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.roundRect(-r * 0.78, -r * 0.78, r * 1.56, r * 1.56, 2.5);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // 5. Draw 4 crisp emerald corner rings (12px visible ring)
    for (let i = 0; i < 4; i++) {
      const p = pts[i];
      const isActive = state.activeDeskewHandle === i;
      const isHover = state.hoverDeskewHandle === i;
      const r = isActive ? 13 : isHover ? 12.5 : 11.5;

      ctx.save();
      ctx.shadowColor = 'rgba(17, 24, 39, 0.32)';
      ctx.shadowBlur = 7;
      ctx.shadowOffsetY = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = isActive ? 'rgba(5, 150, 105, 0.25)' : 'rgba(255, 255, 255, 0.88)';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = isActive ? '#047857' : '#059669';
      ctx.stroke();
      ctx.restore();

      // Tiny exact center dot
      ctx.save();
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2);
      ctx.fillStyle = '#059669';
      ctx.fill();
      ctx.restore();

      // Compact corner label pill
      const tag = HANDLE_LABELS[i];
      const tagY = (i === 0 || i === 1) ? Math.max(14, p.y - r - 12) : Math.min(dispH - 14, p.y + r + 12);
      const tagX = Math.max(22, Math.min(dispW - 22, p.x));
      ctx.save();
      ctx.font = '600 10.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
      const tw = ctx.measureText(tag).width + 12;
      ctx.fillStyle = 'rgba(17, 24, 39, 0.82)';
      ctx.beginPath();
      ctx.roundRect(tagX - tw * 0.5, tagY - 9, tw, 18, 9);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tag, tagX, tagY + 0.5);
      ctx.restore();
    }

    // 6. Real-time 128px circular 3x magnifier loupe while dragging ANY handle
    if (state.activeDeskewHandle >= 0 && state.activeDeskewHandle < pts.length) {
      const hp = pts[state.activeDeskewHandle];
      drawLoupeOnOverlay(ctx, dispW, dispH, state.activeDeskewHandle, hp.x, hp.y);
    }
  }

  function renderDeskewStage(autoDetectNow) {
    const page = getActivePage();
    if (!page) return;

    const totalAngle = page.deskewRot90 + page.deskewFineAngle;
    const rotatedPreview = Math.abs(totalAngle) > 1e-4
      ? Deskew.rotateCanvas(page.origPreviewCanvas, totalAngle)
      : page.origPreviewCanvas;

    if (els.canvasDeskew.width !== rotatedPreview.width || els.canvasDeskew.height !== rotatedPreview.height) {
      els.canvasDeskew.width = rotatedPreview.width;
      els.canvasDeskew.height = rotatedPreview.height;
    }
    els.canvasDeskew.getContext('2d').drawImage(rotatedPreview, 0, 0);

    if (!page.deskewPoints8 || autoDetectNow) {
      const detectedQuad = Deskew.detectPaperQuad(els.canvasDeskew);
      page.deskewPoints8 = Deskew.makeDefaultPoints8(detectedQuad);
    }

    els.deskewAngle.value = String(page.deskewFineAngle);
    els.deskewAngleVal.textContent = formatAngleLabel(page.deskewFineAngle);
    syncDeskewSubModeUI();
    // Wait one layout frame if canvas was just un-hidden so boundingClientRect is exact
    renderDeskewOverlay(page.deskewPoints8);
    requestAnimationFrame(function () {
      if (state.mode === 'deskew' && page.deskewPoints8) {
        renderDeskewOverlay(page.deskewPoints8);
      }
    });
  }

  function applyDeskewToActivePage() {
    const page = getActivePage();
    if (!page) return;

    const t0 = performance.now();
    const totalAngle = page.deskewRot90 + page.deskewFineAngle;
    const rotatedFull = Math.abs(totalAngle) > 1e-4
      ? Deskew.rotateCanvas(page.origSourceCanvas, totalAngle)
      : page.origSourceCanvas;

    const pts8 = page.deskewPoints8 || Deskew.makeDefaultPoints8(Deskew.getDefaultQuad());
    const isCoons = state.deskewSubMode === 'coons8';
    const warpedFull = isCoons
      ? Deskew.warpCurvedSurface(rotatedFull, pts8)
      : Deskew.warpPerspective(rotatedFull, pts8.slice(0, 4));

    page.sourceCanvas = warpedFull;
    page.width = warpedFull.width;
    page.height = warpedFull.height;
    page.previewCanvas = createPreviewCanvas(warpedFull);
    page.thumbUrl = createThumbDataUrl(warpedFull);
    page.restoreStrokes = [];
    page.isDeskewed = true;

    renderQueue();
    setMode('compare');
    processActivePage();

    const elapsed = Math.round(performance.now() - t0);
    const label = isCoons ? '八点曲面展平' : '四点透视回正';
    showToast(`已完成${label}并洗卷 (${page.width}×${page.height}，耗时 ${elapsed}ms)`);
  }

  function resetDeskewOnActivePage() {
    const page = getActivePage();
    if (!page) return;

    page.deskewRot90 = 0;
    page.deskewFineAngle = 0;
    page.deskewPoints8 = Deskew.makeDefaultPoints8(Deskew.getDefaultQuad());
    page.isDeskewed = false;
    page.sourceCanvas = page.origSourceCanvas;
    page.width = page.origSourceCanvas.width;
    page.height = page.origSourceCanvas.height;
    page.previewCanvas = page.origPreviewCanvas;
    page.thumbUrl = createThumbDataUrl(page.origSourceCanvas);
    page.restoreStrokes = [];

    renderQueue();
    processActivePage();
    if (state.mode === 'deskew') {
      renderDeskewStage(false);
    }
    showToast('已重置为原始未矫正图像');
  }

  function setMode(mode) {
    state.mode = mode;
    const isCompare = mode === 'compare';
    const isBrush = mode === 'brush';
    const isDeskew = mode === 'deskew';

    els.tabCompare.classList.toggle('active', isCompare);
    els.tabCompare.setAttribute('aria-selected', String(isCompare));
    els.tabBrush.classList.toggle('active', isBrush);
    els.tabBrush.setAttribute('aria-selected', String(isBrush));
    els.tabDeskew.classList.toggle('active', isDeskew);
    els.tabDeskew.setAttribute('aria-selected', String(isDeskew));

    els.brushControls.classList.toggle('hidden', !isBrush);
    els.brushHint.classList.toggle('hidden', !isBrush);
    els.deskewControls.classList.toggle('hidden', !isDeskew);
    els.deskewHint.classList.toggle('hidden', !isDeskew);

    els.canvasAfter.classList.toggle('hidden', isDeskew);
    els.canvasDeskew.classList.toggle('hidden', !isDeskew);
    els.deskewOverlay.classList.toggle('hidden', !isDeskew);

    els.beforeClip.classList.toggle('hidden', !isCompare);
    els.splitHandle.classList.toggle('hidden', !isCompare);
    els.labelBefore.classList.toggle('hidden', !isCompare);
    els.labelAfter.classList.toggle('hidden', !isCompare);
    els.brushCursor.classList.add('hidden');

    els.canvasWrap.classList.toggle('compare-mode', isCompare);
    els.canvasWrap.classList.toggle('brush-mode', isBrush);
    els.canvasWrap.classList.toggle('deskew-mode', isDeskew);

    if (isCompare) {
      setSplitPosition(state.splitPos);
    } else if (isDeskew) {
      renderDeskewStage(false);
    }
  }

  // Sync UI Controls <-> state.options
  function syncControlsFromOptions() {
    els.optShadowRemoval.checked = state.options.shadowRemoval;
    els.optWhitening.value = state.options.whitening;
    els.valWhitening.textContent = `${state.options.whitening}%`;
    els.optContrast.value = state.options.contrast;
    els.valContrast.textContent = `${state.options.contrast}%`;
    els.optSharpen.value = state.options.sharpen;
    els.valSharpen.textContent = `${state.options.sharpen}%`;

    els.optRemoveRed.checked = state.options.removeRed;
    els.optRedStrength.value = state.options.redStrength;
    els.valRedStrength.textContent = `${state.options.redStrength}%`;
    els.optRedStrength.disabled = !state.options.removeRed;

    els.optRemoveBlue.checked = state.options.removeBlue;
    els.optBlueStrength.value = state.options.blueStrength;
    els.valBlueStrength.textContent = `${state.options.blueStrength}%`;
    els.optBlueStrength.disabled = !state.options.removeBlue;
  }

  function clearActivePresetHighlight() {
    els.presetBtns.forEach(function (btn) {
      btn.classList.remove('active');
    });
  }

  // Full-Resolution Processing Helper (for PNG & Batch A4 PDF export)
  function renderPageAtFullResolution(page) {
    const sw = page.sourceCanvas.width;
    const sh = page.sourceCanvas.height;
    const sctx = page.sourceCanvas.getContext('2d');
    const srcImg = sctx.getImageData(0, 0, sw, sh);

    const res = Processor.processExamBuffer(srcImg.data, sw, sh, state.options);

    const washedCanvas = document.createElement('canvas');
    washedCanvas.width = sw;
    washedCanvas.height = sh;
    washedCanvas.getContext('2d').putImageData(new ImageData(res.washed, sw, sh), 0, 0);

    if (!page.restoreStrokes || page.restoreStrokes.length === 0) {
      return washedCanvas;
    }

    const whitenedCanvas = document.createElement('canvas');
    whitenedCanvas.width = sw;
    whitenedCanvas.height = sh;
    whitenedCanvas.getContext('2d').putImageData(new ImageData(res.whitened, sw, sh), 0, 0);

    const finalCanvas = document.createElement('canvas');
    return Processor.compositeWithRestoreStrokes(
      finalCanvas,
      washedCanvas,
      whitenedCanvas,
      page.restoreStrokes
    );
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1500);
  }

  async function exportCurrentPng() {
    const page = getActivePage();
    if (!page) return;

    els.btnExportPng.disabled = true;
    showToast(`正在按原图分辨率 (${page.width}×${page.height}) 渲染高清 PNG…`, 4000);

    // Yield one frame so toast updates visibly
    await new Promise(function (r) { setTimeout(r, 30); });

    try {
      const fullCanvas = renderPageAtFullResolution(page);
      fullCanvas.toBlob(function (blob) {
        if (!blob) {
          showToast('导出 PNG 失败，请重试');
          return;
        }
        const baseName = page.name.replace(/\.[^.]+$/, '');
        triggerDownload(blob, `${baseName}_洗卷高清版.png`);
        showToast(`已导出原图高清 PNG (${page.width}×${page.height})`);
      }, 'image/png');
    } catch (err) {
      console.error(err);
      showToast('导出 PNG 时发生错误');
    } finally {
      els.btnExportPng.disabled = false;
    }
  }

  async function exportBatchA4Pdf() {
    if (state.pages.length === 0) return;

    els.btnExportPdf.disabled = true;
    showToast(`正在本地排版 ${state.pages.length} 页高清 A4 打印 PDF…`, 6000);

    await new Promise(function (r) { setTimeout(r, 30); });

    try {
      const fullCanvases = [];
      for (let i = 0; i < state.pages.length; i++) {
        fullCanvases.push(renderPageAtFullResolution(state.pages[i]));
      }
      const pdfBlob = await PDFExporter.canvasesToA4PdfBlob(fullCanvases, 0.92);
      triggerDownload(pdfBlob, `洗卷侠_A4打印版_${state.pages.length}页.pdf`);
      showToast(`已生成 ${state.pages.length} 页 A4 打印 PDF（零上传，纯本地构建）`);
    } catch (err) {
      console.error(err);
      showToast('生成 A4 PDF 时发生错误');
    } finally {
      els.btnExportPdf.disabled = false;
    }
  }

  // Pointer Helpers for Canvas Wrap
  function getNormalizedPoint(clientX, clientY) {
    const rect = els.canvasWrap.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const y = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
    return { x, y, rect };
  }

  function updateBrushCursorPosition(clientX, clientY) {
    const rect = els.canvasWrap.getBoundingClientRect();
    const lx = clientX - rect.left;
    const ly = clientY - rect.top;
    const dia = state.brushRadiusPx * 2;
    els.brushCursor.style.width = `${dia}px`;
    els.brushCursor.style.height = `${dia}px`;
    els.brushCursor.style.left = `${lx}px`;
    els.brushCursor.style.top = `${ly}px`;
    els.brushCursor.classList.remove('hidden');
  }

  function bindEvents() {
    // Upload & Export
    els.btnUpload.addEventListener('click', function () {
      els.fileInput.click();
    });
    els.fileInput.addEventListener('change', function (e) {
      if (e.target.files && e.target.files.length > 0) {
        handleFiles(e.target.files);
        e.target.value = '';
      }
    });
    els.btnExportPng.addEventListener('click', exportCurrentPng);
    els.btnExportPdf.addEventListener('click', exportBatchA4Pdf);

    // Drag & Drop anywhere on stage
    let dragCounter = 0;
    window.addEventListener('dragenter', function (e) {
      e.preventDefault();
      dragCounter++;
      els.dropOverlay.classList.remove('hidden');
    });
    window.addEventListener('dragover', function (e) {
      e.preventDefault();
    });
    window.addEventListener('dragleave', function (e) {
      e.preventDefault();
      dragCounter = Math.max(0, dragCounter - 1);
      if (dragCounter === 0) {
        els.dropOverlay.classList.add('hidden');
      }
    });
    window.addEventListener('drop', function (e) {
      e.preventDefault();
      dragCounter = 0;
      els.dropOverlay.classList.add('hidden');
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        handleFiles(e.dataTransfer.files);
      }
    });

    // Mode Switching
    els.tabCompare.addEventListener('click', function () { setMode('compare'); });
    els.tabBrush.addEventListener('click', function () { setMode('brush'); });
    els.tabDeskew.addEventListener('click', function () { setMode('deskew'); });

    // Deskew Toolbar Actions
    els.btnModeQuad4.addEventListener('click', function () {
      state.deskewSubMode = 'quad4';
      syncDeskewSubModeUI();
      const page = getActivePage();
      if (page && page.deskewPoints8) renderDeskewOverlay(page.deskewPoints8);
    });
    els.btnModeCoons8.addEventListener('click', function () {
      state.deskewSubMode = 'coons8';
      syncDeskewSubModeUI();
      const page = getActivePage();
      if (page && page.deskewPoints8) renderDeskewOverlay(page.deskewPoints8);
    });
    els.btnStraightenEdges.addEventListener('click', function () {
      const page = getActivePage();
      if (!page || !page.deskewPoints8) return;
      page.deskewPoints8 = Deskew.makeDefaultPoints8(page.deskewPoints8.slice(0, 4));
      renderDeskewOverlay(page.deskewPoints8);
      showToast('已拉直四条边缘（曲率已重置）');
    });
    els.btnDeskewAuto.addEventListener('click', function () {
      renderDeskewStage(true);
      showToast('已自动定位试卷四角，可拖动绿点/琥珀点微调');
    });
    els.btnRotateLeft.addEventListener('click', function () {
      const page = getActivePage();
      if (!page) return;
      page.deskewRot90 = (page.deskewRot90 + 270) % 360;
      page.deskewPoints8 = null;
      renderDeskewStage(true);
    });
    els.btnRotateRight.addEventListener('click', function () {
      const page = getActivePage();
      if (!page) return;
      page.deskewRot90 = (page.deskewRot90 + 90) % 360;
      page.deskewPoints8 = null;
      renderDeskewStage(true);
    });
    els.deskewAngle.addEventListener('input', function () {
      const page = getActivePage();
      if (!page) return;
      page.deskewFineAngle = Number(els.deskewAngle.value);
      els.deskewAngleVal.textContent = formatAngleLabel(page.deskewFineAngle);
      renderDeskewStage(false);
    });
    els.btnDeskewApply.addEventListener('click', applyDeskewToActivePage);
    els.btnDeskewReset.addEventListener('click', resetDeskewOnActivePage);

    // Interactive 8-Point Curved Surface & 4-Corner Handle Dragging (38px Hit Target + 3x Loupe)
    function findNearestDeskewHandle(clientX, clientY, points8) {
      const rect = els.canvasDeskew.getBoundingClientRect();
      const px = clientX - rect.left;
      const py = clientY - rect.top;
      const maxCount = state.deskewSubMode === 'coons8' ? 8 : 4;
      let bestIdx = -1;
      let bestDist = DESKEW_HIT_RADIUS_PX;

      for (let i = 0; i < maxCount; i++) {
        const hx = points8[i].x * rect.width;
        const hy = points8[i].y * rect.height;
        const d = Math.hypot(px - hx, py - hy);
        if (d <= bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      return bestIdx;
    }

    els.deskewOverlayCanvas.addEventListener('pointerdown', function (e) {
      if (state.mode !== 'deskew') return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const page = getActivePage();
      if (!page || !page.deskewPoints8) return;

      const hitIdx = findNearestDeskewHandle(e.clientX, e.clientY, page.deskewPoints8);
      if (hitIdx < 0) return;

      e.stopPropagation();
      e.preventDefault();
      els.deskewOverlayCanvas.setPointerCapture(e.pointerId);
      state.activeDeskewHandle = hitIdx;
      state.hoverDeskewHandle = hitIdx;
      els.deskewOverlayCanvas.style.cursor = 'grabbing';
      renderDeskewOverlay(page.deskewPoints8);
    });

    els.deskewOverlayCanvas.addEventListener('pointermove', function (e) {
      if (state.mode !== 'deskew') return;
      const page = getActivePage();
      if (!page || !page.deskewPoints8) return;

      if (state.activeDeskewHandle < 0) {
        const hitIdx = findNearestDeskewHandle(e.clientX, e.clientY, page.deskewPoints8);
        if (hitIdx !== state.hoverDeskewHandle) {
          state.hoverDeskewHandle = hitIdx;
          els.deskewOverlayCanvas.style.cursor = hitIdx >= 0 ? 'grab' : 'default';
          renderDeskewOverlay(page.deskewPoints8);
        }
        return;
      }

      e.stopPropagation();
      const rect = els.canvasDeskew.getBoundingClientRect();
      const nx = Math.max(0.005, Math.min(0.995, (e.clientX - rect.left) / Math.max(1, rect.width)));
      const ny = Math.max(0.005, Math.min(0.995, (e.clientY - rect.top) / Math.max(1, rect.height)));
      const idx = state.activeDeskewHandle;

      if (idx < 4) {
        // Dragging one of the 4 corners: validate convex quad and shift adjacent edge midpoints by 0.5*delta
        const oldPt = page.deskewPoints8[idx];
        const dx = nx - oldPt.x;
        const dy = ny - oldPt.y;
        const candidateCorners = page.deskewPoints8.slice(0, 4).map(function (p, i) {
          return i === idx ? { x: nx, y: ny } : { x: p.x, y: p.y };
        });

        if (Deskew.isValidQuad(candidateCorners, 0.02)) {
          const nextPts = page.deskewPoints8.map(function (p) { return { x: p.x, y: p.y }; });
          nextPts[idx] = { x: nx, y: ny };
          // Adjacent midpoints for each corner: 0(TL)->4(TM),7(LM); 1(TR)->4(TM),5(RM); 2(BR)->5(RM),6(BM); 3(BL)->6(BM),7(LM)
          const adjMap = [[4, 7], [4, 5], [5, 6], [6, 7]];
          const adj = adjMap[idx];
          for (let k = 0; k < adj.length; k++) {
            const mi = adj[k];
            nextPts[mi] = {
              x: Math.max(0.005, Math.min(0.995, nextPts[mi].x + dx * 0.5)),
              y: Math.max(0.005, Math.min(0.995, nextPts[mi].y + dy * 0.5))
            };
          }
          page.deskewPoints8 = nextPts;
          renderDeskewOverlay(page.deskewPoints8);
        }
      } else {
        // Dragging one of the 4 edge midpoint curvature handles
        page.deskewPoints8[idx] = { x: nx, y: ny };
        renderDeskewOverlay(page.deskewPoints8);
      }
    });

    function endDeskewDrag(e) {
      if (state.activeDeskewHandle >= 0) {
        e.stopPropagation();
        state.activeDeskewHandle = -1;
        els.deskewOverlayCanvas.style.cursor = state.hoverDeskewHandle >= 0 ? 'grab' : 'default';
        const page = getActivePage();
        if (page && page.deskewPoints8) {
          renderDeskewOverlay(page.deskewPoints8);
        }
      }
    }

    els.deskewOverlayCanvas.addEventListener('pointerup', endDeskewDrag);
    els.deskewOverlayCanvas.addEventListener('pointercancel', endDeskewDrag);
    els.deskewOverlayCanvas.addEventListener('pointerleave', function () {
      if (state.activeDeskewHandle < 0 && state.hoverDeskewHandle >= 0) {
        state.hoverDeskewHandle = -1;
        els.deskewOverlayCanvas.style.cursor = 'default';
        const page = getActivePage();
        if (page && page.deskewPoints8) renderDeskewOverlay(page.deskewPoints8);
      }
    });

    window.addEventListener('resize', function () {
      if (state.mode === 'deskew') {
        const page = getActivePage();
        if (page && page.deskewPoints8) renderDeskewOverlay(page.deskewPoints8);
      }
    });

    // Brush Controls
    els.brushRadius.addEventListener('input', function () {
      state.brushRadiusPx = Number(els.brushRadius.value);
      els.brushRadiusVal.textContent = `${state.brushRadiusPx}px`;
    });
    els.btnBrushUndo.addEventListener('click', function () {
      const page = getActivePage();
      if (!page || page.restoreStrokes.length === 0) return;
      page.restoreStrokes.pop();
      redrawAfterWithRestore();
      updateBrushButtons();
    });
    els.btnBrushClear.addEventListener('click', function () {
      const page = getActivePage();
      if (!page || page.restoreStrokes.length === 0) return;
      page.restoreStrokes = [];
      redrawAfterWithRestore();
      updateBrushButtons();
      showToast('已清空本页局部恢复区域');
    });

    // Canvas Wrap Pointer Events (Split Slider OR Restore Brush)
    els.canvasWrap.addEventListener('pointerdown', function (e) {
      if (state.mode === 'deskew') return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      els.canvasWrap.setPointerCapture(e.pointerId);

      if (state.mode === 'compare') {
        state.isDraggingSplit = true;
        els.splitHandle.classList.add('dragging');
        const pt = getNormalizedPoint(e.clientX, e.clientY);
        setSplitPosition(pt.x * 100);
      } else if (state.mode === 'brush') {
        const page = getActivePage();
        if (!page) return;
        state.isPainting = true;
        const pt = getNormalizedPoint(e.clientX, e.clientY);
        const refDisplayDim = Math.max(pt.rect.width, pt.rect.height);
        const radiusNorm = state.brushRadiusPx / Math.max(1, refDisplayDim);
        state.currentStroke = {
          radiusNorm: radiusNorm,
          points: [{ x: pt.x, y: pt.y }]
        };
        page.restoreStrokes.push(state.currentStroke);
        updateBrushCursorPosition(e.clientX, e.clientY);
        redrawAfterWithRestore();
        updateBrushButtons();
      }
    });

    els.canvasWrap.addEventListener('pointermove', function (e) {
      if (state.mode === 'deskew') return;
      if (state.mode === 'compare') {
        if (!state.isDraggingSplit) return;
        const pt = getNormalizedPoint(e.clientX, e.clientY);
        setSplitPosition(pt.x * 100);
      } else if (state.mode === 'brush') {
        updateBrushCursorPosition(e.clientX, e.clientY);
        if (!state.isPainting || !state.currentStroke) return;
        const pt = getNormalizedPoint(e.clientX, e.clientY);
        state.currentStroke.points.push({ x: pt.x, y: pt.y });
        redrawAfterWithRestore();
      }
    });

    function endPointerAction() {
      if (state.isDraggingSplit) {
        state.isDraggingSplit = false;
        els.splitHandle.classList.remove('dragging');
      }
      if (state.isPainting) {
        state.isPainting = false;
        state.currentStroke = null;
      }
    }

    els.canvasWrap.addEventListener('pointerup', endPointerAction);
    els.canvasWrap.addEventListener('pointercancel', endPointerAction);
    els.canvasWrap.addEventListener('pointerleave', function () {
      if (state.mode === 'brush' && !state.isPainting) {
        els.brushCursor.classList.add('hidden');
      }
    });

    // Keyboard Arrow support for Split Slider
    els.canvasStage.addEventListener('keydown', function (e) {
      if (state.mode !== 'compare') return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setSplitPosition(state.splitPos - 5);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setSplitPosition(state.splitPos + 5);
      }
    });

    // Presets
    els.presetBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        const key = btn.getAttribute('data-preset');
        if (!PRESETS[key]) return;
        state.options = Object.assign({}, PRESETS[key]);
        syncControlsFromOptions();
        clearActivePresetHighlight();
        btn.classList.add('active');
        processActivePage();
      });
    });

    els.btnResetParams.addEventListener('click', function () {
      state.options = Object.assign({}, PRESETS.all);
      syncControlsFromOptions();
      clearActivePresetHighlight();
      const allBtn = document.querySelector('.preset-btn[data-preset="all"]');
      if (allBtn) allBtn.classList.add('active');
      processActivePage();
      showToast('已恢复默认洗卷参数');
    });

    // Parameter Sliders & Switches
    els.optShadowRemoval.addEventListener('change', function () {
      state.options.shadowRemoval = els.optShadowRemoval.checked;
      clearActivePresetHighlight();
      scheduleProcess();
    });
    els.optWhitening.addEventListener('input', function () {
      state.options.whitening = Number(els.optWhitening.value);
      els.valWhitening.textContent = `${state.options.whitening}%`;
      clearActivePresetHighlight();
      scheduleProcess();
    });
    els.optContrast.addEventListener('input', function () {
      state.options.contrast = Number(els.optContrast.value);
      els.valContrast.textContent = `${state.options.contrast}%`;
      clearActivePresetHighlight();
      scheduleProcess();
    });
    els.optSharpen.addEventListener('input', function () {
      state.options.sharpen = Number(els.optSharpen.value);
      els.valSharpen.textContent = `${state.options.sharpen}%`;
      clearActivePresetHighlight();
      scheduleProcess();
    });
    els.optRemoveRed.addEventListener('change', function () {
      state.options.removeRed = els.optRemoveRed.checked;
      els.optRedStrength.disabled = !state.options.removeRed;
      clearActivePresetHighlight();
      scheduleProcess();
    });
    els.optRedStrength.addEventListener('input', function () {
      state.options.redStrength = Number(els.optRedStrength.value);
      els.valRedStrength.textContent = `${state.options.redStrength}%`;
      clearActivePresetHighlight();
      scheduleProcess();
    });
    els.optRemoveBlue.addEventListener('change', function () {
      state.options.removeBlue = els.optRemoveBlue.checked;
      els.optBlueStrength.disabled = !state.options.removeBlue;
      clearActivePresetHighlight();
      scheduleProcess();
    });
    els.optBlueStrength.addEventListener('input', function () {
      state.options.blueStrength = Number(els.optBlueStrength.value);
      els.valBlueStrength.textContent = `${state.options.blueStrength}%`;
      clearActivePresetHighlight();
      scheduleProcess();
    });
  }

  // Bootstrap
  function init() {
    syncControlsFromOptions();
    bindEvents();

    // Auto-generate realistic high-res dirty math exam paper on first load
    const sampleCanvas = SampleGen.generateSampleExamCanvas();
    addPageFromCanvas(sampleCanvas, '示例试卷_高数期中.png');
    state.activeIndex = 0;

    renderQueue();
    setMode('compare');
    setSplitPosition(50);
    processActivePage();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

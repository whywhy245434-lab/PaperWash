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
    pages: [],          // { id, name, origSourceCanvas, origPreviewCanvas, sourceCanvas, previewCanvas, width, height, restoreStrokes, thumbUrl, deskewQuad, deskewRot90, deskewFineAngle, isDeskewed }
    activeIndex: 0,
    mode: 'compare',    // 'compare' | 'brush' | 'deskew'
    splitPos: 50,       // 0..100
    brushRadiusPx: 28,  // display px (12..60)
    options: Object.assign({}, PRESETS.all),
    isDraggingSplit: false,
    isPainting: false,
    activeDeskewCorner: -1,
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
    deskewMask: document.getElementById('deskewMask'),
    deskewGrid: document.getElementById('deskewGrid'),
    deskewPoly: document.getElementById('deskewPoly'),
    deskewHandles: Array.from(document.querySelectorAll('.deskew-handle')),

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
      deskewQuad: null,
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

  function renderDeskewOverlay(quad) {
    if (!quad || quad.length !== 4) return;
    const pts = quad.map(function (p) {
      return { x: p.x * 1000, y: p.y * 1000 };
    });

    const polyStr = pts.map(function (p) {
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    }).join(' ');
    els.deskewPoly.setAttribute('points', polyStr);

    // Dimmed outside mask via even-odd fill rule
    const maskPath =
      `M0 0 H1000 V1000 H0 Z ` +
      `M${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)} ` +
      `L${pts[1].x.toFixed(1)} ${pts[1].y.toFixed(1)} ` +
      `L${pts[2].x.toFixed(1)} ${pts[2].y.toFixed(1)} ` +
      `L${pts[3].x.toFixed(1)} ${pts[3].y.toFixed(1)} Z`;
    els.deskewMask.setAttribute('d', maskPath);

    // 3x3 internal alignment grid
    let gridHtml = '';
    for (let k = 1; k <= 2; k++) {
      const t = k / 3;
      const topX = pts[0].x + (pts[1].x - pts[0].x) * t;
      const topY = pts[0].y + (pts[1].y - pts[0].y) * t;
      const botX = pts[3].x + (pts[2].x - pts[3].x) * t;
      const botY = pts[3].y + (pts[2].y - pts[3].y) * t;
      gridHtml += `<line x1="${topX.toFixed(1)}" y1="${topY.toFixed(1)}" x2="${botX.toFixed(1)}" y2="${botY.toFixed(1)}"></line>`;

      const leftX = pts[0].x + (pts[3].x - pts[0].x) * t;
      const leftY = pts[0].y + (pts[3].y - pts[0].y) * t;
      const rightX = pts[1].x + (pts[2].x - pts[1].x) * t;
      const rightY = pts[1].y + (pts[2].y - pts[1].y) * t;
      gridHtml += `<line x1="${leftX.toFixed(1)}" y1="${leftY.toFixed(1)}" x2="${rightX.toFixed(1)}" y2="${rightY.toFixed(1)}"></line>`;
    }
    els.deskewGrid.innerHTML = gridHtml;

    // Position the 4 corner handles
    els.deskewHandles.forEach(function (handle) {
      const idx = Number(handle.getAttribute('data-corner'));
      const p = quad[idx];
      if (!p) return;
      handle.style.left = `${(p.x * 100).toFixed(3)}%`;
      handle.style.top = `${(p.y * 100).toFixed(3)}%`;
    });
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

    if (!page.deskewQuad || autoDetectNow) {
      page.deskewQuad = Deskew.detectPaperQuad(els.canvasDeskew);
    }

    els.deskewAngle.value = String(page.deskewFineAngle);
    els.deskewAngleVal.textContent = formatAngleLabel(page.deskewFineAngle);
    renderDeskewOverlay(page.deskewQuad);
  }

  function applyDeskewToActivePage() {
    const page = getActivePage();
    if (!page) return;

    const t0 = performance.now();
    const totalAngle = page.deskewRot90 + page.deskewFineAngle;
    const rotatedFull = Math.abs(totalAngle) > 1e-4
      ? Deskew.rotateCanvas(page.origSourceCanvas, totalAngle)
      : page.origSourceCanvas;

    const quad = page.deskewQuad || Deskew.getDefaultQuad();
    const warpedFull = Deskew.warpPerspective(rotatedFull, quad);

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
    showToast(`已完成透视回正并洗卷 (${page.width}×${page.height}，耗时 ${elapsed}ms)`);
  }

  function resetDeskewOnActivePage() {
    const page = getActivePage();
    if (!page) return;

    page.deskewRot90 = 0;
    page.deskewFineAngle = 0;
    page.deskewQuad = Deskew.getDefaultQuad();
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
    els.btnDeskewAuto.addEventListener('click', function () {
      renderDeskewStage(true);
      showToast('已自动定位试卷四角，可微调绿点后应用回正');
    });
    els.btnRotateLeft.addEventListener('click', function () {
      const page = getActivePage();
      if (!page) return;
      page.deskewRot90 = (page.deskewRot90 + 270) % 360;
      page.deskewQuad = null;
      renderDeskewStage(true);
    });
    els.btnRotateRight.addEventListener('click', function () {
      const page = getActivePage();
      if (!page) return;
      page.deskewRot90 = (page.deskewRot90 + 90) % 360;
      page.deskewQuad = null;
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

    // Interactive 4-Corner Handle Dragging (Mouse & Touch)
    els.deskewHandles.forEach(function (handle) {
      const cornerIdx = Number(handle.getAttribute('data-corner'));

      handle.addEventListener('pointerdown', function (e) {
        if (state.mode !== 'deskew') return;
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        e.stopPropagation();
        e.preventDefault();
        handle.setPointerCapture(e.pointerId);
        state.activeDeskewCorner = cornerIdx;
        handle.classList.add('dragging');
      });

      handle.addEventListener('pointermove', function (e) {
        if (state.mode !== 'deskew' || state.activeDeskewCorner !== cornerIdx) return;
        const page = getActivePage();
        if (!page || !page.deskewQuad) return;
        e.stopPropagation();

        const pt = getNormalizedPoint(e.clientX, e.clientY);
        const candidate = page.deskewQuad.map(function (p, i) {
          return i === cornerIdx ? { x: pt.x, y: pt.y } : { x: p.x, y: p.y };
        });

        if (Deskew.isValidQuad(candidate, 0.02)) {
          page.deskewQuad = candidate;
          renderDeskewOverlay(page.deskewQuad);
        }
      });

      function endHandleDrag(e) {
        if (state.activeDeskewCorner === cornerIdx) {
          e.stopPropagation();
          state.activeDeskewCorner = -1;
          handle.classList.remove('dragging');
        }
      }

      handle.addEventListener('pointerup', endHandleDrag);
      handle.addEventListener('pointercancel', endHandleDrag);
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

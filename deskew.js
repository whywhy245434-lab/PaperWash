(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PaperWashDeskew = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAX_OUTPUT_LONG_EDGE = 2600;

  function getDefaultQuad() {
    return [
      { x: 0.04, y: 0.04 }, // TL
      { x: 0.96, y: 0.04 }, // TR
      { x: 0.96, y: 0.96 }, // BR
      { x: 0.04, y: 0.96 }  // BL
    ];
  }

  function clamp(val, min, max) {
    return val < min ? min : val > max ? max : val;
  }

  function normalizePoint(p) {
    if (Array.isArray(p)) {
      return { x: Number(p[0]), y: Number(p[1]) };
    }
    return { x: Number(p.x), y: Number(p.y) };
  }

  /**
   * Solve an 8x8 linear system A * x = b using Gaussian elimination with partial pivoting.
   * A is a flat Float64Array(64) in row-major order, b is Float64Array(8).
   */
  function solveLinearSystem8(A, b) {
    const n = 8;
    // Build augmented matrix 8 x 9
    const M = new Float64Array(n * (n + 1));
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        M[r * 9 + c] = A[r * n + c];
      }
      M[r * 9 + n] = b[r];
    }

    for (let col = 0; col < n; col++) {
      // Partial pivoting
      let pivotRow = col;
      let maxVal = Math.abs(M[col * 9 + col]);
      for (let r = col + 1; r < n; r++) {
        const v = Math.abs(M[r * 9 + col]);
        if (v > maxVal) {
          maxVal = v;
          pivotRow = r;
        }
      }

      if (maxVal < 1e-12) {
        return null;
      }

      if (pivotRow !== col) {
        for (let c = col; c <= n; c++) {
          const tmp = M[col * 9 + c];
          M[col * 9 + c] = M[pivotRow * 9 + c];
          M[pivotRow * 9 + c] = tmp;
        }
      }

      const pivot = M[col * 9 + col];
      for (let r = col + 1; r < n; r++) {
        const factor = M[r * 9 + col] / pivot;
        if (factor === 0) continue;
        M[r * 9 + col] = 0;
        for (let c = col + 1; c <= n; c++) {
          M[r * 9 + c] -= factor * M[col * 9 + c];
        }
      }
    }

    // Back-substitution
    const x = new Float64Array(n);
    for (let r = n - 1; r >= 0; r--) {
      let sum = M[r * 9 + n];
      for (let c = r + 1; c < n; c++) {
        sum -= M[r * 9 + c] * x[c];
      }
      x[r] = sum / M[r * 9 + r];
    }

    return x;
  }

  /**
   * Compute 3x3 projective homography H mapping 4 source points to 4 destination points.
   * Returns Float64Array(9) [h0..h7, 1], or null if degenerate.
   */
  function computeHomography(srcQuad, dstQuad) {
    if (!srcQuad || !dstQuad || srcQuad.length !== 4 || dstQuad.length !== 4) {
      throw new Error('computeHomography requires 4 source and 4 destination points');
    }

    const A = new Float64Array(64);
    const b = new Float64Array(8);

    for (let i = 0; i < 4; i++) {
      const s = normalizePoint(srcQuad[i]);
      const d = normalizePoint(dstQuad[i]);
      const x = s.x;
      const y = s.y;
      const u = d.x;
      const v = d.y;

      const r0 = (2 * i) * 8;
      A[r0 + 0] = x;
      A[r0 + 1] = y;
      A[r0 + 2] = 1;
      A[r0 + 3] = 0;
      A[r0 + 4] = 0;
      A[r0 + 5] = 0;
      A[r0 + 6] = -u * x;
      A[r0 + 7] = -u * y;
      b[2 * i] = u;

      const r1 = (2 * i + 1) * 8;
      A[r1 + 0] = 0;
      A[r1 + 1] = 0;
      A[r1 + 2] = 0;
      A[r1 + 3] = x;
      A[r1 + 4] = y;
      A[r1 + 5] = 1;
      A[r1 + 6] = -v * x;
      A[r1 + 7] = -v * y;
      b[2 * i + 1] = v;
    }

    const sol = solveLinearSystem8(A, b);
    if (!sol) return null;

    const H = new Float64Array(9);
    for (let i = 0; i < 8; i++) H[i] = sol[i];
    H[8] = 1;
    return H;
  }

  /**
   * Apply a 3x3 homography H to point (x, y).
   */
  function applyHomography(H, x, y) {
    const w = H[6] * x + H[7] * y + H[8];
    const denom = Math.abs(w) < 1e-12 ? (w < 0 ? -1e-12 : 1e-12) : w;
    return {
      x: (H[0] * x + H[1] * y + H[2]) / denom,
      y: (H[3] * x + H[4] * y + H[5]) / denom
    };
  }

  /**
   * Check whether a normalized 4-point quad [TL, TR, BR, BL] is strictly convex and non-degenerate.
   */
  function isValidQuad(quad, minArea) {
    if (!quad || quad.length !== 4) return false;
    const pts = quad.map(normalizePoint);
    for (let i = 0; i < 4; i++) {
      if (!Number.isFinite(pts[i].x) || !Number.isFinite(pts[i].y)) return false;
    }

    let sign = 0;
    let area2 = 0;
    for (let i = 0; i < 4; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % 4];
      const c = pts[(i + 2) % 4];
      const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
      if (Math.abs(cross) < 1e-6) return false;
      const s = cross > 0 ? 1 : -1;
      if (sign === 0) sign = s;
      else if (sign !== s) return false;

      area2 += a.x * b.y - b.x * a.y;
    }

    const area = Math.abs(area2) * 0.5;
    const threshold = typeof minArea === 'number' ? minArea : 0.04;
    if (area < threshold) return false;

    // Ensure every edge has reasonable length
    for (let i = 0; i < 4; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % 4];
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      if (dist < 0.08) return false;
    }

    return true;
  }

  /**
   * Compute natural rectangular output dimensions from normalized quad corners,
   * capped safely at maxLongEdge (default 2600px).
   */
  function computeOutputDimensions(srcW, srcH, quadNormalized, maxLongEdge) {
    const cap = maxLongEdge || MAX_OUTPUT_LONG_EDGE;
    const q = quadNormalized.map(function (p) {
      const np = normalizePoint(p);
      return { x: np.x * srcW, y: np.y * srcH };
    });

    const topW = Math.hypot(q[1].x - q[0].x, q[1].y - q[0].y);
    const botW = Math.hypot(q[2].x - q[3].x, q[2].y - q[3].y);
    const leftH = Math.hypot(q[3].x - q[0].x, q[3].y - q[0].y);
    const rightH = Math.hypot(q[2].x - q[1].x, q[2].y - q[1].y);

    let outW = Math.max(16, Math.round(Math.max(topW, botW)));
    let outH = Math.max(16, Math.round(Math.max(leftH, rightH)));

    const longEdge = Math.max(outW, outH);
    if (longEdge > cap) {
      const scale = cap / longEdge;
      outW = Math.max(16, Math.round(outW * scale));
      outH = Math.max(16, Math.round(outH * scale));
    }

    return { width: outW, height: outH };
  }

  /**
   * Inverse bilinear-interpolated perspective warp on a raw RGBA Uint8ClampedArray buffer.
   * Works identically in Node.js (tests) and Browser Canvas.
   */
  function warpPerspectiveBuffer(srcData, srcW, srcH, quadNormalized, outputW, outputH) {
    const quad = isValidQuad(quadNormalized, 0.005) ? quadNormalized : getDefaultQuad();
    const dims = (outputW && outputH)
      ? { width: Math.max(1, Math.round(outputW)), height: Math.max(1, Math.round(outputH)) }
      : computeOutputDimensions(srcW, srcH, quad, MAX_OUTPUT_LONG_EDGE);

    const outW = dims.width;
    const outH = dims.height;

    const srcQuadPx = quad.map(function (p) {
      const np = normalizePoint(p);
      return {
        x: np.x * (srcW - 1),
        y: np.y * (srcH - 1)
      };
    });

    const dstRect = [
      { x: 0, y: 0 },
      { x: outW - 1, y: 0 },
      { x: outW - 1, y: outH - 1 },
      { x: 0, y: outH - 1 }
    ];

    // Inverse mapping: destination rectangle pixel -> source image pixel
    const Hinv = computeHomography(dstRect, srcQuadPx);
    const dstData = new Uint8ClampedArray(outW * outH * 4);

    if (!Hinv) {
      // Fallback: fill white
      dstData.fill(255);
      return { data: dstData, width: outW, height: outH };
    }

    const h0 = Hinv[0], h1 = Hinv[1], h2 = Hinv[2];
    const h3 = Hinv[3], h4 = Hinv[4], h5 = Hinv[5];
    const h6 = Hinv[6], h7 = Hinv[7];
    const maxX = srcW - 1;
    const maxY = srcH - 1;

    for (let oy = 0; oy < outH; oy++) {
      let numX = h1 * oy + h2;
      let numY = h4 * oy + h5;
      let den = h7 * oy + 1;
      let outIdx = oy * outW * 4;

      for (let ox = 0; ox < outW; ox++) {
        if (Math.abs(den) < 1e-9) {
          dstData[outIdx] = 255;
          dstData[outIdx + 1] = 255;
          dstData[outIdx + 2] = 255;
          dstData[outIdx + 3] = 255;
        } else {
          const sx = numX / den;
          const sy = numY / den;

          if (sx < -0.5 || sx > maxX + 0.5 || sy < -0.5 || sy > maxY + 0.5) {
            // Outside source bounds -> crisp white paper fill
            dstData[outIdx] = 255;
            dstData[outIdx + 1] = 255;
            dstData[outIdx + 2] = 255;
            dstData[outIdx + 3] = 255;
          } else {
            const cx = sx < 0 ? 0 : sx > maxX ? maxX : sx;
            const cy = sy < 0 ? 0 : sy > maxY ? maxY : sy;

            const x0 = cx | 0;
            const y0 = cy | 0;
            const x1 = x0 < maxX ? x0 + 1 : maxX;
            const y1 = y0 < maxY ? y0 + 1 : maxY;

            const fx = cx - x0;
            const fy = cy - y0;
            const omx = 1 - fx;
            const omy = 1 - fy;

            const w00 = omx * omy;
            const w10 = fx * omy;
            const w01 = omx * fy;
            const w11 = fx * fy;

            const i00 = (y0 * srcW + x0) * 4;
            const i10 = (y0 * srcW + x1) * 4;
            const i01 = (y1 * srcW + x0) * 4;
            const i11 = (y1 * srcW + x1) * 4;

            dstData[outIdx]     = srcData[i00]     * w00 + srcData[i10]     * w10 + srcData[i01]     * w01 + srcData[i11]     * w11 + 0.5;
            dstData[outIdx + 1] = srcData[i00 + 1] * w00 + srcData[i10 + 1] * w10 + srcData[i01 + 1] * w01 + srcData[i11 + 1] * w11 + 0.5;
            dstData[outIdx + 2] = srcData[i00 + 2] * w00 + srcData[i10 + 2] * w10 + srcData[i01 + 2] * w01 + srcData[i11 + 2] * w11 + 0.5;
            dstData[outIdx + 3] = 255;
          }
        }

        numX += h0;
        numY += h3;
        den += h6;
        outIdx += 4;
      }
    }

    return { data: dstData, width: outW, height: outH };
  }

  /**
   * Browser Canvas perspective warp wrapper.
   */
  function warpPerspective(sourceCanvas, quadNormalized, outputW, outputH) {
    const srcW = sourceCanvas.width;
    const srcH = sourceCanvas.height;
    const sctx = sourceCanvas.getContext('2d');
    const srcImg = sctx.getImageData(0, 0, srcW, srcH);

    const warped = warpPerspectiveBuffer(srcImg.data, srcW, srcH, quadNormalized, outputW, outputH);
    const outCanvas = document.createElement('canvas');
    outCanvas.width = warped.width;
    outCanvas.height = warped.height;
    const octx = outCanvas.getContext('2d');
    octx.putImageData(new ImageData(warped.data, warped.width, warped.height), 0, 0);
    return outCanvas;
  }

  /**
   * Rotate a canvas by angleDeg (supports 90° steps and fine angles like -15°..+15°)
   * with crisp white paper fill (#FFFFFF).
   */
  function rotateCanvas(sourceCanvas, angleDeg) {
    const sw = sourceCanvas.width;
    const sh = sourceCanvas.height;
    const normDeg = ((angleDeg % 360) + 360) % 360;

    if (Math.abs(normDeg) < 1e-4 || Math.abs(normDeg - 360) < 1e-4) {
      const copy = document.createElement('canvas');
      copy.width = sw;
      copy.height = sh;
      copy.getContext('2d').drawImage(sourceCanvas, 0, 0);
      return copy;
    }

    const rad = (angleDeg * Math.PI) / 180;
    const absCos = Math.abs(Math.cos(rad));
    const absSin = Math.abs(Math.sin(rad));

    let outW;
    let outH;
    if (Math.abs(normDeg - 90) < 1e-4 || Math.abs(normDeg - 270) < 1e-4) {
      outW = sh;
      outH = sw;
    } else if (Math.abs(normDeg - 180) < 1e-4) {
      outW = sw;
      outH = sh;
    } else {
      outW = Math.ceil(sw * absCos + sh * absSin);
      outH = Math.ceil(sw * absSin + sh * absCos);
      // Cap safely if huge
      const longEdge = Math.max(outW, outH);
      if (longEdge > MAX_OUTPUT_LONG_EDGE) {
        const s = MAX_OUTPUT_LONG_EDGE / longEdge;
        outW = Math.round(outW * s);
        outH = Math.round(outH * s);
      }
    }

    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const ctx = outCanvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, outW, outH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.translate(outW / 2, outH / 2);
    ctx.rotate(rad);
    ctx.drawImage(sourceCanvas, -sw / 2, -sh / 2);
    return outCanvas;
  }

  /**
   * Fast downsampled luminance + Sobel gradient + bright-paper convex-extremal heuristic
   * to detect the 4 corners [TL, TR, BR, BL] of a bright sheet on a darker desk.
   * Always falls back to a safe inset quad [0.04..0.96] if the paper already fills the frame
   * or if detection is ambiguous, so it NEVER returns a degenerate quad.
   */
  function detectPaperQuadFromBuffer(srcData, srcW, srcH) {
    const fallback = getDefaultQuad();
    if (!srcData || srcW < 16 || srcH < 16) return fallback;

    const maxDim = 220;
    const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
    const dw = Math.max(16, Math.round(srcW * scale));
    const dh = Math.max(16, Math.round(srcH * scale));

    const luma = new Float32Array(dw * dh);
    const stepX = srcW / dw;
    const stepY = srcH / dh;

    for (let y = 0; y < dh; y++) {
      const sy = Math.min(srcH - 1, Math.floor((y + 0.5) * stepY));
      for (let x = 0; x < dw; x++) {
        const sx = Math.min(srcW - 1, Math.floor((x + 0.5) * stepX));
        const idx = (sy * srcW + sx) * 4;
        luma[y * dw + x] = 0.299 * srcData[idx] + 0.587 * srcData[idx + 1] + 0.114 * srcData[idx + 2];
      }
    }

    // Measure border ring vs center brightness to check if there is a darker desk surrounding the sheet
    const borderMarginX = Math.max(2, Math.floor(dw * 0.04));
    const borderMarginY = Math.max(2, Math.floor(dh * 0.04));
    let borderSum = 0;
    let borderCount = 0;
    let centerSum = 0;
    let centerCount = 0;

    const cx0 = Math.floor(dw * 0.25);
    const cx1 = Math.ceil(dw * 0.75);
    const cy0 = Math.floor(dh * 0.25);
    const cy1 = Math.ceil(dh * 0.75);

    for (let y = 0; y < dh; y++) {
      const isBorderY = y < borderMarginY || y >= dh - borderMarginY;
      const isCenterY = y >= cy0 && y < cy1;
      for (let x = 0; x < dw; x++) {
        const v = luma[y * dw + x];
        const isBorderX = x < borderMarginX || x >= dw - borderMarginX;
        if (isBorderX || isBorderY) {
          borderSum += v;
          borderCount++;
        } else if (isCenterY && x >= cx0 && x < cx1) {
          centerSum += v;
          centerCount++;
        }
      }
    }

    const borderMean = borderSum / Math.max(1, borderCount);
    const centerMean = centerSum / Math.max(1, centerCount);

    // If the photo already fills the frame (border is nearly as bright as center), use safe inset
    if (centerMean - borderMean < 20) {
      return fallback;
    }

    // Compute adaptive brightness threshold + Sobel gradient support
    const threshold = clamp(borderMean + (centerMean - borderMean) * 0.45, 70, 215);
    const mask = new Uint8Array(dw * dh);
    for (let i = 0; i < dw * dh; i++) {
      mask[i] = luma[i] >= threshold ? 1 : 0;
    }

    // 3x3 morphological cleanup (keep pixels with >= 5 bright neighbors to remove desk noise)
    const clean = new Uint8Array(dw * dh);
    let paperCount = 0;
    for (let y = 1; y < dh - 1; y++) {
      const row = y * dw;
      for (let x = 1; x < dw - 1; x++) {
        const i = row + x;
        if (!mask[i]) continue;
        const n =
          mask[i - dw - 1] + mask[i - dw] + mask[i - dw + 1] +
          mask[i - 1]      + mask[i]      + mask[i + 1] +
          mask[i + dw - 1] + mask[i + dw] + mask[i + dw + 1];
        if (n >= 5) {
          clean[i] = 1;
          paperCount++;
        }
      }
    }

    const areaRatio = paperCount / (dw * dh);
    if (areaRatio < 0.14 || areaRatio > 0.96) {
      return fallback;
    }

    // Find extremal paper boundary points (also verified by local Sobel edge or boundary transition)
    let minSum = Infinity, tl = null;
    let maxDiff = -Infinity, tr = null;
    let maxSum = -Infinity, br = null;
    let minDiff = Infinity, bl = null;

    for (let y = 1; y < dh - 1; y++) {
      const row = y * dw;
      for (let x = 1; x < dw - 1; x++) {
        const i = row + x;
        if (!clean[i]) continue;

        // Only consider boundary pixels of the bright paper region
        const isBoundary =
          !clean[i - 1] || !clean[i + 1] || !clean[i - dw] || !clean[i + dw];
        if (!isBoundary) continue;

        // Sobel gradient check for crisp paper-desk boundary
        const gx =
          -luma[i - dw - 1] + luma[i - dw + 1] -
          2 * luma[i - 1]   + 2 * luma[i + 1] -
          luma[i + dw - 1]  + luma[i + dw + 1];
        const gy =
          -luma[i - dw - 1] - 2 * luma[i - dw] - luma[i - dw + 1] +
          luma[i + dw - 1]  + 2 * luma[i + dw] + luma[i + dw + 1];
        const grad = Math.abs(gx) + Math.abs(gy);
        if (grad < 28) continue;

        const sum = x + y;
        const diff = x - y;
        if (sum < minSum) { minSum = sum; tl = { x, y }; }
        if (diff > maxDiff) { maxDiff = diff; tr = { x, y }; }
        if (sum > maxSum) { maxSum = sum; br = { x, y }; }
        if (diff < minDiff) { minDiff = diff; bl = { x, y }; }
      }
    }

    if (!tl || !tr || !br || !bl) {
      return fallback;
    }

    const quad = [
      { x: clamp(tl.x / (dw - 1), 0.01, 0.99), y: clamp(tl.y / (dh - 1), 0.01, 0.99) },
      { x: clamp(tr.x / (dw - 1), 0.01, 0.99), y: clamp(tr.y / (dh - 1), 0.01, 0.99) },
      { x: clamp(br.x / (dw - 1), 0.01, 0.99), y: clamp(br.y / (dh - 1), 0.01, 0.99) },
      { x: clamp(bl.x / (dw - 1), 0.01, 0.99), y: clamp(bl.y / (dh - 1), 0.01, 0.99) }
    ];

    if (!isValidQuad(quad, 0.15)) {
      return fallback;
    }

    return quad;
  }

  /**
   * Browser Canvas wrapper for auto-detecting the 4 paper corners.
   */
  function detectPaperQuad(sourceCanvas) {
    const sw = sourceCanvas.width;
    const sh = sourceCanvas.height;
    const ctx = sourceCanvas.getContext('2d');
    const img = ctx.getImageData(0, 0, sw, sh);
    return detectPaperQuadFromBuffer(img.data, sw, sh);
  }

  return {
    MAX_OUTPUT_LONG_EDGE,
    getDefaultQuad,
    computeHomography,
    applyHomography,
    isValidQuad,
    computeOutputDimensions,
    warpPerspectiveBuffer,
    warpPerspective,
    rotateCanvas,
    detectPaperQuadFromBuffer,
    detectPaperQuad
  };
});

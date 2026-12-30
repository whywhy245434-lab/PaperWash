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
      { x: 0.04, y: 0.04 }, // 0: TL
      { x: 0.96, y: 0.04 }, // 1: TR
      { x: 0.96, y: 0.96 }, // 2: BR
      { x: 0.04, y: 0.96 }  // 3: BL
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
   * Build default 8-point curved boundary model [TL, TR, BR, BL, TM, RM, BM, LM]
   * from a 4-point quad [TL, TR, BR, BL].
   */
  function makeDefaultPoints8(quad4) {
    const q = (quad4 && quad4.length === 4)
      ? quad4.map(normalizePoint)
      : getDefaultQuad();
    const tl = q[0];
    const tr = q[1];
    const br = q[2];
    const bl = q[3];
    return [
      { x: tl.x, y: tl.y },                               // 0: TL
      { x: tr.x, y: tr.y },                               // 1: TR
      { x: br.x, y: br.y },                               // 2: BR
      { x: bl.x, y: bl.y },                               // 3: BL
      { x: (tl.x + tr.x) * 0.5, y: (tl.y + tr.y) * 0.5 }, // 4: TM
      { x: (tr.x + br.x) * 0.5, y: (tr.y + br.y) * 0.5 }, // 5: RM
      { x: (bl.x + br.x) * 0.5, y: (bl.y + br.y) * 0.5 }, // 6: BM
      { x: (tl.x + bl.x) * 0.5, y: (tl.y + bl.y) * 0.5 }  // 7: LM
    ];
  }

  /**
   * Normalize either an 8-element array [TL, TR, BR, BL, TM, RM, BM, LM]
   * or an object { TL, TR, BR, BL, TM, RM, BM, LM } into a clean 8-element array.
   */
  function normalizePoints8(points8) {
    if (!points8) return makeDefaultPoints8(getDefaultQuad());
    if (Array.isArray(points8)) {
      if (points8.length === 8) {
        return points8.map(normalizePoint);
      }
      if (points8.length === 4) {
        return makeDefaultPoints8(points8);
      }
      return makeDefaultPoints8(getDefaultQuad());
    }
    if (typeof points8 === 'object' && points8.TL && points8.TR && points8.BR && points8.BL) {
      const tl = normalizePoint(points8.TL);
      const tr = normalizePoint(points8.TR);
      const br = normalizePoint(points8.BR);
      const bl = normalizePoint(points8.BL);
      const tm = points8.TM ? normalizePoint(points8.TM) : { x: (tl.x + tr.x) * 0.5, y: (tl.y + tr.y) * 0.5 };
      const rm = points8.RM ? normalizePoint(points8.RM) : { x: (tr.x + br.x) * 0.5, y: (tr.y + br.y) * 0.5 };
      const bm = points8.BM ? normalizePoint(points8.BM) : { x: (bl.x + br.x) * 0.5, y: (bl.y + br.y) * 0.5 };
      const lm = points8.LM ? normalizePoint(points8.LM) : { x: (tl.x + bl.x) * 0.5, y: (tl.y + bl.y) * 0.5 };
      return [tl, tr, br, bl, tm, rm, bm, lm];
    }
    return makeDefaultPoints8(getDefaultQuad());
  }

  /**
   * Compute quadratic Bezier control point C so that B(0.5) passes directly through mid:
   * B(t) = (1-t)^2 * P0 + 2(1-t)t * C + t^2 * P1  =>  C = 2*M - 0.5*(P0 + P1)
   */
  function bezierControlFromMid(p0, mid, p1) {
    return {
      x: 2 * mid.x - 0.5 * (p0.x + p1.x),
      y: 2 * mid.y - 0.5 * (p0.y + p1.y)
    };
  }

  /**
   * Evaluate quadratic Bezier curve at parameter t in [0, 1].
   */
  function evalQuadBezier(p0, c, p1, t) {
    const omt = 1 - t;
    const w0 = omt * omt;
    const w1 = 2 * omt * t;
    const w2 = t * t;
    return {
      x: w0 * p0.x + w1 * c.x + w2 * p1.x,
      y: w0 * p0.y + w1 * c.y + w2 * p1.y
    };
  }

  /**
   * Evaluate exact Bilinearly Blended Coons Patch P(u, v) for (u, v) in [0, 1]^2.
   *
   * P(u, v) = (1-v)*Top(u) + v*Bottom(u) + (1-u)*Left(v) + u*Right(v)
   *         - [(1-u)(1-v)*TL + u(1-v)*TR + u*v*BR + (1-u)*v*BL]
   */
  function evalCoonsPatch(points8, u, v) {
    const pts = normalizePoints8(points8);
    const TL = pts[0], TR = pts[1], BR = pts[2], BL = pts[3];
    const TM = pts[4], RM = pts[5], BM = pts[6], LM = pts[7];

    const cTop = bezierControlFromMid(TL, TM, TR);
    const cBot = bezierControlFromMid(BL, BM, BR);
    const cLeft = bezierControlFromMid(TL, LM, BL);
    const cRight = bezierControlFromMid(TR, RM, BR);

    const top = evalQuadBezier(TL, cTop, TR, u);
    const bot = evalQuadBezier(BL, cBot, BR, u);
    const left = evalQuadBezier(TL, cLeft, BL, v);
    const right = evalQuadBezier(TR, cRight, BR, v);

    const omu = 1 - u;
    const omv = 1 - v;

    const bilinX = omu * omv * TL.x + u * omv * TR.x + u * v * BR.x + omu * v * BL.x;
    const bilinY = omu * omv * TL.y + u * omv * TR.y + u * v * BR.y + omu * v * BL.y;

    return {
      x: omv * top.x + v * bot.x + omu * left.x + u * right.x - bilinX,
      y: omv * top.y + v * bot.y + omu * left.y + u * right.y - bilinY
    };
  }

  /**
   * Solve an 8x8 linear system A * x = b using Gaussian elimination with partial pivoting.
   */
  function solveLinearSystem8(A, b) {
    const n = 8;
    const M = new Float64Array(n * (n + 1));
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        M[r * 9 + c] = A[r * n + c];
      }
      M[r * 9 + n] = b[r];
    }

    for (let col = 0; col < n; col++) {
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
    if (!quad || quad.length < 4) return false;
    const pts = quad.slice(0, 4).map(normalizePoint);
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

    for (let i = 0; i < 4; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % 4];
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      if (dist < 0.08) return false;
    }

    return true;
  }

  /**
   * Compute natural rectangular output dimensions from normalized quad corners.
   */
  function computeOutputDimensions(srcW, srcH, quadNormalized, maxLongEdge) {
    const cap = maxLongEdge || MAX_OUTPUT_LONG_EDGE;
    const q = quadNormalized.slice(0, 4).map(function (p) {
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
   * Estimate quadratic Bezier curve arc length in pixels via 16-segment chord sum.
   */
  function approxBezierLength(p0, c, p1) {
    const steps = 16;
    let len = 0;
    let prev = p0;
    for (let i = 1; i <= steps; i++) {
      const cur = evalQuadBezier(p0, c, p1, i / steps);
      len += Math.hypot(cur.x - prev.x, cur.y - prev.y);
      prev = cur;
    }
    return len;
  }

  /**
   * Compute natural rectangular output dimensions for an 8-point curved Coons surface
   * using Bezier edge arc lengths, capped safely at maxLongEdge.
   */
  function computeCurvedOutputDimensions(srcW, srcH, points8, maxLongEdge) {
    const cap = maxLongEdge || MAX_OUTPUT_LONG_EDGE;
    const pts = normalizePoints8(points8).map(function (p) {
      return { x: p.x * (srcW - 1), y: p.y * (srcH - 1) };
    });

    const TL = pts[0], TR = pts[1], BR = pts[2], BL = pts[3];
    const TM = pts[4], RM = pts[5], BM = pts[6], LM = pts[7];

    const topW = approxBezierLength(TL, bezierControlFromMid(TL, TM, TR), TR);
    const botW = approxBezierLength(BL, bezierControlFromMid(BL, BM, BR), BR);
    const leftH = approxBezierLength(TL, bezierControlFromMid(TL, LM, BL), BL);
    const rightH = approxBezierLength(TR, bezierControlFromMid(TR, RM, BR), BR);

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
   */
  function warpPerspectiveBuffer(srcData, srcW, srcH, quadNormalized, outputW, outputH) {
    const quad = isValidQuad(quadNormalized, 0.005) ? quadNormalized.slice(0, 4) : getDefaultQuad();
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

    const Hinv = computeHomography(dstRect, srcQuadPx);
    const dstData = new Uint8ClampedArray(outW * outH * 4);

    if (!Hinv) {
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

          if (sx < -1e-4 || sx > maxX + 1e-4 || sy < -1e-4 || sy > maxY + 1e-4) {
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
   * Browser Canvas perspective warp wrapper (4-corner homography).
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
   * High-speed Coons Patch curved surface unwarping on a raw RGBA Uint8ClampedArray buffer.
   * Flattens arched/curved/folded exam pages defined by 8 normalized boundary points
   * [TL, TR, BR, BL, TM, RM, BM, LM] into a razor-flat rectangular sheet via bilinear sampling.
   */
  function warpCurvedSurfaceBuffer(srcData, srcW, srcH, points8, outputW, outputH) {
    const normPts = normalizePoints8(points8);
    const validPts = isValidQuad(normPts.slice(0, 4), 0.005)
      ? normPts
      : makeDefaultPoints8(getDefaultQuad());

    const dims = (outputW && outputH)
      ? { width: Math.max(1, Math.round(outputW)), height: Math.max(1, Math.round(outputH)) }
      : computeCurvedOutputDimensions(srcW, srcH, validPts, MAX_OUTPUT_LONG_EDGE);

    const outW = dims.width;
    const outH = dims.height;
    const maxX = srcW - 1;
    const maxY = srcH - 1;

    const px = validPts.map(function (p) {
      return { x: p.x * maxX, y: p.y * maxY };
    });

    const TL = px[0], TR = px[1], BR = px[2], BL = px[3];
    const TM = px[4], RM = px[5], BM = px[6], LM = px[7];

    const cTop = bezierControlFromMid(TL, TM, TR);
    const cBot = bezierControlFromMid(BL, BM, BR);
    const cLeft = bezierControlFromMid(TL, LM, BL);
    const cRight = bezierControlFromMid(TR, RM, BR);

    // Precompute 1D Bezier edge LUTs for fast O(1)-per-pixel Coons evaluation
    const topX = new Float64Array(outW);
    const topY = new Float64Array(outW);
    const botX = new Float64Array(outW);
    const botY = new Float64Array(outW);
    const uArr = new Float64Array(outW);
    const denomU = outW > 1 ? outW - 1 : 1;

    for (let ox = 0; ox < outW; ox++) {
      const u = ox / denomU;
      uArr[ox] = u;
      const omu = 1 - u;
      const w0 = omu * omu;
      const w1 = 2 * omu * u;
      const w2 = u * u;
      topX[ox] = w0 * TL.x + w1 * cTop.x + w2 * TR.x;
      topY[ox] = w0 * TL.y + w1 * cTop.y + w2 * TR.y;
      botX[ox] = w0 * BL.x + w1 * cBot.x + w2 * BR.x;
      botY[ox] = w0 * BL.y + w1 * cBot.y + w2 * BR.y;
    }

    const leftX = new Float64Array(outH);
    const leftY = new Float64Array(outH);
    const rightX = new Float64Array(outH);
    const rightY = new Float64Array(outH);
    const denomV = outH > 1 ? outH - 1 : 1;

    for (let oy = 0; oy < outH; oy++) {
      const v = oy / denomV;
      const omv = 1 - v;
      const w0 = omv * omv;
      const w1 = 2 * omv * v;
      const w2 = v * v;
      leftX[oy] = w0 * TL.x + w1 * cLeft.x + w2 * BL.x;
      leftY[oy] = w0 * TL.y + w1 * cLeft.y + w2 * BL.y;
      rightX[oy] = w0 * TR.x + w1 * cRight.x + w2 * BR.x;
      rightY[oy] = w0 * TR.y + w1 * cRight.y + w2 * BR.y;
    }

    const dstData = new Uint8ClampedArray(outW * outH * 4);

    for (let oy = 0; oy < outH; oy++) {
      const v = oy / denomV;
      const omv = 1 - v;

      // Algebraic hoisting:
      // P(u,v) = (1-v)*Top(u) + v*Bot(u) + (1-u)*(Left(v) - ((1-v)*TL + v*BL)) + u*(Right(v) - ((1-v)*TR + v*BR))
      const dlx = leftX[oy] - (omv * TL.x + v * BL.x);
      const dly = leftY[oy] - (omv * TL.y + v * BL.y);
      const drx = rightX[oy] - (omv * TR.x + v * BR.x);
      const dry = rightY[oy] - (omv * TR.y + v * BR.y);

      let outIdx = oy * outW * 4;

      for (let ox = 0; ox < outW; ox++) {
        const u = uArr[ox];
        const omu = 1 - u;

        const sx = omv * topX[ox] + v * botX[ox] + omu * dlx + u * drx;
        const sy = omv * topY[ox] + v * botY[ox] + omu * dly + u * dry;

        if (sx < -1e-4 || sx > maxX + 1e-4 || sy < -1e-4 || sy > maxY + 1e-4) {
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

        outIdx += 4;
      }
    }

    return { data: dstData, width: outW, height: outH };
  }

  /**
   * Browser Canvas Coons Patch curved surface dewarp wrapper.
   */
  function warpCurvedSurface(sourceCanvas, points8, outputW, outputH) {
    const srcW = sourceCanvas.width;
    const srcH = sourceCanvas.height;
    const sctx = sourceCanvas.getContext('2d');
    const srcImg = sctx.getImageData(0, 0, srcW, srcH);

    const warped = warpCurvedSurfaceBuffer(srcImg.data, srcW, srcH, points8, outputW, outputH);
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
   * Compute Otsu's optimal global luminance threshold on a Float32Array(0..255).
   */
  function computeOtsuThreshold(luma) {
    const hist = new Uint32Array(256);
    const total = luma.length;
    for (let i = 0; i < total; i++) {
      const bin = clamp(Math.round(luma[i]), 0, 255);
      hist[bin]++;
    }

    let sumAll = 0;
    for (let t = 0; t < 256; t++) sumAll += t * hist[t];

    let sumB = 0;
    let wB = 0;
    let maxVar = -1;
    let bestT = 128;

    for (let t = 0; t < 256; t++) {
      wB += hist[t];
      if (wB === 0) continue;
      const wF = total - wB;
      if (wF === 0) break;

      sumB += t * hist[t];
      const mB = sumB / wB;
      const mF = (sumAll - sumB) / wF;
      const diff = mB - mF;
      const betweenVar = wB * wF * diff * diff;
      if (betweenVar > maxVar) {
        maxVar = betweenVar;
        bestT = t;
      }
    }
    return bestT;
  }

  /**
   * Andrew's monotone chain 2D convex hull on an array of { x, y } points.
   */
  function convexHull(points) {
    if (points.length <= 3) return points.slice();
    const pts = points.slice().sort(function (a, b) {
      return a.x === b.x ? a.y - b.y : a.x - b.x;
    });

    function cross(o, a, b) {
      return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    }

    const lower = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
        lower.pop();
      }
      lower.push(p);
    }

    const upper = [];
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i];
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
        upper.pop();
      }
      upper.push(p);
    }

    lower.pop();
    upper.pop();
    return lower.concat(upper);
  }

  /**
   * Compute exact median of a 0..255 uint8 histogram.
   */
  function medianFromHist256(hist, count) {
    if (count <= 0) return 0;
    const half = count >> 1;
    let acc = 0;
    for (let i = 0; i < 256; i++) {
      acc += hist[i];
      if (acc > half) return i;
    }
    return 255;
  }

  /**
   * Twice the area of triangle (a, b, c).
   */
  function triArea2(a, b, c) {
    return Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  }

  /**
   * Find the exact 4 convex-hull vertices forming the maximum-area quadrilateral
   * in O(m^2) using monotone two-pointer rotating maximization.
   */
  function maxAreaQuadFromHull(hull) {
    const m = hull.length;
    if (m < 4) return null;
    if (m === 4) return hull.slice();

    let bestArea = -1;
    let bestQuad = null;

    for (let i = 0; i < m - 3; i++) {
      let j = i + 1;
      let l = i + 3;
      for (let k = i + 2; k < m - 1; k++) {
        if (j <= i) j = i + 1;
        while (j + 1 < k && triArea2(hull[i], hull[j + 1], hull[k]) >= triArea2(hull[i], hull[j], hull[k])) {
          j++;
        }
        if (l <= k) l = k + 1;
        while (l + 1 < m && triArea2(hull[k], hull[l + 1], hull[i]) >= triArea2(hull[k], hull[l], hull[i])) {
          l++;
        }
        const area = triArea2(hull[i], hull[j], hull[k]) + triArea2(hull[k], hull[l], hull[i]);
        if (area > bestArea) {
          bestArea = area;
          bestQuad = [hull[i], hull[j], hull[k], hull[l]];
        }
      }
    }
    return bestQuad;
  }

  /**
   * Order 4 vertices clockwise in screen coordinates (y-down) starting from Top-Left [TL, TR, BR, BL].
   */
  function orderQuadClockwiseTL(pts, dw, dh) {
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < 4; i++) {
      cx += pts[i].x;
      cy += pts[i].y;
    }
    cx *= 0.25;
    cy *= 0.25;

    // Sort by polar angle ascending (in y-down screen coords, atan2 increases clockwise)
    const sorted = pts.slice().sort(function (a, b) {
      return Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx);
    });

    // Verify clockwise orientation (signed shoelace area > 0 in y-down coords)
    let area2 = 0;
    for (let i = 0; i < 4; i++) {
      const a = sorted[i];
      const b = sorted[(i + 1) % 4];
      area2 += a.x * b.y - b.x * a.y;
    }
    if (area2 < 0) {
      sorted.reverse();
    }

    // Rotate cyclic array so index 0 is the Top-Left corner (smallest normalized x + y)
    const invW = 1 / Math.max(1, dw - 1);
    const invH = 1 / Math.max(1, dh - 1);
    let tlIdx = 0;
    let minSum = Infinity;
    for (let i = 0; i < 4; i++) {
      const s = sorted[i].x * invW + sorted[i].y * invH;
      if (s < minSum) {
        minSum = s;
        tlIdx = i;
      }
    }

    return [
      sorted[tlIdx],
      sorted[(tlIdx + 1) % 4],
      sorted[(tlIdx + 2) % 4],
      sorted[(tlIdx + 3) % 4]
    ];
  }

  /**
   * Snap an edge midpoint along its outward perpendicular normal to the segmented paper mask boundary,
   * auto-fitting curved/arched paper edges (using median of 3 parallel rays for smoothness).
   */
  function snapEdgeMidpointToMask(p0, p1, compMask, dw, dh) {
    const ex = p1.x - p0.x;
    const ey = p1.y - p0.y;
    const len = Math.hypot(ex, ey);
    if (len < 6) {
      return { x: (p0.x + p1.x) * 0.5, y: (p0.y + p1.y) * 0.5 };
    }

    // Outward unit normal for clockwise polygon in y-down screen coords: (ey/len, -ex/len)
    const nx = ey / len;
    const ny = -ex / len;
    const maxSearch = Math.min(len * 0.24, Math.max(dw, dh) * 0.16);
    const fracs = [0.45, 0.50, 0.55];
    const offsets = [];

    for (let fi = 0; fi < fracs.length; fi++) {
      const f = fracs[fi];
      const bx = p0.x + ex * f;
      const by = p0.y + ey * f;
      let foundT = 0;
      let hits = 0;

      // Walk inward from outside (+maxSearch) toward inside (-maxSearch) to locate outer paper edge
      for (let t = Math.round(maxSearch); t >= -Math.round(maxSearch); t--) {
        const sx = Math.round(bx + nx * t);
        const sy = Math.round(by + ny * t);
        if (sx < 0 || sx >= dw || sy < 0 || sy >= dh) {
          hits = 0;
          continue;
        }
        if (compMask[sy * dw + sx]) {
          hits++;
          if (hits >= 2) {
            foundT = t + 1;
            break;
          }
        } else {
          hits = 0;
        }
      }
      offsets.push(foundT);
    }

    offsets.sort(function (a, b) { return a - b; });
    const bestT = clamp(offsets[1], -maxSearch, maxSearch);
    const mx = (p0.x + p1.x) * 0.5 + nx * bestT;
    const my = (p0.y + p1.y) * 0.5 + ny * bestT;
    return {
      x: clamp(mx / (dw - 1), 0.005, 0.995),
      y: clamp(my / (dh - 1), 0.005, 0.995)
    };
  }

  /**
   * Background-Color-Distance + Chroma + Largest-Component + Max-Area Convex-Hull Quad detector.
   * Returns { points8: Array<{x,y}>(8), detected: boolean } where points8 = [TL, TR, BR, BL, TM, RM, BM, LM].
   */
  function detectPaperQuadFromBuffer(srcData, srcW, srcH) {
    const fallbackPoints8 = makeDefaultPoints8(getDefaultQuad());
    if (!srcData || srcW < 16 || srcH < 16) {
      return { points8: fallbackPoints8, detected: false };
    }

    // 1. Downsample to ~220px on the long edge, keeping RGB
    const maxDim = 220;
    const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
    const dw = Math.max(16, Math.round(srcW * scale));
    const dh = Math.max(16, Math.round(srcH * scale));
    const nPix = dw * dh;

    const rArr = new Uint8Array(nPix);
    const gArr = new Uint8Array(nPix);
    const bArr = new Uint8Array(nPix);
    const stepX = srcW / dw;
    const stepY = srcH / dh;

    for (let y = 0; y < dh; y++) {
      const sy = Math.min(srcH - 1, Math.floor((y + 0.5) * stepY));
      const row = y * dw;
      for (let x = 0; x < dw; x++) {
        const sx = Math.min(srcW - 1, Math.floor((x + 0.5) * stepX));
        const idx = (sy * srcW + sx) * 4;
        const p = row + x;
        rArr[p] = srcData[idx];
        gArr[p] = srcData[idx + 1];
        bArr[p] = srcData[idx + 2];
      }
    }

    // 2. Sample outer 3% border ring to estimate desk/background color via median (bgR, bgG, bgB)
    const bx = Math.max(2, Math.floor(dw * 0.03));
    const by = Math.max(2, Math.floor(dh * 0.03));
    const histR = new Uint32Array(256);
    const histG = new Uint32Array(256);
    const histB = new Uint32Array(256);
    let borderCount = 0;

    for (let y = 0; y < dh; y++) {
      const isBY = y < by || y >= dh - by;
      const row = y * dw;
      for (let x = 0; x < dw; x++) {
        if (isBY || x < bx || x >= dw - bx) {
          const p = row + x;
          histR[rArr[p]]++;
          histG[gArr[p]]++;
          histB[bArr[p]]++;
          borderCount++;
        }
      }
    }

    const bgR = medianFromHist256(histR, borderCount);
    const bgG = medianFromHist256(histG, borderCount);
    const bgB = medianFromHist256(histB, borderCount);
    const bgLuma = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;
    const bgSat = Math.max(bgR, bgG, bgB) - Math.min(bgR, bgG, bgB);

    // 3. Foreground paper score map: RGB distance from border desk color + brightness/neutrality bonus
    const scoreMap = new Float32Array(nPix);
    let maxScore = 0;

    for (let i = 0; i < nPix; i++) {
      const r = rArr[i];
      const g = gArr[i];
      const b = bArr[i];
      const dr = r - bgR;
      const dg = g - bgG;
      const db = b - bgB;
      const distBg = Math.sqrt(dr * dr + dg * dg + db * db);

      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      const lumaGain = luma - bgLuma;
      const satDrop = bgSat - sat;

      let rawScore = 0;
      if (lumaGain >= -18 || satDrop >= 16) {
        const bonus = (lumaGain > 0 ? lumaGain * 0.45 : 0) + (satDrop > 0 ? satDrop * 0.85 : 0);
        rawScore = (distBg + bonus) * 1.45;
      }

      const s = rawScore > 255 ? 255 : rawScore;
      scoreMap[i] = s;
      if (s > maxScore) maxScore = s;
    }

    // If there is virtually no separation from the border background, the paper fills the frame
    if (maxScore < 42) {
      return { points8: fallbackPoints8, detected: false };
    }

    const otsuT = computeOtsuThreshold(scoreMap);
    const threshold = Math.max(36, otsuT);

    // Verify meaningful foreground/background score contrast
    let fgSum = 0, fgCnt = 0, bgSum = 0, bgCnt = 0;
    const mask = new Uint8Array(nPix);
    for (let i = 0; i < nPix; i++) {
      const v = scoreMap[i];
      if (v >= threshold) {
        mask[i] = 1;
        fgSum += v;
        fgCnt++;
      } else {
        bgSum += v;
        bgCnt++;
      }
    }

    if (fgCnt < nPix * 0.10 || bgCnt < nPix * 0.04) {
      return { points8: fallbackPoints8, detected: false };
    }
    const meanFg = fgSum / fgCnt;
    const meanBg = bgSum / bgCnt;
    if (meanFg - meanBg < 32) {
      return { points8: fallbackPoints8, detected: false };
    }

    // 4. 1 pass of 3x3 morphological closing (dilate then erode) to seal printed text/ink holes
    const dilated = new Uint8Array(nPix);
    for (let y = 0; y < dh; y++) {
      const y0 = y > 0 ? y - 1 : 0;
      const y1 = y < dh - 1 ? y + 1 : dh - 1;
      for (let x = 0; x < dw; x++) {
        const x0 = x > 0 ? x - 1 : 0;
        const x1 = x < dw - 1 ? x + 1 : dw - 1;
        let anyOn = 0;
        for (let yy = y0; yy <= y1 && !anyOn; yy++) {
          const rOff = yy * dw;
          for (let xx = x0; xx <= x1; xx++) {
            if (mask[rOff + xx]) { anyOn = 1; break; }
          }
        }
        dilated[y * dw + x] = anyOn;
      }
    }

    const closed = new Uint8Array(nPix);
    for (let y = 0; y < dh; y++) {
      const y0 = y > 0 ? y - 1 : 0;
      const y1 = y < dh - 1 ? y + 1 : dh - 1;
      for (let x = 0; x < dw; x++) {
        const x0 = x > 0 ? x - 1 : 0;
        const x1 = x < dw - 1 ? x + 1 : dw - 1;
        let allOn = 1;
        for (let yy = y0; yy <= y1 && allOn; yy++) {
          const rOff = yy * dw;
          for (let xx = x0; xx <= x1; xx++) {
            if (!dilated[rOff + xx]) { allOn = 0; break; }
          }
        }
        closed[y * dw + x] = allOn;
      }
    }

    // 5. Connected-component labeling (BFS): largest component touching the center region
    const cx0 = Math.floor(dw * 0.25);
    const cx1 = Math.ceil(dw * 0.75);
    const cy0 = Math.floor(dh * 0.25);
    const cy1 = Math.ceil(dh * 0.75);

    const visited = new Uint8Array(nPix);
    const queue = new Int32Array(nPix);
    let bestComp = null;
    let bestSize = 0;

    for (let start = 0; start < nPix; start++) {
      if (!closed[start] || visited[start]) continue;

      let head = 0;
      let tail = 0;
      let touchesCenter = false;
      queue[tail++] = start;
      visited[start] = 1;

      while (head < tail) {
        const cur = queue[head++];
        const cx = cur % dw;
        const cy = (cur - cx) / dw;
        if (!touchesCenter && cx >= cx0 && cx < cx1 && cy >= cy0 && cy < cy1) {
          touchesCenter = true;
        }

        if (cx > 0) {
          const left = cur - 1;
          if (closed[left] && !visited[left]) { visited[left] = 1; queue[tail++] = left; }
        }
        if (cx < dw - 1) {
          const right = cur + 1;
          if (closed[right] && !visited[right]) { visited[right] = 1; queue[tail++] = right; }
        }
        if (cy > 0) {
          const up = cur - dw;
          if (closed[up] && !visited[up]) { visited[up] = 1; queue[tail++] = up; }
        }
        if (cy < dh - 1) {
          const down = cur + dw;
          if (closed[down] && !visited[down]) { visited[down] = 1; queue[tail++] = down; }
        }
      }

      if (touchesCenter && tail > bestSize) {
        bestSize = tail;
        bestComp = queue.slice(0, tail);
      }
    }

    const areaRatio = bestSize / nPix;
    if (!bestComp || areaRatio < 0.12 || areaRatio > 0.94) {
      return { points8: fallbackPoints8, detected: false };
    }

    // Extract boundary pixels of the largest center-touching paper component
    const compMask = new Uint8Array(nPix);
    for (let k = 0; k < bestComp.length; k++) {
      compMask[bestComp[k]] = 1;
    }

    // Guard against full-frame papers with a heavy diagonal shadow (where un-shadowed half looks
    // brighter than the shadowed border): a framed sheet on a desk leaves >= 3 image-frame corners
    // on the desk AND covers < 40% of the outer 1px image perimeter.
    const cPatchW = Math.max(3, Math.floor(dw * 0.04));
    const cPatchH = Math.max(3, Math.floor(dh * 0.04));
    function cornerFgRatio(x0, y0) {
      let fg = 0, tot = 0;
      for (let y = y0; y < Math.min(dh, y0 + cPatchH); y++) {
        for (let x = x0; x < Math.min(dw, x0 + cPatchW); x++) {
          fg += compMask[y * dw + x];
          tot++;
        }
      }
      return fg / Math.max(1, tot);
    }
    const cornerRatios = [
      cornerFgRatio(0, 0),
      cornerFgRatio(dw - cPatchW, 0),
      cornerFgRatio(dw - cPatchW, dh - cPatchH),
      cornerFgRatio(0, dh - cPatchH)
    ];
    let bgCorners = 0;
    for (let i = 0; i < 4; i++) {
      if (cornerRatios[i] < 0.35) bgCorners++;
    }
    if (bgCorners < 3) {
      return { points8: fallbackPoints8, detected: false };
    }

    let perimFg = 0;
    const perimTotal = 2 * dw + 2 * dh - 4;
    for (let x = 0; x < dw; x++) {
      perimFg += compMask[x] + compMask[(dh - 1) * dw + x];
    }
    for (let y = 1; y < dh - 1; y++) {
      perimFg += compMask[y * dw] + compMask[y * dw + (dw - 1)];
    }
    if (perimFg / Math.max(1, perimTotal) > 0.40) {
      return { points8: fallbackPoints8, detected: false };
    }

    const boundaryPts = [];
    for (let k = 0; k < bestComp.length; k++) {
      const idx = bestComp[k];
      const x = idx % dw;
      const y = (idx - x) / dw;
      if (
        x === 0 || x === dw - 1 || y === 0 || y === dh - 1 ||
        !compMask[idx - 1] || !compMask[idx + 1] || !compMask[idx - dw] || !compMask[idx + dw]
      ) {
        boundaryPts.push({ x, y });
      }
    }

    if (boundaryPts.length < 8) {
      return { points8: fallbackPoints8, detected: false };
    }

    // 6. Convex hull (Andrew's monotone chain) + exact maximum-area inscribed quadrilateral
    const hull = convexHull(boundaryPts);
    const rawQuadPx = maxAreaQuadFromHull(hull);
    if (!rawQuadPx) {
      return { points8: fallbackPoints8, detected: false };
    }

    const orderedPx = orderQuadClockwiseTL(rawQuadPx, dw, dh);
    const invW = 1 / (dw - 1);
    const invH = 1 / (dh - 1);

    const quadNorm = orderedPx.map(function (p) {
      return {
        x: clamp(p.x * invW, 0.005, 0.995),
        y: clamp(p.y * invH, 0.005, 0.995)
      };
    });

    if (!isValidQuad(quadNorm, 0.10)) {
      return { points8: fallbackPoints8, detected: false };
    }

    // 7. Snap the 4 edge midpoint handles (TM, RM, BM, LM) along perpendicular normals to mask boundary
    const tm = snapEdgeMidpointToMask(orderedPx[0], orderedPx[1], compMask, dw, dh);
    const rm = snapEdgeMidpointToMask(orderedPx[1], orderedPx[2], compMask, dw, dh);
    const bm = snapEdgeMidpointToMask(orderedPx[2], orderedPx[3], compMask, dw, dh);
    const lm = snapEdgeMidpointToMask(orderedPx[3], orderedPx[0], compMask, dw, dh);

    const points8 = [
      quadNorm[0], quadNorm[1], quadNorm[2], quadNorm[3],
      tm, rm, bm, lm
    ];

    return { points8: points8, detected: true };
  }

  /**
   * Browser Canvas wrapper for auto-detecting the 8-point paper boundary.
   * Returns { points8, detected }.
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
    makeDefaultPoints8,
    normalizePoints8,
    bezierControlFromMid,
    evalQuadBezier,
    evalCoonsPatch,
    computeHomography,
    applyHomography,
    isValidQuad,
    computeOutputDimensions,
    computeCurvedOutputDimensions,
    warpPerspectiveBuffer,
    warpPerspective,
    warpCurvedSurfaceBuffer,
    warpCurvedSurface,
    rotateCanvas,
    detectPaperQuadFromBuffer,
    detectPaperQuad
  };
});

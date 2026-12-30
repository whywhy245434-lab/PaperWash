(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PaperWashProcessor = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DEFAULT_OPTIONS = {
    shadowRemoval: true,
    whitening: 62,
    contrast: 55,
    sharpen: 45,
    removeRed: true,
    redStrength: 68,
    removeBlue: true,
    blueStrength: 68
  };

  function clamp(val, min, max) {
    return val < min ? min : val > max ? max : val;
  }

  function smoothstep(edge0, edge1, x) {
    if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
    const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  /**
   * Estimate smooth local paper background illumination (RGB) using
   * downsampling -> 3x3 morphological dilation (ignores thin dark ink strokes)
   * -> two-pass separable box blur.
   */
  function estimateBackground(src, width, height) {
    const scale = Math.max(4, Math.min(8, Math.round(Math.max(width, height) / 260)));
    const sw = Math.max(16, Math.round(width / scale));
    const sh = Math.max(16, Math.round(height / scale));
    const len = sw * sh;

    const rBuf = new Float32Array(len);
    const gBuf = new Float32Array(len);
    const bBuf = new Float32Array(len);

    // Downsample by taking the 85th-percentile-like local bright sample (max of 2x2 block)
    // so dark printed text doesn't drag down the paper illumination estimate.
    const stepX = width / sw;
    const stepY = height / sh;
    for (let y = 0; y < sh; y++) {
      const y0 = Math.min(height - 1, Math.floor(y * stepY));
      const y1 = Math.min(height - 1, Math.floor((y + 0.5) * stepY));
      for (let x = 0; x < sw; x++) {
        const x0 = Math.min(width - 1, Math.floor(x * stepX));
        const x1 = Math.min(width - 1, Math.floor((x + 0.5) * stepX));

        let bestLuma = -1;
        let br = 240;
        let bg = 240;
        let bb = 240;

        const coords = [
          (y0 * width + x0) * 4,
          (y0 * width + x1) * 4,
          (y1 * width + x0) * 4,
          (y1 * width + x1) * 4
        ];
        for (let k = 0; k < 4; k++) {
          const idx = coords[k];
          const r = src[idx];
          const g = src[idx + 1];
          const b = src[idx + 2];
          const luma = 0.299 * r + 0.587 * g + 0.114 * b;
          if (luma > bestLuma) {
            bestLuma = luma;
            br = r;
            bg = g;
            bb = b;
          }
        }
        const outIdx = y * sw + x;
        rBuf[outIdx] = br;
        gBuf[outIdx] = bg;
        bBuf[outIdx] = bb;
      }
    }

    // 3x3 morphological dilation (local max) to erase remaining ink blocks from background map
    const dilR = new Float32Array(len);
    const dilG = new Float32Array(len);
    const dilB = new Float32Array(len);
    for (let y = 0; y < sh; y++) {
      const yMin = y > 0 ? y - 1 : 0;
      const yMax = y < sh - 1 ? y + 1 : sh - 1;
      for (let x = 0; x < sw; x++) {
        const xMin = x > 0 ? x - 1 : 0;
        const xMax = x < sw - 1 ? x + 1 : sw - 1;
        let mr = 0;
        let mg = 0;
        let mb = 0;
        for (let ny = yMin; ny <= yMax; ny++) {
          const row = ny * sw;
          for (let nx = xMin; nx <= xMax; nx++) {
            const idx = row + nx;
            if (rBuf[idx] > mr) mr = rBuf[idx];
            if (gBuf[idx] > mg) mg = gBuf[idx];
            if (bBuf[idx] > mb) mb = bBuf[idx];
          }
        }
        const outIdx = y * sw + x;
        dilR[outIdx] = mr;
        dilG[outIdx] = mg;
        dilB[outIdx] = mb;
      }
    }

    // Two-pass separable box blur for smooth illumination surface
    const radius = Math.max(4, Math.min(14, Math.round(Math.max(sw, sh) / 22)));
    const tmpR = new Float32Array(len);
    const tmpG = new Float32Array(len);
    const tmpB = new Float32Array(len);

    boxBlurPass(dilR, tmpR, rBuf, sw, sh, radius);
    boxBlurPass(dilG, tmpG, gBuf, sw, sh, radius);
    boxBlurPass(dilB, tmpB, bBuf, sw, sh, radius);

    boxBlurPass(rBuf, tmpR, dilR, sw, sh, radius);
    boxBlurPass(gBuf, tmpG, dilG, sw, sh, radius);
    boxBlurPass(bBuf, tmpB, dilB, sw, sh, radius);

    return { r: dilR, g: dilG, b: dilB, sw, sh };
  }

  function boxBlurPass(src, tmp, dst, w, h, radius) {
    // Horizontal pass with sliding sum
    for (let y = 0; y < h; y++) {
      const row = y * w;
      let sum = 0;
      let count = 0;
      for (let x = 0; x <= Math.min(radius, w - 1); x++) {
        sum += src[row + x];
        count++;
      }
      for (let x = 0; x < w; x++) {
        tmp[row + x] = sum / count;
        const addX = x + radius + 1;
        const remX = x - radius;
        if (addX < w) {
          sum += src[row + addX];
          count++;
        }
        if (remX >= 0) {
          sum -= src[row + remX];
          count--;
        }
      }
    }
    // Vertical pass with sliding sum
    for (let x = 0; x < w; x++) {
      let sum = 0;
      let count = 0;
      for (let y = 0; y <= Math.min(radius, h - 1); y++) {
        sum += tmp[y * w + x];
        count++;
      }
      for (let y = 0; y < h; y++) {
        dst[y * w + x] = sum / count;
        const addY = y + radius + 1;
        const remY = y - radius;
        if (addY < h) {
          sum += tmp[addY * w + x];
          count++;
        }
        if (remY >= 0) {
          sum -= tmp[remY * w + x];
          count--;
        }
      }
    }
  }

  /**
   * Process an exam paper RGBA buffer.
   * Returns { whitened: Uint8ClampedArray, washed: Uint8ClampedArray, mask: Float32Array, width, height }
   * - `whitened`: shadow-normalized & contrast-enhanced image WITH all ink preserved (used for Restore Brush).
   * - `washed`: final image with selected red/blue ink removed and feathered cleanly to paper white.
   */
  function processExamBuffer(srcData, width, height, rawOptions) {
    const opts = Object.assign({}, DEFAULT_OPTIONS, rawOptions || {});
    const totalPixels = width * height;
    const totalBytes = totalPixels * 4;

    const whitened = new Uint8ClampedArray(totalBytes);
    const washed = new Uint8ClampedArray(totalBytes);
    const inkMask = new Float32Array(totalPixels);

    // 1. Estimate local illumination background if shadowRemoval is enabled
    const bg = opts.shadowRemoval ? estimateBackground(srcData, width, height) : null;

    // 2. Compute levels curve parameters
    // whitening (0..100) pulls light grey paper up to pure 255
    // contrast (0..100) deepens dark printed text toward crisp black
    const whitePoint = 255 - clamp(opts.whitening, 0, 100) * 0.62;
    const blackPoint = clamp(opts.contrast, 0, 100) * 0.85;
    const invRange = 1 / Math.max(24, whitePoint - blackPoint);

    // 3. Ink detection thresholds
    const redStr = clamp(opts.redStrength, 0, 100) / 100;
    const blueStr = clamp(opts.blueStrength, 0, 100) / 100;

    // Higher strength -> lower saturation & chromaticity thresholds
    const redSatMin = 0.34 - redStr * 0.22; // 0.34 -> 0.12
    const redChrMin = 44 - redStr * 30;     // 44 -> 14
    const redHueMaxLow = 24 + redStr * 18;  // 24 -> 42 (orange-red)
    const redHueMinHigh = 336 - redStr * 24; // 336 -> 312 (pink-magenta)

    const blueSatMin = 0.32 - blueStr * 0.21; // 0.32 -> 0.11
    const blueChrMin = 40 - blueStr * 28;     // 40 -> 12
    const blueHueMin = 190 - blueStr * 16;    // 190 -> 174 (cyan-blue)
    const blueHueMax = 258 + blueStr * 18;    // 258 -> 276 (indigo-blue)

    const scaleX = bg ? (bg.sw - 1) / Math.max(1, width - 1) : 0;
    const scaleY = bg ? (bg.sh - 1) / Math.max(1, height - 1) : 0;

    // Also keep a quick lightness buffer for halo cleanup
    const normLuma = new Uint8Array(totalPixels);

    for (let y = 0; y < height; y++) {
      let by0 = 0;
      let by1 = 0;
      let fy = 0;
      let row0 = 0;
      let row1 = 0;
      if (bg) {
        const sy = y * scaleY;
        by0 = sy | 0;
        by1 = by0 < bg.sh - 1 ? by0 + 1 : by0;
        fy = sy - by0;
        row0 = by0 * bg.sw;
        row1 = by1 * bg.sw;
      }

      for (let x = 0; x < width; x++) {
        const pIdx = y * width + x;
        const idx = pIdx * 4;

        let nr = srcData[idx];
        let ng = srcData[idx + 1];
        let nb = srcData[idx + 2];
        const a = srcData[idx + 3];

        if (bg) {
          const sx = x * scaleX;
          const bx0 = sx | 0;
          const bx1 = bx0 < bg.sw - 1 ? bx0 + 1 : bx0;
          const fx = sx - bx0;
          const omx = 1 - fx;
          const omy = 1 - fy;

          const i00 = row0 + bx0;
          const i10 = row0 + bx1;
          const i01 = row1 + bx0;
          const i11 = row1 + bx1;

          const bgR = (bg.r[i00] * omx + bg.r[i10] * fx) * omy + (bg.r[i01] * omx + bg.r[i11] * fx) * fy;
          const bgG = (bg.g[i00] * omx + bg.g[i10] * fx) * omy + (bg.g[i01] * omx + bg.g[i11] * fx) * fy;
          const bgB = (bg.b[i00] * omx + bg.b[i10] * fx) * omy + (bg.b[i01] * omx + bg.b[i11] * fx) * fy;

          nr = Math.min(255, (nr / Math.max(24, bgR)) * 255);
          ng = Math.min(255, (ng / Math.max(24, bgG)) * 255);
          nb = Math.min(255, (nb / Math.max(24, bgB)) * 255);
        }

        normLuma[pIdx] = (0.299 * nr + 0.587 * ng + 0.114 * nb) | 0;

        // Levels adjustment for whitened (ink-preserved) output
        const wr = clamp((nr - blackPoint) * invRange, 0, 1) * 255;
        const wg = clamp((ng - blackPoint) * invRange, 0, 1) * 255;
        const wb = clamp((nb - blackPoint) * invRange, 0, 1) * 255;

        whitened[idx] = wr;
        whitened[idx + 1] = wg;
        whitened[idx + 2] = wb;
        whitened[idx + 3] = a;

        // Fast neutral-pixel guard: never erase grey/black printed text or pure white paper
        const maxC = nr > ng ? (nr > nb ? nr : nb) : (ng > nb ? ng : nb);
        const minC = nr < ng ? (nr < nb ? nr : nb) : (ng < nb ? ng : nb);
        const delta = maxC - minC;

        let mask = 0;
        if ((opts.removeRed || opts.removeBlue) && delta > 9 && maxC > 22) {
          const sat = delta / maxC;
          // Hue in [0, 360)
          let hue = 0;
          if (maxC === nr) {
            hue = 60 * (((ng - nb) / delta) % 6);
          } else if (maxC === ng) {
            hue = 60 * ((nb - nr) / delta + 2);
          } else {
            hue = 60 * ((nr - ng) / delta + 4);
          }
          if (hue < 0) hue += 360;

          if (opts.removeRed && redStr > 0) {
            const isRedHue = hue <= redHueMaxLow || hue >= redHueMinHigh;
            if (isRedHue) {
              const redDiff = nr - Math.max(ng, nb);
              // Also allow magenta-pink where nr > ng strongly
              const effectiveRedChr = Math.max(redDiff, (nr - ng) * 0.85);
              const sScore = smoothstep(redSatMin * 0.65, redSatMin * 1.25, sat);
              const cScore = smoothstep(redChrMin * 0.6, redChrMin * 1.25, effectiveRedChr);
              const rMask = sScore * cScore;
              if (rMask > mask) mask = rMask;
            }
          }

          if (opts.removeBlue && blueStr > 0) {
            const isBlueHue = hue >= blueHueMin && hue <= blueHueMax;
            if (isBlueHue) {
              const blueDiff = nb - Math.max(nr, ng);
              // For cyan-blue / gel pens, blue and green are both above red
              const cyanBlueChr = Math.max(blueDiff, (nb - nr) * 0.92);
              const sScore = smoothstep(blueSatMin * 0.65, blueSatMin * 1.25, sat);
              const cScore = smoothstep(blueChrMin * 0.6, blueChrMin * 1.25, cyanBlueChr);
              const bMask = sScore * cScore;
              if (bMask > mask) mask = bMask;
            }
          }
        }

        inkMask[pIdx] = mask;
      }
    }

    // 4. Soft 1-px anti-halo cleanup:
    // Anti-aliased edges of red/blue strokes often have low saturation and light luma.
    // If a pixel sits directly adjacent to a strong ink pixel AND is not dark neutral printed text,
    // feather its mask up to eliminate colored halos without eating into black printed strokes.
    if (opts.removeRed || opts.removeBlue) {
      const refinedMask = new Float32Array(inkMask);
      for (let y = 1; y < height - 1; y++) {
        const row = y * width;
        for (let x = 1; x < width - 1; x++) {
          const pIdx = row + x;
          const cur = inkMask[pIdx];
          if (cur >= 0.95) continue;

          // Check 4-neighbors for strong colored ink
          const nMax = Math.max(
            inkMask[pIdx - 1],
            inkMask[pIdx + 1],
            inkMask[pIdx - width],
            inkMask[pIdx + width]
          );
          if (nMax > 0.55) {
            // Preserve dark neutral printed text (luma < 115 and low color diff)
            const idx = pIdx * 4;
            const wr = whitened[idx];
            const wg = whitened[idx + 1];
            const wb = whitened[idx + 2];
            const wMax = Math.max(wr, wg, wb);
            const wMin = Math.min(wr, wg, wb);
            const isDarkNeutral = normLuma[pIdx] < 125 && (wMax - wMin) < 22;

            if (!isDarkNeutral) {
              const boost = Math.min(1, cur + nMax * 0.78);
              if (boost > refinedMask[pIdx]) {
                refinedMask[pIdx] = boost;
              }
            }
          }
        }
      }

      for (let pIdx = 0; pIdx < totalPixels; pIdx++) {
        const idx = pIdx * 4;
        const m = refinedMask[pIdx];
        if (m <= 0.001) {
          washed[idx] = whitened[idx];
          washed[idx + 1] = whitened[idx + 1];
          washed[idx + 2] = whitened[idx + 2];
        } else if (m >= 0.999) {
          washed[idx] = 255;
          washed[idx + 1] = 255;
          washed[idx + 2] = 255;
        } else {
          washed[idx] = whitened[idx] + (255 - whitened[idx]) * m;
          washed[idx + 1] = whitened[idx + 1] + (255 - whitened[idx + 1]) * m;
          washed[idx + 2] = whitened[idx + 2] + (255 - whitened[idx + 2]) * m;
        }
        washed[idx + 3] = whitened[idx + 3];
      }

      if (opts.sharpen > 0) {
        const sharpenedWashed = unsharpMask(washed, width, height, opts.sharpen);
        washed.set(sharpenedWashed);
        const sharpenedWhitened = unsharpMask(whitened, width, height, opts.sharpen);
        whitened.set(sharpenedWhitened);
      }

      return { whitened, washed, mask: refinedMask, width, height };
    }

    if (opts.sharpen > 0) {
      const sharpenedWhitened = unsharpMask(whitened, width, height, opts.sharpen);
      whitened.set(sharpenedWhitened);
    }
    washed.set(whitened);
    return { whitened, washed, mask: inkMask, width, height };
  }

  /**
   * Unsharp Mask (USM) text clarity enhancement.
   * Uses a 3x3 Gaussian-weighted kernel [1,2,1; 2,4,2; 1,2,1]/16 with a small noise threshold
   * so pure white paper (255) stays spotless while blurry text strokes become crisp.
   *
   * Supports either:
   * - unsharpMask(imageData, amount)
   * - unsharpMask(rgbaBuffer, width, height, amount)
   */
  function unsharpMask(input, widthOrAmount, height, amountArg) {
    let src;
    let w;
    let h;
    let amount;
    let returnImageData = false;

    if (input && input.data && typeof input.width === 'number' && typeof input.height === 'number') {
      src = input.data;
      w = input.width;
      h = input.height;
      amount = Number(widthOrAmount) || 0;
      returnImageData = true;
    } else {
      src = input;
      w = widthOrAmount;
      h = height;
      amount = Number(amountArg) || 0;
    }

    const out = new Uint8ClampedArray(src);
    if (amount <= 0 || w < 3 || h < 3) {
      return returnImageData ? { data: out, width: w, height: h } : out;
    }

    const strength = (clamp(amount, 0, 100) / 100) * 1.65;
    const threshold = 4;
    const stride = w * 4;

    for (let y = 1; y < h - 1; y++) {
      const rowPrev = (y - 1) * stride;
      const rowCurr = y * stride;
      const rowNext = (y + 1) * stride;

      for (let x = 1; x < w - 1; x++) {
        const xOff = x * 4;
        const cIdx = rowCurr + xOff;

        // Fast skip for spotless pure-white paper center
        const cr = src[cIdx];
        const cg = src[cIdx + 1];
        const cb = src[cIdx + 2];
        if (
          cr === 255 && cg === 255 && cb === 255 &&
          src[cIdx - 4] === 255 && src[cIdx + 4] === 255 &&
          src[rowPrev + xOff] === 255 && src[rowNext + xOff] === 255
        ) {
          continue;
        }

        const pPrevL = rowPrev + xOff - 4;
        const pPrevC = rowPrev + xOff;
        const pPrevR = rowPrev + xOff + 4;
        const pCurrL = cIdx - 4;
        const pCurrR = cIdx + 4;
        const pNextL = rowNext + xOff - 4;
        const pNextC = rowNext + xOff;
        const pNextR = rowNext + xOff + 4;

        for (let ch = 0; ch < 3; ch++) {
          const orig = src[cIdx + ch];
          const blur = (
            src[pPrevL + ch] + 2 * src[pPrevC + ch] + src[pPrevR + ch] +
            2 * src[pCurrL + ch] + 4 * orig + 2 * src[pCurrR + ch] +
            src[pNextL + ch] + 2 * src[pNextC + ch] + src[pNextR + ch]
          ) * 0.0625;

          const diff = orig - blur;
          if (Math.abs(diff) > threshold) {
            const val = orig + strength * diff;
            out[cIdx + ch] = val < 0 ? 0 : val > 255 ? 255 : (val + 0.5) | 0;
          }
        }
      }
    }

    return returnImageData ? { data: out, width: w, height: h } : out;
  }

  /**
   * Composite restore brush strokes (normalized 0..1 coordinates) onto a target canvas.
   * Restores pixels from `whitenedCanvas` (shadow-removed, ink-preserved) over `washedCanvas`.
   */
  function compositeWithRestoreStrokes(targetCanvas, washedCanvas, whitenedCanvas, strokes) {
    const w = washedCanvas.width;
    const h = washedCanvas.height;
    if (targetCanvas.width !== w || targetCanvas.height !== h) {
      targetCanvas.width = w;
      targetCanvas.height = h;
    }
    const ctx = targetCanvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(washedCanvas, 0, 0);

    if (!strokes || strokes.length === 0) return targetCanvas;

    // Build an offscreen restore layer clipped to brushed strokes
    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = w;
    maskCanvas.height = h;
    const mctx = maskCanvas.getContext('2d');
    mctx.lineCap = 'round';
    mctx.lineJoin = 'round';
    mctx.strokeStyle = '#000';
    mctx.fillStyle = '#000';

    const refDim = Math.max(w, h);
    for (let i = 0; i < strokes.length; i++) {
      const s = strokes[i];
      if (!s.points || s.points.length === 0) continue;
      const radiusPx = Math.max(4, s.radiusNorm * refDim);
      mctx.lineWidth = radiusPx * 2;

      if (s.points.length === 1) {
        mctx.beginPath();
        mctx.arc(s.points[0].x * w, s.points[0].y * h, radiusPx, 0, Math.PI * 2);
        mctx.fill();
      } else {
        mctx.beginPath();
        mctx.moveTo(s.points[0].x * w, s.points[0].y * h);
        for (let j = 1; j < s.points.length; j++) {
          mctx.lineTo(s.points[j].x * w, s.points[j].y * h);
        }
        mctx.stroke();
      }
    }

    mctx.globalCompositeOperation = 'source-in';
    mctx.drawImage(whitenedCanvas, 0, 0);

    ctx.drawImage(maskCanvas, 0, 0);
    return targetCanvas;
  }

  return {
    DEFAULT_OPTIONS,
    estimateBackground,
    processExamBuffer,
    unsharpMask,
    compositeWithRestoreStrokes
  };
});

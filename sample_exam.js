(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PaperWashSample = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SAMPLE_WIDTH = 1240;
  const SAMPLE_HEIGHT = 1754;

  // Deterministic pseudo-random generator for natural handwriting jitter & paper grain
  function createRng(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function drawHandStroke(ctx, points, width, color, rng) {
    if (points.length < 2) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i++) {
      const prev = points[i - 1];
      const cur = points[i];
      const mx = (prev[0] + cur[0]) * 0.5 + (rng() - 0.5) * 1.8;
      const my = (prev[1] + cur[1]) * 0.5 + (rng() - 0.5) * 1.8;
      ctx.quadraticCurveTo(prev[0], prev[1], mx, my);
    }
    const last = points[points.length - 1];
    ctx.lineTo(last[0], last[1]);
    ctx.stroke();
    ctx.restore();
  }

  function drawHandCircle(ctx, cx, cy, rx, ry, color, width, rng) {
    const pts = [];
    const steps = 26;
    const startAngle = -0.35;
    for (let i = 0; i <= steps; i++) {
      const t = startAngle + (i / steps) * Math.PI * 2.08;
      const jx = (rng() - 0.5) * 3.2;
      const jy = (rng() - 0.5) * 3.2;
      pts.push([cx + Math.cos(t) * rx + jx, cy + Math.sin(t) * ry + jy]);
    }
    drawHandStroke(ctx, pts, width, color, rng);
  }

  function drawCheckmark(ctx, x, y, size, color, rng) {
    drawHandStroke(
      ctx,
      [
        [x - size * 0.45, y - size * 0.05],
        [x - size * 0.12, y + size * 0.35],
        [x + size * 0.65, y - size * 0.55]
      ],
      6.5,
      color,
      rng
    );
  }

  function drawCrossMark(ctx, x, y, size, color, rng) {
    drawHandStroke(
      ctx,
      [
        [x - size * 0.42, y - size * 0.42],
        [x, y],
        [x + size * 0.42, y + size * 0.42]
      ],
      6.2,
      color,
      rng
    );
    drawHandStroke(
      ctx,
      [
        [x + size * 0.42, y - size * 0.4],
        [x - 2, y + 2],
        [x - size * 0.42, y + size * 0.44]
      ],
      6.2,
      color,
      rng
    );
  }

  /**
   * Generate a realistic 1240x1754 dirty Chinese Math Exam Paper on an HTMLCanvasElement.
   */
  function generateSampleExamCanvas() {
    const canvas = document.createElement('canvas');
    canvas.width = SAMPLE_WIDTH;
    canvas.height = SAMPLE_HEIGHT;
    const ctx = canvas.getContext('2d');
    const rng = createRng(20260418);

    // 1. Base warm off-white exam paper (slightly aged / indoor tungsten tone)
    const baseGrad = ctx.createLinearGradient(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
    baseGrad.addColorStop(0, '#EBE7DE');
    baseGrad.addColorStop(0.55, '#E4DFD4');
    baseGrad.addColorStop(1, '#DCD5C8');
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);

    // Subtle paper fiber speckles
    ctx.fillStyle = 'rgba(110, 98, 82, 0.045)';
    for (let i = 0; i < 2400; i++) {
      const px = rng() * SAMPLE_WIDTH;
      const py = rng() * SAMPLE_HEIGHT;
      const r = 0.7 + rng() * 1.5;
      ctx.fillRect(px, py, r, r);
    }

    // 2. Printed black exam content
    const inkBlack = '#222428';
    const inkDark = '#2D3036';
    const fontSerif = '"Songti SC", "SimSun", "Noto Serif CJK SC", Georgia, serif';
    const fontSans = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif';

    ctx.fillStyle = inkBlack;
    ctx.textAlign = 'center';
    ctx.font = `700 36px ${fontSerif}`;
    ctx.fillText('2026 学年第一学期《高等数学（上）》期中模拟试卷', SAMPLE_WIDTH / 2, 146);

    ctx.font = `400 22px ${fontSans}`;
    ctx.fillStyle = inkDark;
    ctx.fillText('（考试时间：120 分钟    满分：100 分    闭卷）', SAMPLE_WIDTH / 2, 186);

    // Student info line
    ctx.textAlign = 'left';
    ctx.font = `500 24px ${fontSerif}`;
    ctx.fillStyle = inkBlack;
    ctx.fillText('姓名：____________    班级：____________    学号：______________    得分：________', 95, 240);

    // Header double rule
    ctx.strokeStyle = inkBlack;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(88, 264);
    ctx.lineTo(SAMPLE_WIDTH - 88, 264);
    ctx.stroke();
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(88, 272);
    ctx.lineTo(SAMPLE_WIDTH - 88, 272);
    ctx.stroke();

    // Section 1: Multiple Choice
    ctx.font = `700 28px ${fontSerif}`;
    ctx.fillText('一、单项选择题（每小题 5 分，共 15 分）', 92, 315);

    ctx.font = `400 25px ${fontSerif}`;
    // Q1
    ctx.fillText('1. 当 x → 0 时，极限  lim (sin 3x) / x  的值为（      ）。', 102, 372);
    ctx.fillText('A.  0                B.  1                C.  3                D.  1/3', 142, 418);

    // Q2
    ctx.fillText('2. 设函数 f(x) = x² · ln x  (x > 0)，则其导函数 f′(x) =（      ）。', 102, 486);
    ctx.fillText('A.  2x ln x          B.  2x ln x + x      C.  x ln x + 1       D.  2 ln x + 1', 142, 532);

    // Q3
    ctx.fillText('3. 不定积分  ∫ e^(2x) dx  的结果为（      ）。', 102, 600);
    ctx.fillText('A.  2e^(2x) + C      B.  e^(2x) + C       C.  (1/2)e^(2x) + C  D.  (1/2)e^x + C', 142, 646);

    // Section 2: Calculation & Geometry
    ctx.font = `700 28px ${fontSerif}`;
    ctx.fillText('二、计算与解答题（每小题 15 分，共 30 分）', 92, 735);

    ctx.font = `400 25px ${fontSerif}`;
    ctx.fillText('4. 求定积分  ∫₀¹ (3x² + 2x) dx，并在右图中标出曲线 y = x² 在 [0, 1] 下的曲边梯形面积。', 102, 790);

    // Printed Black Geometric Coordinate Figure (must survive wash crisply!)
    ctx.save();
    const gx = 840;
    const gy = 825;
    const gw = 300;
    const gh = 260;
    ctx.strokeStyle = inkBlack;
    ctx.lineWidth = 2.2;
    ctx.strokeRect(gx, gy, gw, gh);

    // Axes
    const ox = gx + 52;
    const oy = gy + 215;
    ctx.beginPath();
    ctx.moveTo(ox - 24, oy);
    ctx.lineTo(gx + gw - 25, oy);
    ctx.moveTo(ox, oy + 20);
    ctx.lineTo(ox, gy + 28);
    ctx.stroke();

    // Axis arrows
    ctx.beginPath();
    ctx.moveTo(gx + gw - 34, oy - 6);
    ctx.lineTo(gx + gw - 24, oy);
    ctx.lineTo(gx + gw - 34, oy + 6);
    ctx.moveTo(ox - 6, gy + 38);
    ctx.lineTo(ox, gy + 28);
    ctx.lineTo(ox + 6, gy + 38);
    ctx.stroke();

    // Shaded area under y = x^2 (neutral light hatch lines in black)
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    for (let t = 0; t <= 1.001; t += 0.04) {
      ctx.lineTo(ox + t * 170, oy - t * t * 155);
    }
    ctx.lineTo(ox + 170, oy);
    ctx.closePath();
    ctx.clip();
    ctx.strokeStyle = 'rgba(34, 36, 40, 0.35)';
    ctx.lineWidth = 1.4;
    for (let s = -160; s < 300; s += 12) {
      ctx.beginPath();
      ctx.moveTo(ox + s, oy);
      ctx.lineTo(ox + s + 160, oy - 160);
      ctx.stroke();
    }
    ctx.restore();

    // Parabola curve
    ctx.strokeStyle = inkBlack;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    for (let t = 0; t <= 1.05; t += 0.02) {
      const px = ox + t * 170;
      const py = oy - t * t * 155;
      if (t === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // Dashed vertical x=1
    ctx.setLineDash([5, 5]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(ox + 170, oy);
    ctx.lineTo(ox + 170, oy - 155);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.font = `italic 20px Georgia, serif`;
    ctx.fillStyle = inkBlack;
    ctx.fillText('y', ox - 20, gy + 44);
    ctx.fillText('x', gx + gw - 32, oy + 24);
    ctx.fillText('O', ox - 22, oy + 22);
    ctx.fillText('1', ox + 164, oy + 24);
    ctx.fillText('y = x²', ox + 105, gy + 66);
    ctx.restore();

    // Q5
    ctx.font = `400 25px ${fontSerif}`;
    ctx.fillStyle = inkBlack;
    ctx.fillText('5. 使用分部积分法计算不定积分  ∫ x · e^x dx。', 102, 1170);

    // Printed Blue Reference Diagram Box (intentionally printed in blue to test Local Restore Brush!)
    ctx.save();
    const bx = 790;
    const by = 1230;
    const bw = 355;
    const bh = 165;
    ctx.strokeStyle = '#1D5FD1';
    ctx.lineWidth = 2.4;
    ctx.fillStyle = 'rgba(29, 95, 209, 0.07)';
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeRect(bx, by, bw, bh);

    ctx.fillStyle = '#1B54BE';
    ctx.font = `700 20px ${fontSans}`;
    ctx.fillText('【公式提示卡 · 蓝色印刷框】', bx + 20, by + 38);
    ctx.font = `italic 24px Georgia, serif`;
    ctx.fillText('∫ u dv  =  u·v − ∫ v du', bx + 42, by + 92);
    ctx.font = `400 17px ${fontSans}`;
    ctx.fillText('（提示：可用顶部「局部恢复画笔」还原）', bx + 18, by + 138);
    ctx.restore();

    // Footer printed page number
    ctx.textAlign = 'center';
    ctx.fillStyle = '#4B4E55';
    ctx.font = `400 20px ${fontSerif}`;
    ctx.fillText('第 1 页（共 1 页）', SAMPLE_WIDTH / 2, 1695);
    ctx.textAlign = 'left';

    // 3. Realistic BLUE Handwritten Student Answers
    const blueInk = 'rgba(20, 74, 198, 0.90)';
    const blueInkSoft = 'rgba(28, 86, 214, 0.85)';

    // Handwritten student info
    ctx.save();
    ctx.fillStyle = blueInk;
    ctx.font = `italic 30px "Kaiti SC", "STKaiti", "KaiTi", ${fontSans}`;
    ctx.fillText('林 辰', 195, 236);
    ctx.fillText('计科 2601', 425, 236);
    ctx.fillText('2026041809', 688, 236);
    ctx.restore();

    // Circled answers & written letters in Q1, Q2, Q3
    ctx.save();
    ctx.fillStyle = blueInk;
    ctx.font = `italic 700 32px Georgia, serif`;
    // Q1: student wrote C and circled C. 3
    ctx.fillText('C', 748, 370);
    drawHandCircle(ctx, 526, 410, 44, 24, blueInkSoft, 3.6, rng);

    // Q2: student wrote B and circled B
    ctx.fillText('B', 756, 484);
    drawHandCircle(ctx, 418, 524, 96, 24, blueInkSoft, 3.6, rng);

    // Q3: student wrote B (wrong! missing 1/2)
    ctx.fillText('B', 555, 598);
    drawHandCircle(ctx, 408, 638, 84, 24, blueInkSoft, 3.6, rng);
    ctx.restore();

    // Handwritten derivation under Q4 (blue pen)
    ctx.save();
    ctx.fillStyle = blueInk;
    ctx.font = `italic 28px "Kaiti SC", "STKaiti", "KaiTi", Georgia, serif`;
    ctx.fillText('解：原式 = [ x³ + x² ]₀¹', 135, 868);
    ctx.fillText('        = (1³ + 1²) − (0 + 0)', 135, 926);
    ctx.fillText('        = 2', 135, 984);
    ctx.fillText('面积 S = ∫₀¹ x² dx = 1/3', 135, 1052);
    // Blue hand-drawn underline under answer
    drawHandStroke(
      ctx,
      [[140, 1068], [260, 1065], [395, 1070], [495, 1066]],
      3.4,
      blueInkSoft,
      rng
    );
    ctx.restore();

    // Handwritten derivation under Q5 (blue pen)
    ctx.save();
    ctx.fillStyle = blueInk;
    ctx.font = `italic 28px "Kaiti SC", "STKaiti", "KaiTi", Georgia, serif`;
    ctx.fillText('解：令 u = x,  dv = e^x dx', 135, 1255);
    ctx.fillText('    则 du = dx,  v = e^x', 135, 1315);
    ctx.fillText('    原式 = x·e^x − ∫ e^x dx', 135, 1378);
    ctx.fillText('         = x·e^x − e^x', 135, 1442);
    ctx.fillText('         = (x − 1) e^x', 135, 1506);
    // Blue doodle bracket
    drawHandStroke(
      ctx,
      [[112, 1230], [102, 1350], [110, 1520]],
      3.2,
      blueInkSoft,
      rng
    );
    ctx.restore();

    // 4. Realistic RED Teacher Grading Marks
    const redInk = 'rgba(220, 32, 38, 0.92)';

    // Big red score "86" + double underline
    ctx.save();
    ctx.fillStyle = redInk;
    ctx.font = `italic 700 62px Georgia, serif`;
    ctx.fillText('86', 1022, 234);
    drawHandStroke(ctx, [[1006, 244], [1055, 240], [1110, 242]], 4.8, redInk, rng);
    drawHandStroke(ctx, [[1012, 255], [1062, 251], [1108, 253]], 4.2, redInk, rng);
    ctx.restore();

    // Red checkmarks (one on left-center of Q4 so left half of 50% split also showcases red teacher marks!)
    drawCheckmark(ctx, 880, 366, 48, redInk, rng);
    drawCheckmark(ctx, 885, 480, 48, redInk, rng);
    drawCheckmark(ctx, 515, 965, 58, redInk, rng);

    // Red X mark + correction circle on Q3
    drawCrossMark(ctx, 735, 592, 42, redInk, rng);
    drawHandCircle(ctx, 566, 588, 30, 24, redInk, 4.2, rng);
    ctx.save();
    ctx.fillStyle = redInk;
    ctx.font = `700 24px "Kaiti SC", "STKaiti", ${fontSans}`;
    ctx.fillText('选 C！系数 1/2', 785, 602);
    ctx.restore();

    // Red teacher annotation on Q5 ("漏写 +C ! -2")
    drawHandCircle(ctx, 430, 1495, 70, 26, redInk, 4.2, rng);
    drawHandStroke(ctx, [[505, 1492], [560, 1478], [608, 1474]], 3.6, redInk, rng);
    ctx.save();
    ctx.fillStyle = redInk;
    ctx.font = `700 28px "Kaiti SC", "STKaiti", ${fontSans}`;
    ctx.fillText('漏写 +C !   −2', 618, 1484);
    drawHandStroke(ctx, [[615, 1496], [715, 1492], [798, 1496]], 3.4, redInk, rng);
    ctx.restore();

    // 5. Realistic Uneven Diagonal Phone / Hand Shadow (bottom-right & lower-left cast)
    ctx.save();
    const shadowGrad1 = ctx.createLinearGradient(
      SAMPLE_WIDTH * 0.25,
      SAMPLE_HEIGHT * 0.18,
      SAMPLE_WIDTH * 0.98,
      SAMPLE_HEIGHT * 0.92
    );
    shadowGrad1.addColorStop(0.0, 'rgba(35, 32, 26, 0.0)');
    shadowGrad1.addColorStop(0.42, 'rgba(35, 32, 26, 0.04)');
    shadowGrad1.addColorStop(0.68, 'rgba(38, 34, 28, 0.34)');
    shadowGrad1.addColorStop(1.0, 'rgba(28, 25, 20, 0.56)');
    ctx.fillStyle = shadowGrad1;
    ctx.fillRect(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);

    // Secondary soft radial hand shadow near bottom-left
    const shadowGrad2 = ctx.createRadialGradient(
      SAMPLE_WIDTH * 0.14,
      SAMPLE_HEIGHT * 0.88,
      60,
      SAMPLE_WIDTH * 0.14,
      SAMPLE_HEIGHT * 0.88,
      580
    );
    shadowGrad2.addColorStop(0, 'rgba(30, 28, 24, 0.38)');
    shadowGrad2.addColorStop(0.6, 'rgba(30, 28, 24, 0.14)');
    shadowGrad2.addColorStop(1, 'rgba(30, 28, 24, 0.0)');
    ctx.fillStyle = shadowGrad2;
    ctx.fillRect(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
    ctx.restore();

    return canvas;
  }

  return {
    SAMPLE_WIDTH,
    SAMPLE_HEIGHT,
    generateSampleExamCanvas
  };
});

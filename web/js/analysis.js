import { HEURISTIC_THRESHOLDS } from "./config.js";

export function analyzeVisualCondition(canvas) {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const { width, height } = canvas;
  const imgData = ctx.getImageData(0, 0, width, height).data;
  const totalPixels = width * height;

  let graySum = 0;
  let brownCount = 0;
  const gray = new Float32Array(totalPixels);

  for (let i = 0, p = 0; i < imgData.length; i += 4, p++) {
    const r = imgData[i];
    const g = imgData[i + 1];
    const b = imgData[i + 2];

    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    gray[p] = lum;
    graySum += lum;

    // Deteksi kasar warna cokelat/kotor (pendekatan HSV sederhana)
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const delta = max - min;
    const s = max === 0 ? 0 : (delta / max) * 255;
    let h = 0;
    if (delta !== 0) {
      if (max === r) h = ((g - b) / delta) % 6;
      else if (max === g) h = (b - r) / delta + 2;
      else h = (r - g) / delta + 4;
      h = Math.round(h * 30); // Skala 0-180 seperti OpenCV
      if (h < 0) h += 180;
    }

    if (h >= 5 && h <= 30 && s >= 60 && max >= 30 && max <= 180) {
      brownCount++;
    }
  }

  const brightness = graySum / totalPixels;
  const brownRatio = brownCount / totalPixels;

  // Variansi Laplacian sederhana untuk estimasi blur
  let lapSum = 0;
  let lapSqSum = 0;
  let count = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      const lap =
        gray[idx - width] +
        gray[idx + width] +
        gray[idx - 1] +
        gray[idx + 1] -
        4 * gray[idx];
      lapSum += lap;
      lapSqSum += lap * lap;
      count++;
    }
  }
  const meanLap = lapSum / count;
  const blurScore = lapSqSum / count - meanLap * meanLap;

  const warnings = [];
  if (brightness < HEURISTIC_THRESHOLDS.dark) warnings.push("terlalu gelap");
  if (brightness > HEURISTIC_THRESHOLDS.bright) warnings.push("terlalu terang");
  if (blurScore < HEURISTIC_THRESHOLDS.blur) warnings.push("blur");

  let suggestion = "CLEAN";
  if (brownRatio > HEURISTIC_THRESHOLDS.contaminatedBrownRatio) {
    suggestion = "CONTAMINATED";
  } else if (brownRatio > HEURISTIC_THRESHOLDS.dirtyBrownRatio) {
    suggestion = "DIRTY_LABELED";
  }

  return {
    brightness,
    blurScore,
    brownRatio,
    warnings,
    suggestion,
  };
}

// Kompres foto penuh (tanpa crop kotak) untuk AI lanjutan agar label & kode resin tetap terlihat
export function prepareGeminiImage(img, maxDim = 1024, quality = 0.82) {
  let w = img.naturalWidth || img.width;
  let h = img.naturalHeight || img.height;
  if (w > maxDim || h > maxDim) {
    const scale = maxDim / Math.max(w, h);
    w = Math.round(w * scale);
    h = Math.round(h * scale);
  }
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL("image/jpeg", quality);
}

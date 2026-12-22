import { MODEL_BASE_URL } from "./config.js";
import { analyzeVisualCondition } from "./analysis.js";
import { estimateValue, formatRupiah } from "./valuation.js";

let model = null;
let labelsConfig = null;
let metricsData = null;

const el = {
  statusBadge: document.getElementById("modelStatus"),
  metricsBar: document.getElementById("metricsBar"),
  fileInput: document.getElementById("fileInput"),
  previewImg: document.getElementById("previewImg"),
  previewPlaceholder: document.getElementById("previewPlaceholder"),
  cropCanvas: document.getElementById("cropCanvas"),
  weightInput: document.getElementById("weightInput"),
  analyzeBtn: document.getElementById("analyzeBtn"),
  resultSection: document.getElementById("resultSection"),
  predClass: document.getElementById("predClass"),
  predName: document.getElementById("predName"),
  predConfidence: document.getElementById("predConfidence"),
  confWarning: document.getElementById("confWarning"),
  probBars: document.getElementById("probBars"),
  condSelect: document.getElementById("condSelect"),
  condDetails: document.getElementById("condDetails"),
  condWarnings: document.getElementById("condWarnings"),
  valueOutput: document.getElementById("valueOutput"),
  valueDetail: document.getElementById("valueDetail"),
  recAdvice: document.getElementById("recAdvice"),
};

let lastPrediction = null;
let lastCondition = null;

async function init() {
  try {
    const [labelsRes, metricsRes] = await Promise.all([
      fetch(`${MODEL_BASE_URL}/labels.json`),
      fetch(`${MODEL_BASE_URL}/metrics.json`),
    ]);

    labelsConfig = await labelsRes.json();
    metricsData = await metricsRes.json();

    renderMetrics();

    model = await tf.loadGraphModel(`${MODEL_BASE_URL}/model.json`);
    el.statusBadge.textContent = `Model siap (${labelsConfig.modelVersion})`;
    el.statusBadge.className = "badge badge-success";
  } catch (err) {
    console.error("Gagal memuat model:", err);
    el.statusBadge.textContent = "Gagal memuat model lokal";
    el.statusBadge.className = "badge badge-danger";
  }
}

function renderMetrics() {
  if (!metricsData) return;
  const acc = (metricsData.accuracy * 100).toFixed(1);
  const f1 = (metricsData.macroF1 * 100).toFixed(1);
  el.metricsBar.innerHTML = `
    <div class="metric-item">
      <span class="metric-label">Versi Model</span>
      <span class="metric-value">${metricsData.modelVersion}</span>
    </div>
    <div class="metric-item">
      <span class="metric-label">Sampel Uji</span>
      <span class="metric-value">${metricsData.testSamples}</span>
    </div>
    <div class="metric-item">
      <span class="metric-label">Accuracy</span>
      <span class="metric-value">${acc}%</span>
    </div>
    <div class="metric-item">
      <span class="metric-label">Macro F1</span>
      <span class="metric-value">${f1}%</span>
    </div>
  `;
}

function drawCenterCropToCanvas(img, size) {
  const canvas = el.cropCanvas;
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  const minSide = Math.min(img.naturalWidth, img.naturalHeight);
  const sx = (img.naturalWidth - minSide) / 2;
  const sy = (img.naturalHeight - minSide) / 2;

  ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
  return canvas;
}

async function runAnalysis() {
  if (!model || !labelsConfig || !el.previewImg.src) return;

  el.analyzeBtn.disabled = true;
  el.analyzeBtn.textContent = "Menganalisis...";

  try {
    const size = labelsConfig.inputSize || 224;
    const canvas = drawCenterCropToCanvas(el.previewImg, size);

    // Heuristik kondisi visual
    lastCondition = analyzeVisualCondition(canvas);

    // Inferensi TFJS (inputRange [0, 255] float32)
    const probs = tf.tidy(() => {
      const tensor = tf.browser
        .fromPixels(canvas)
        .toFloat()
        .expandDims(0);
      const output = model.predict(tensor);
      return output.dataSync();
    });

    const ranked = labelsConfig.classes
      .map((label, i) => ({ label, prob: probs[i] }))
      .sort((a, b) => b.prob - a.prob);

    lastPrediction = ranked;
    el.condSelect.value = lastCondition.suggestion;

    renderResults();
    el.resultSection.hidden = false;
  } catch (err) {
    console.error("Error saat analisis:", err);
    alert("Terjadi kesalahan saat menganalisis gambar.");
  } finally {
    el.analyzeBtn.disabled = false;
    el.analyzeBtn.textContent = "Analisis Sampah";
  }
}

function renderResults() {
  if (!lastPrediction || !lastCondition) return;

  const top = lastPrediction[0];
  const threshold = labelsConfig.confidenceThreshold || 0.65;

  el.predClass.textContent = top.label;
  el.predConfidence.textContent = `${(top.prob * 100).toFixed(1)}%`;

  if (top.prob < threshold) {
    el.confWarning.textContent = `Keyakinan model di bawah ambang (${Math.round(
      threshold * 100
    )}%). Wajib konfirmasi manual.`;
    el.confWarning.hidden = false;
  } else {
    el.confWarning.hidden = true;
  }

  el.probBars.innerHTML = lastPrediction
    .map(
      (item) => `
      <div class="prob-row">
        <span class="prob-label">${item.label}</span>
        <div class="prob-track">
          <div class="prob-fill" style="width: ${(item.prob * 100).toFixed(1)}%"></div>
        </div>
        <span class="prob-val">${(item.prob * 100).toFixed(1)}%</span>
      </div>
    `
    )
    .join("");

  el.condDetails.textContent = `Kecerahan: ${lastCondition.brightness.toFixed(
    1
  )} | Ketajaman (blurScore): ${lastCondition.blurScore.toFixed(
    1
  )} | Rasio kecokelatan: ${(lastCondition.brownRatio * 100).toFixed(1)}%`;

  if (lastCondition.warnings.length > 0) {
    el.condWarnings.textContent = `Peringatan kualitas foto: ${lastCondition.warnings.join(
      ", "
    )}.`;
    el.condWarnings.hidden = false;
  } else {
    el.condWarnings.hidden = true;
  }

  updateValuation();
}

function updateValuation() {
  if (!lastPrediction) return;
  const topClass = lastPrediction[0].label;
  const condKey = el.condSelect.value;
  const weightKg = Math.max(0.1, parseFloat(el.weightInput.value) || 1);

  const val = estimateValue(topClass, condKey, weightKg);
  if (!val) return;

  el.predName.textContent = `${val.name} — ${val.examples}`;
  el.valueOutput.textContent = formatRupiah(val.totalValue);
  el.valueDetail.textContent = `${formatRupiah(
    val.adjustedPricePerKg
  )} / kg × ${weightKg} kg (harga dasar bersih ${formatRupiah(
    val.basePricePerKg
  )}/kg)`;

  el.recAdvice.textContent = val.recyclable
    ? `Dapat didaur ulang. Disarankan: ${val.conditionLabel.toLowerCase()}.`
    : `Nilai daur ulang rendah (${topClass}). Pisahkan dari plastik bernilai tinggi atau kelola sebagai residu.`;
}

el.fileInput.addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = () => {
    el.previewImg.src = reader.result;
    el.previewImg.hidden = false;
    el.previewPlaceholder.hidden = true;
    el.analyzeBtn.disabled = !model;
    el.resultSection.hidden = true;
  };
  reader.readAsDataURL(file);
});

el.analyzeBtn.addEventListener("click", runAnalysis);
el.condSelect.addEventListener("change", updateValuation);
el.weightInput.addEventListener("input", updateValuation);

init();
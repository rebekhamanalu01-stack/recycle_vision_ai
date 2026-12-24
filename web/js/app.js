import {
  MODEL_BASE_URL,
  GEMINI_ENDPOINT,
  RESIN_CODES,
  PLASTIC_INFO,
  MANUAL_LABEL_ORDER,
  CONDITION_MULTIPLIERS,
} from "./config.js";
import { analyzeVisualCondition, prepareGeminiImage } from "./analysis.js";
import { estimateValue, formatRupiah } from "./valuation.js";

const $ = (id) => document.getElementById(id);
const KEY = "rv_history";
const pct = (x) => (x * 100).toFixed(1) + "%";
const esc = (s) => String(s ?? "")
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;");

let model = null;
let labels = null;
let photo = null;
let geminiImageDataUrl = null;
let pred = null;
let localPred = null;

const load = () => {
  try { return JSON.parse(localStorage.getItem(KEY)) || []; }
  catch { return []; }
};

const store = (list) => {
  try { localStorage.setItem(KEY, JSON.stringify(list)); }
  catch { alert("Riwayat tidak bisa disimpan di browser ini."); }
};

async function init() {
  fillSelects();
  renderHistory();
  try {
    labels = await (await fetch(`${MODEL_BASE_URL}/labels.json`)).json();
    model = await tf.loadGraphModel(`${MODEL_BASE_URL}/model.json`);
    $("status").textContent = "Model lokal siap · AI lanjutan tersedia";
    $("analyzeBtn").disabled = !photo;
  } catch (e) {
    console.error(e);
    $("status").textContent = "Model gagal dimuat, muat ulang halaman";
  }
  try {
    const m = await (await fetch(`${MODEL_BASE_URL}/metrics.json`)).json();
    $("metrics").textContent =
      `Model lokal (${m.modelVersion}) diuji pada ${m.testSamples} foto: ` +
      `akurasi ${pct(m.accuracy)}, macro precision ${pct(m.macroPrecision)}, ` +
      `macro recall ${pct(m.macroRecall)}, macro F1 ${pct(m.macroF1)}.`;
  } catch {
    $("metrics").textContent = "Data uji model lokal tidak tersedia.";
  }
}

function fillSelects() {
  $("finalLabel").innerHTML =
    '<option value="">Pilih jenis…</option>' +
    MANUAL_LABEL_ORDER.map((k) => {
      const code = RESIN_CODES[k] || "?";
      const label = k === "PE"
        ? `${code} - PE (Gabungan lokal: HDPE / LDPE)`
        : `${code} - ${k} (${PLASTIC_INFO[k].name})`;
      return `<option value="${k}">${label}</option>`;
    }).join("") +
    '<option value="LAIN">Lainnya / #7 / tidak yakin</option>';

  $("condSelect").innerHTML = Object.entries(CONDITION_MULTIPLIERS)
    .map(([k, c]) => `<option value="${k}">${c.label} (${Math.round(c.factor * 100)}%)</option>`)
    .join("");
}

function resetGeminiBox() {
  const info = $("geminiInfo");
  info.hidden = true;
  info.className = "note ai";
  info.textContent = "";
  const btn = $("geminiBtn");
  btn.disabled = false;
  btn.classList.remove("suggested");
  btn.textContent = "Verifikasi dengan AI Lanjutan (6 kode resin)";
}

async function pickPhoto(e) {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
    // Simpan foto penuh (tanpa crop kotak) untuk Gemini agar merek & kode #1-#6 terbaca
    geminiImageDataUrl = prepareGeminiImage(img, 1024, 0.82);

    // Center-crop 224x224 untuk model MobileNetV2 lokal dan preview
    const c = $("previewCanvas");
    const s = Math.min(img.naturalWidth, img.naturalHeight);
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(
      img,
      (img.naturalWidth - s) / 2,
      (img.naturalHeight - s) / 2,
      s,
      s,
      0,
      0,
      c.width,
      c.height
    );
  } catch {
    alert("Foto tidak bisa dibaca. Gunakan JPG, PNG, atau WebP.");
    return;
  } finally {
    URL.revokeObjectURL(url);
  }

  photo = $("previewCanvas");
  pred = null;
  localPred = null;
  photo.hidden = false;
  $("placeholder").hidden = true;
  $("result").hidden = true;
  $("empty").hidden = false;
  $("photoWarn").hidden = true;
  resetGeminiBox();
  $("analyzeBtn").disabled = !model;
}

function preprocessForLocalModel(canvas) {
  const raw = tf.browser.fromPixels(canvas).toFloat();
  // MobileNetV2 (rv-plastik-v2) mengharapkan rentang [-1, 1] via x / 127.5 - 1.0
  const range = Array.isArray(labels?.inputRange) ? labels.inputRange : [-1, 1];
  if (range[0] === -1 && range[1] === 1) {
    return raw.div(127.5).sub(1.0).expandDims(0);
  }
  if (range[0] === 0 && range[1] === 1) {
    return raw.div(255.0).expandDims(0);
  }
  return raw.expandDims(0);
}

function renderVerdict({ label, conf, sourceLabel, isAi = false, unknownText = "" }) {
  $("predClass").textContent = label === "UNKNOWN" ? "Belum pasti" : label;
  $("resinCode").textContent = RESIN_CODES[label] || "?";
  $("predName").textContent = label === "UNKNOWN"
    ? (unknownText || "Bukan 6 jenis utama / perlu cek manual")
    : (PLASTIC_INFO[label]?.name || "");
  $("predConf").textContent = typeof conf === "number" ? pct(conf) : "–";
  const badge = $("sourceBadge");
  badge.textContent = sourceLabel;
  badge.className = isAi ? "badge ai" : "badge";
}

function analyze() {
  if (!model || !photo) return;
  resetGeminiBox();

  const cond = analyzeVisualCondition(photo);
  const probs = tf.tidy(() => {
    const input = preprocessForLocalModel(photo);
    return Array.from(model.predict(input).dataSync());
  });

  const ranked = labels.classes
    .map((label, i) => ({ label, p: probs[i] }))
    .sort((a, b) => b.p - a.p);

  const top = ranked[0];
  const unsure = top.p < labels.confidenceThreshold;
  const isPeGroup = top.label === "PE";

  localPred = { label: top.label, p: top.p };
  pred = { label: top.label, p: top.p, source: "lokal" };

  renderVerdict({
    label: top.label,
    conf: top.p,
    sourceLabel: "Model lokal (4 kelompok)",
    isAi: false,
  });

  const warnEl = $("confWarn");
  if (unsure) {
    warnEl.textContent = "Model lokal kurang yakin. Gunakan AI Lanjutan untuk memecah ke 6 kode resin, atau cek kode angka di bawah kemasan.";
    warnEl.hidden = false;
  } else if (isPeGroup) {
    warnEl.textContent = "Model lokal mendeteksi kelompok PE (HDPE/LDPE). Gunakan AI Lanjutan untuk memisahkan kode #2 (HDPE) atau #4 (LDPE).";
    warnEl.hidden = false;
  } else {
    warnEl.hidden = true;
  }

  $("probs").innerHTML = ranked
    .map((r) => `<div class="prob"><span>${esc(r.label)}</span><i><b style="width:${pct(r.p)}"></b></i><span>${pct(r.p)}</span></div>`)
    .join("");

  $("finalLabel").value = unsure ? "" : top.label;
  $("condSelect").value = cond.suggestion;
  $("weightInput").value = "";

  $("photoWarn").textContent = `Foto ${cond.warnings.join(", ")}. Sebaiknya foto ulang.`;
  $("photoWarn").hidden = !cond.warnings.length;

  const btn = $("geminiBtn");
  btn.hidden = !geminiImageDataUrl;
  if (unsure || isPeGroup) {
    btn.classList.add("suggested");
    btn.textContent = isPeGroup && !unsure
      ? "Pisahkan HDPE / LDPE dengan AI Lanjutan"
      : "Verifikasi dengan AI Lanjutan (6 kode resin)";
  }

  $("empty").hidden = true;
  $("result").hidden = false;
  update();
}

async function verifyWithGemini() {
  if (!geminiImageDataUrl) return;
  const btn = $("geminiBtn");
  const info = $("geminiInfo");

  btn.disabled = true;
  btn.textContent = "Memeriksa 6 kode resin dengan AI lanjutan…";
  info.hidden = true;

  try {
    const res = await fetch(GEMINI_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        imageBase64: geminiImageDataUrl,
        mimeType: "image/jpeg",
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }

    const sixClasses = ["PET", "HDPE", "PVC", "LDPE", "PP", "PS"];
    const validKind = sixClasses.includes(data.jenis);
    const conf = typeof data.keyakinan === "number" ? data.keyakinan : null;

    if (validKind) {
      pred = { label: data.jenis, p: conf ?? 0, source: "gemini_hybrid" };
      renderVerdict({
        label: data.jenis,
        conf,
        sourceLabel: "AI lanjutan (6 kode resin)",
        isAi: true,
      });
      $("finalLabel").value = data.jenis;
    } else {
      pred = { label: "LAIN", p: conf ?? 0, source: "gemini_hybrid" };
      renderVerdict({
        label: "UNKNOWN",
        conf,
        sourceLabel: "AI lanjutan (perlu cek manual)",
        isAi: true,
      });
      $("finalLabel").value = "LAIN";
    }

    if (data.kondisi && CONDITION_MULTIPLIERS[data.kondisi]) {
      $("condSelect").value = data.kondisi;
    }

    $("confWarn").hidden = true;
    const kodeNote = data.kode_resin
      ? `Kode #${data.kode_resin}${data.kode_terbaca_langsung ? " terbaca di foto" : " (dugaan bentuk/kemasan)"}`
      : "Di luar 6 kode utama / belum pasti";

    info.className = validKind ? "note ai" : "note warn";
    info.textContent = `AI lanjutan: ${data.jenis === "UNKNOWN" ? "Belum pasti" : data.jenis} · ${kodeNote}. ${data.alasan || ""}`;
    info.hidden = false;

    btn.classList.remove("suggested");
    btn.textContent = "Periksa ulang dengan AI Lanjutan";
    update();
  } catch (err) {
    info.className = "note error";
    info.textContent = `AI lanjutan belum berhasil: ${err.message} Hasil model lokal tetap dapat dipakai atau dikoreksi manual.`;
    info.hidden = false;
    btn.textContent = "Coba lagi dengan AI Lanjutan";
  } finally {
    btn.disabled = false;
  }
}

function advise(type, cond) {
  if (!type) return "Pilih jenis plastik lebih dulu.";
  if (type === "LAIN") return "Cek kode resin pada kemasan (#7 / multilayer / campuran) dan pisahkan sementara.";
  if (type === "PVC") return "PVC (#3) perlu dipisahkan khusus — banyak bank sampah tidak menerimanya untuk daur ulang umum.";
  if (cond === "CONTAMINATED") return "Pisahkan sebagai residu. Jangan dicampur dengan plastik bersih.";
  if (cond === "DIRTY_LABELED") return "Cuci, keringkan, dan lepas label sebelum dijual.";
  if (!PLASTIC_INFO[type].recyclable) return "Nilai jual rendah. Pisahkan dan tanyakan apakah pengepul menerima.";
  return "Siap dikumpulkan untuk dijual ke pengepul.";
}

function current() {
  const type = $("finalLabel").value;
  const grams = parseFloat($("weightInput").value);
  const val = grams > 0 ? estimateValue(type, $("condSelect").value, grams / 1000) : null;
  return { type, grams, val, known: type === "LAIN" || Boolean(PLASTIC_INFO[type]) };
}

function update() {
  const { type, grams, val, known } = current();
  $("value").textContent = val ? formatRupiah(val.totalValue) : "–";
  $("priceDetail").textContent = val
    ? `${formatRupiah(val.adjustedPricePerKg)}/kg × ${grams} g`
    : (type === "PVC" ? "Referensi nilai Rp0 — cek penerimaan bank sampah/pengepul." : "");
  $("advice").textContent = advise(type, $("condSelect").value);
  $("saveBtn").disabled = !(pred && known && grams > 0);
  $("saveBtn").textContent = "Catat ke riwayat";
}

function save() {
  const { type, grams, val } = current();
  const list = load();
  list.push({
    time: new Date().toISOString(),
    ai: pred.label,
    localAi: localPred ? localPred.label : pred.label,
    source: pred.source || "lokal",
    conf: typeof pred.p === "number" ? pred.p : 0,
    type,
    cond: $("condSelect").value,
    grams,
    value: val ? val.totalValue : 0,
  });
  store(list);
  renderHistory();
  $("saveBtn").disabled = true;
  $("saveBtn").textContent = "Tercatat";
}

function renderHistory() {
  const list = load();
  $("rows").innerHTML = list.slice().reverse().map((r) => {
    const srcLabel = r.source === "gemini_hybrid" ? "AI lanjutan" : "Lokal";
    const corr = r.type === r.ai ? "tidak" : `ya, AI: ${esc(r.ai)}`;
    const condLabel = CONDITION_MULTIPLIERS[r.cond]?.label || esc(r.cond);
    return `<tr><td>${esc(new Date(r.time).toLocaleString("id-ID"))}</td><td>${esc(r.type)}</td><td>${srcLabel} · ${corr}</td><td>${condLabel}</td><td>${esc(r.grams)}</td><td>${formatRupiah(r.value || 0)}</td></tr>`;
  }).join("");
  const grams = list.reduce((a, r) => a + (Number(r.grams) || 0), 0);
  const value = list.reduce((a, r) => a + (Number(r.value) || 0), 0);
  $("summary").textContent = list.length
    ? `${list.length} benda, ${(grams / 1000).toFixed(3)} kg, estimasi ${formatRupiah(value)} (harga simulasi)`
    : "Belum ada catatan. Analisis satu foto lalu catat.";
  $("exportBtn").disabled = $("clearBtn").disabled = !list.length;
}

function exportCSV() {
  const csvCell = (v) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  const head = "waktu,sumber_ai,prediksi_lokal,prediksi_ai,confidence,jenis_akhir,kondisi,gram,nilai_simulasi_rp";
  const body = load().map((r) => [
    r.time,
    r.source || "lokal",
    r.localAi || r.ai,
    r.ai,
    (Number(r.conf) || 0).toFixed(3),
    r.type,
    r.cond,
    r.grams,
    r.value,
  ].map(csvCell).join(","));
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([[head, ...body].join("\n")], { type: "text/csv;charset=utf-8;" }));
  a.download = "riwayat_setoran.csv";
  a.click();
  URL.revokeObjectURL(a.href);
}

$("fileInput").addEventListener("change", pickPhoto);
$("cameraInput").addEventListener("change", pickPhoto);
$("analyzeBtn").addEventListener("click", analyze);
$("geminiBtn").addEventListener("click", verifyWithGemini);
["finalLabel", "condSelect"].forEach((id) => $(id).addEventListener("change", update));
$("weightInput").addEventListener("input", update);
$("saveBtn").addEventListener("click", save);
$("exportBtn").addEventListener("click", exportCSV);
$("clearBtn").addEventListener("click", () => {
  if (confirm("Hapus semua riwayat?")) { store([]); renderHistory(); }
});
init();

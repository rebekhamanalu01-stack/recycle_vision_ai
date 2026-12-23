import { MODEL_BASE_URL, PLASTIC_INFO, CONDITION_MULTIPLIERS } from "./config.js";
import { analyzeVisualCondition } from "./analysis.js";
import { estimateValue, formatRupiah } from "./valuation.js";

const $ = (id) => document.getElementById(id);
const KEY = "rv_history";
const RESIN = { PE: "2/4", PET: "1", PP: "5", PS: "6" };
const pct = (x) => (x * 100).toFixed(1) + "%";
let model, labels, photo = null, pred = null;

const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
const store = (list) => { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { alert("Riwayat tidak bisa disimpan di browser ini."); } };

async function init() {
  fillSelects();
  renderHistory();
  try {
    labels = await (await fetch(`${MODEL_BASE_URL}/labels.json`)).json();
    model = await tf.loadGraphModel(`${MODEL_BASE_URL}/model.json`);
    $("status").textContent = "Model siap";
    $("analyzeBtn").disabled = !photo;
  } catch (e) {
    console.error(e);
    $("status").textContent = "Model gagal dimuat, muat ulang halaman";
  }
  try {
    const m = await (await fetch(`${MODEL_BASE_URL}/metrics.json`)).json();
    $("metrics").textContent = `Diuji pada ${m.testSamples} foto: akurasi ${pct(m.accuracy)}, macro precision ${pct(m.macroPrecision)}, macro recall ${pct(m.macroRecall)}, macro F1 ${pct(m.macroF1)} (${m.modelVersion}).`;
  } catch { $("metrics").textContent = "Data uji tidak tersedia."; }
}

function fillSelects() {
  $("finalLabel").innerHTML = '<option value="">Pilih jenis…</option>' +
    Object.keys(PLASTIC_INFO).map((k) => `<option value="${k}">${k}</option>`).join("") +
    '<option value="LAIN">Lainnya / tidak yakin</option>';
  $("condSelect").innerHTML = Object.entries(CONDITION_MULTIPLIERS)
    .map(([k, c]) => `<option value="${k}">${c.label} (${c.factor * 100}%)</option>`).join("");
}

async function pickPhoto(e) {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  try { await img.decode(); }
  catch { alert("Foto tidak bisa dibaca. Gunakan JPG atau PNG."); return; }
  finally { URL.revokeObjectURL(url); }
  const c = $("previewCanvas");
  const s = Math.min(img.naturalWidth, img.naturalHeight);
  c.getContext("2d").drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, c.width, c.height);
  photo = c; pred = null;
  c.hidden = false;
  $("placeholder").hidden = true;
  $("result").hidden = true;
  $("empty").hidden = false;
  $("photoWarn").hidden = true;
  $("analyzeBtn").disabled = !model;
}

function analyze() {
  if (!model || !photo) return;
  const cond = analyzeVisualCondition(photo);
  const probs = tf.tidy(() => model.predict(tf.browser.fromPixels(photo).toFloat().expandDims(0)).dataSync());
  const ranked = labels.classes.map((label, i) => ({ label, p: probs[i] })).sort((a, b) => b.p - a.p);
  const top = ranked[0];
  const unsure = top.p < labels.confidenceThreshold;
  pred = top;

  $("predClass").textContent = top.label;
  $("resinCode").textContent = RESIN[top.label] || "?";
  $("predName").textContent = PLASTIC_INFO[top.label].name;
  $("predConf").textContent = pct(top.p);
  $("confWarn").hidden = !unsure;
  $("probs").innerHTML = ranked.map((r) =>
    `<div class="prob"><span>${r.label}</span><i><b style="width:${pct(r.p)}"></b></i><span>${pct(r.p)}</span></div>`).join("");
  $("finalLabel").value = unsure ? "" : top.label;
  $("condSelect").value = cond.suggestion;
  $("weightInput").value = "";
  $("photoWarn").textContent = `Foto ${cond.warnings.join(", ")}. Sebaiknya foto ulang.`;
  $("photoWarn").hidden = !cond.warnings.length;
  $("empty").hidden = true;
  $("result").hidden = false;
  update();
}

function advise(type, cond) {
  if (!type) return "Pilih jenis plastik lebih dulu.";
  if (type === "LAIN") return "Cek kode resin pada kemasan dan pisahkan sementara.";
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
  $("priceDetail").textContent = val ? `${formatRupiah(val.adjustedPricePerKg)}/kg × ${grams} g` : "";
  $("advice").textContent = advise(type, $("condSelect").value);
  $("saveBtn").disabled = !(pred && known && grams > 0);
  $("saveBtn").textContent = "Catat ke riwayat";
}

function save() {
  const { type, grams, val } = current();
  const list = load();
  list.push({ time: new Date().toISOString(), ai: pred.label, conf: pred.p, type,
    cond: $("condSelect").value, grams, value: val ? val.totalValue : 0 });
  store(list);
  renderHistory();
  $("saveBtn").disabled = true;
  $("saveBtn").textContent = "Tercatat";
}

function renderHistory() {
  const list = load();
  $("rows").innerHTML = list.slice().reverse().map((r) =>
    `<tr><td>${new Date(r.time).toLocaleString("id-ID")}</td><td>${r.type}</td><td>${r.type === r.ai ? "tidak" : "ya, AI: " + r.ai}</td><td>${CONDITION_MULTIPLIERS[r.cond].label}</td><td>${r.grams}</td><td>${formatRupiah(r.value)}</td></tr>`).join("");
  const grams = list.reduce((a, r) => a + r.grams, 0);
  const value = list.reduce((a, r) => a + r.value, 0);
  $("summary").textContent = list.length
    ? `${list.length} benda, ${(grams / 1000).toFixed(3)} kg, estimasi ${formatRupiah(value)} (harga simulasi)`
    : "Belum ada catatan. Analisis satu foto lalu catat.";
  $("exportBtn").disabled = $("clearBtn").disabled = !list.length;
}

function exportCSV() {
  const head = "waktu,prediksi_ai,confidence,jenis_akhir,kondisi,gram,nilai_simulasi_rp";
  const body = load().map((r) => [r.time, r.ai, r.conf.toFixed(3), r.type, r.cond, r.grams, r.value].join(","));
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([[head, ...body].join("\n")], { type: "text/csv" }));
  a.download = "riwayat_setoran.csv";
  a.click();
  URL.revokeObjectURL(a.href);
}

$("fileInput").addEventListener("change", pickPhoto);
$("cameraInput").addEventListener("change", pickPhoto);
$("analyzeBtn").addEventListener("click", analyze);
["finalLabel", "condSelect"].forEach((id) => $(id).addEventListener("change", update));
$("weightInput").addEventListener("input", update);
$("saveBtn").addEventListener("click", save);
$("exportBtn").addEventListener("click", exportCSV);
$("clearBtn").addEventListener("click", () => { if (confirm("Hapus semua riwayat?")) { store([]); renderHistory(); } });
init();

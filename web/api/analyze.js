module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method tidak diizinkan." });
  }

  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  const modelRaw = (process.env.GEMINI_MODEL || "").trim();
  const model = modelRaw.replace(/^models\//, "");

  if (!apiKey || !model) {
    return res.status(500).json({
      error: "GEMINI_API_KEY atau GEMINI_MODEL belum diatur di Vercel Environment Variables (lalu Redeploy).",
    });
  }

  try {
    const body = typeof req.body === "string"
      ? JSON.parse(req.body || "{}")
      : (req.body || {});
    const { imageBase64, mimeType = "image/jpeg" } = body;

    if (!imageBase64 || typeof imageBase64 !== "string") {
      return res.status(400).json({ error: "Foto tidak ditemukan pada permintaan." });
    }

    const allowedMime = ["image/jpeg", "image/png", "image/webp"];
    const safeMime = allowedMime.includes(mimeType) ? mimeType : "image/jpeg";
    const cleanBase64 = imageBase64.includes(",")
      ? imageBase64.split(",")[1]
      : imageBase64;

    if (cleanBase64.length > 5_500_000) {
      return res.status(413).json({ error: "Ukuran foto terlalu besar. Coba ambil ulang dengan resolusi lebih kecil." });
    }

    const prompt = [
      "Kamu adalah asisten pemilahan sampah plastik untuk bank sampah di Indonesia.",
      "Analisis objek plastik UTAMA pada foto ini berdasarkan 6 kode resin standar (1-6):",
      "- PET (kode 1): botol air mineral/minuman bening atau berwarna transparan (misalnya air mineral, teh, isotonik/Pocari, soda), wadah bening kaku.",
      "- HDPE (kode 2): botol plastik tebal buram/solid (botol sampo, deterjen, sabun cair, susu), jerigen, tutup botol keras.",
      "- PVC (kode 3): pipa paralon, selang, isolasi/kabel, kemasan blister obat/mainan kaku tertentu, botol berkode 3.",
      "- LDPE (kode 4): kantong kresek, plastik wrap/pembungkus lentur, botol peras lunak, kantong bening tipis lentur.",
      "- PP (kode 5): cup minuman (gelas kopi/boba/air gelas), wadah makan thinwall/food container, sedotan, ember/gayung.",
      "- PS (kode 6): kotak/mangkuk/gelas styrofoam, sendok/garpu/pisau plastik sekali pakai, gelas plastik kaku tipis bening/putih, cup puding/yoghurt kaku.",
      "- UNKNOWN: jika bukan plastik, terlalu gelap/blur/tertutup, kode #7 (OTHER), atau kemasan multilayer/foil metalized (bungkus mie/snack).",
      "Panduan penting:",
      "1. Bila terlihat merek minuman/kemasan Indonesia yang jelas, gunakan pengetahuan umum jenis kemasannya.",
      "2. Tentukan kode_terbaca_langsung = true HANYA jika simbol/angka segitiga daur ulang benar-benar terbaca di foto; bila disimpulkan dari bentuk/merek, isi false.",
      "3. Tentukan kondisi:",
      '   - "CLEAN": bersih, kosong, kering, tanpa label penuh/sisa kotoran.',
      '   - "DIRTY_LABELED": masih ada label/stiker besar, basah, atau sedikit sisa isi/minyak.',
      '   - "CONTAMINATED": sangat kotor, penuh sisa makanan/lumpur/oli/cat.',
      "4. Jika benda polos tanpa merek/kode sehingga sulit dipastikan antara HDPE/PP/PS, turunkan nilai keyakinan dan jelaskan agar petugas memeriksa kode di bagian bawah kemasan.",
      "5. Jawab HANYA dalam JSON valid tanpa teks tambahan:",
      "{",
      '  "jenis": "PET" | "HDPE" | "PVC" | "LDPE" | "PP" | "PS" | "UNKNOWN",',
      '  "kondisi": "CLEAN" | "DIRTY_LABELED" | "CONTAMINATED",',
      '  "kode_terbaca_langsung": true | false,',
      '  "keyakinan": 0.0,',
      '  "alasan": "1 kalimat singkat Bahasa Indonesia yang praktis untuk petugas (khusus PVC, sebutkan agar dipisahkan karena banyak bank sampah tidak menerimanya)."',
      "}",
    ].join("\n");

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);

    let apiRes;
    try {
      apiRes = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                {
                  inlineData: {
                    mimeType: safeMime,
                    data: cleanBase64,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: "application/json",
          },
        }),
      });
    } finally {
      clearTimeout(timer);
    }

    if (!apiRes.ok) {
      const errText = await apiRes.text();
      if (apiRes.status === 429) {
        return res.status(429).json({
          error: "Batas permintaan AI lanjutan sementara tercapai. Tunggu sebentar lalu coba lagi, atau pilih jenis secara manual.",
        });
      }
      return res.status(apiRes.status).json({
        error: `Gagal menghubungi Gemini API (HTTP ${apiRes.status}). Cek GEMINI_API_KEY dan GEMINI_MODEL di Vercel.`,
        detail: errText.slice(0, 300),
      });
    }

    const data = await apiRes.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const rawText = parts
      .filter((p) => !p.thought && typeof p.text === "string")
      .map((p) => p.text)
      .join("")
      .trim();

    if (!rawText) {
      return res.status(502).json({
        error: "Respons AI lanjutan kosong. Coba foto ulang atau pilih jenis secara manual.",
      });
    }

    const cleaned = rawText
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/```$/i, "")
      .trim();
    const parsed = JSON.parse(cleaned);

    const KODE_RESIN = {
      PET: "1",
      HDPE: "2",
      PVC: "3",
      LDPE: "4",
      PP: "5",
      PS: "6",
    };

    const jenisRaw = String(parsed.jenis || "").toUpperCase().trim();
    const jenis = Object.prototype.hasOwnProperty.call(KODE_RESIN, jenisRaw)
      ? jenisRaw
      : "UNKNOWN";

    const condRaw = String(parsed.kondisi || "").toUpperCase().trim();
    let kondisi = "DIRTY_LABELED";
    if (condRaw === "CLEAN" || condRaw === "BERSIH") {
      kondisi = "CLEAN";
    } else if (condRaw === "CONTAMINATED" || condRaw === "TERKONTAMINASI") {
      kondisi = "CONTAMINATED";
    }

    const keyakinanNum = Number(parsed.keyakinan);
    const keyakinan = Number.isFinite(keyakinanNum)
      ? Math.min(1, Math.max(0, keyakinanNum))
      : null;

    return res.status(200).json({
      jenis,
      kondisi,
      kode_resin: KODE_RESIN[jenis] || null,
      kode_terbaca_langsung: Boolean(parsed.kode_terbaca_langsung),
      keyakinan,
      alasan: String(parsed.alasan || "Periksa kode angka di bawah kemasan untuk memastikan.").trim(),
      model,
    });
  } catch (err) {
    const isAbort = err && err.name === "AbortError";
    return res.status(isAbort ? 504 : 500).json({
      error: isAbort
        ? "Koneksi ke AI lanjutan melewati batas waktu. Cek internet atau pilih jenis manual."
        : "Terjadi kesalahan saat memproses foto dengan AI lanjutan.",
      detail: err ? String(err.message || err) : "",
    });
  }
};

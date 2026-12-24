export const MODEL_BASE_URL = "./model";
export const GEMINI_ENDPOINT = "/api/analyze";

export const RESIN_CODES = {
  PET: "1",
  HDPE: "2",
  PVC: "3",
  LDPE: "4",
  PP: "5",
  PS: "6",
  PE: "2/4",
  LAIN: "?",
  UNKNOWN: "?",
};

export const PLASTIC_INFO = {
  PET: {
    name: "Polyethylene Terephthalate",
    examples: "Botol air mineral, minuman isotonik, teh, soda bening",
    pricePerKg: 4500,
    recyclable: true,
  },
  HDPE: {
    name: "High-Density Polyethylene",
    examples: "Botol sampo, deterjen, sabun cair, botol susu, jerigen",
    pricePerKg: 4000,
    recyclable: true,
  },
  PVC: {
    name: "Polyvinyl Chloride",
    examples: "Pipa paralon, selang, isolasi kabel, blister obat tertentu",
    pricePerKg: 0,
    recyclable: false,
    note: "Banyak bank sampah tidak menerima atau memisahkan PVC secara khusus.",
  },
  LDPE: {
    name: "Low-Density Polyethylene",
    examples: "Kantong kresek, plastik pembungkus lentur, botol peras lunak",
    pricePerKg: 2500,
    recyclable: true,
  },
  PP: {
    name: "Polypropylene",
    examples: "Cup minuman, wadah makan thinwall, sedotan, tutup botol",
    pricePerKg: 3000,
    recyclable: true,
  },
  PS: {
    name: "Polystyrene",
    examples: "Wadah styrofoam, kotak makanan sekali pakai, sendok plastik kaku",
    pricePerKg: 1000,
    recyclable: false,
  },
  PE: {
    name: "Polyethylene (gabungan HDPE / LDPE)",
    examples: "Kelompok gabungan model lokal — gunakan AI lanjutan atau cek kode #2/#4",
    pricePerKg: 3500,
    recyclable: true,
  },
};

export const MANUAL_LABEL_ORDER = ["PET", "HDPE", "PVC", "LDPE", "PP", "PS", "PE"];

export const CONDITION_MULTIPLIERS = {
  CLEAN: { label: "Bersih & Siap Daur Ulang", factor: 1.0, badge: "success" },
  DIRTY_LABELED: { label: "Kotor / Berlabel", factor: 0.7, badge: "warning" },
  CONTAMINATED: { label: "Terkontaminasi Berat", factor: 0.25, badge: "danger" },
};

export const HEURISTIC_THRESHOLDS = {
  dark: 60,
  bright: 210,
  blur: 60,
  dirtyBrownRatio: 0.12,
  contaminatedBrownRatio: 0.35,
};

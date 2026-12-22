export const MODEL_BASE_URL = "./model";

export const PLASTIC_INFO = {
  PE: {
    name: "Polyethylene (HDPE / LDPE)",
    examples: "Botol susu, jerigen, botol sampo, kantong plastik",
    pricePerKg: 3500, // Estimasi Rupiah per kg (dapat disesuaikan)
    recyclable: true,
  },
  PET: {
    name: "Polyethylene Terephthalate",
    examples: "Botol air mineral, botol minuman bersoda bening",
    pricePerKg: 4500,
    recyclable: true,
  },
  PP: {
    name: "Polypropylene",
    examples: "Gelas minuman kemasan, wadah makanan, tutup botol",
    pricePerKg: 3000,
    recyclable: true,
  },
  PS: {
    name: "Polystyrene",
    examples: "Wadah styrofoam, kotak makanan sekali pakai, sendok plastik",
    pricePerKg: 1000,
    recyclable: false,
  },
};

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
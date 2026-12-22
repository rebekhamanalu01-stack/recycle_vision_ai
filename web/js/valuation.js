import { PLASTIC_INFO, CONDITION_MULTIPLIERS } from "./config.js";

export function estimateValue(plasticClass, conditionKey, weightKg = 1) {
  const info = PLASTIC_INFO[plasticClass];
  const cond = CONDITION_MULTIPLIERS[conditionKey] || CONDITION_MULTIPLIERS.CLEAN;

  if (!info) return null;

  const unitPrice = Math.round(info.pricePerKg * cond.factor);
  const totalValue = Math.round(unitPrice * weightKg);

  return {
    plasticClass,
    name: info.name,
    examples: info.examples,
    recyclable: info.recyclable,
    conditionLabel: cond.label,
    conditionBadge: cond.badge,
    basePricePerKg: info.pricePerKg,
    adjustedPricePerKg: unitPrice,
    totalValue,
    weightKg,
  };
}

export function formatRupiah(amount) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(amount);
}
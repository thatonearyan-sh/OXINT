/**
 * Offline Indian PAN (Permanent Account Number) structural validation & decoding.
 * Ported directly from /Users/aryan/AryanTools/lookups/pan/pan_lookup.py.
 */

export const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

export interface HolderTypeInfo {
  code: string;
  full: string;
  short: string;
  taxNotes: string[];
}

export const HOLDER_TYPES: Record<string, HolderTypeInfo> = {
  A: {
    code: "A",
    full: "Association of Persons (AOP)",
    short: "AOP",
    taxNotes: [
      "Taxed at maximum marginal rate (MMR) unless members' shares are determinate",
      "If shares are determinate, income is taxed in hands of members",
      "Surcharge applicable above ₹50 lakh income",
    ],
  },
  B: {
    code: "B",
    full: "Body of Individuals (BOI)",
    short: "BOI",
    taxNotes: [
      "Taxed at maximum marginal rate (MMR) unless members' shares are determinate",
      "Similar treatment as AOP for tax purposes",
      "Surcharge applicable above ₹50 lakh income",
    ],
  },
  C: {
    code: "C",
    full: "Company",
    short: "Company",
    taxNotes: [
      "Domestic Company: 22% (Sec 115BAA) or 25% (turnover ≤ ₹400 Cr) or 30%",
      "New manufacturing companies: 15% (Sec 115BAB) if incorporated after 01-Oct-2019",
      "MAT applicable at 15% on book profits (if not opting 115BAA/BAB)",
      "Dividend Distribution Tax abolished — dividends taxable in hands of shareholders",
    ],
  },
  F: {
    code: "F",
    full: "Firm (Partnership)",
    short: "Firm",
    taxNotes: [
      "Taxed at slab rates similar to individuals (no basic exemption for firms)",
      "Flat rate of 30% on total income",
      "Partners' remuneration & interest deductible subject to Sec 40(b) limits",
    ],
  },
  G: {
    code: "G",
    full: "Government Agency",
    short: "Government",
    taxNotes: [
      "Government entities generally exempt under various provisions",
      "Specific exemptions under Sec 10 & Sec 11",
      "May be required to deduct TDS on payments",
    ],
  },
  H: {
    code: "H",
    full: "Hindu Undivided Family (HUF)",
    short: "HUF",
    taxNotes: [
      "Taxed at individual slab rates with basic exemption of ₹3,00,000 (new regime)",
      "Sec 80C deductions available up to ₹1.5 lakh",
      "Partial partition not recognized under Income Tax Act post-1970",
    ],
  },
  J: {
    code: "J",
    full: "Artificial Juridical Person",
    short: "AJP",
    taxNotes: [
      "Taxed at maximum marginal rate (MMR)",
      "No basic exemption limit available",
      "Includes statutory corporations, bar councils, etc.",
    ],
  },
  L: {
    code: "L",
    full: "Local Authority",
    short: "Local Auth",
    taxNotes: [
      "Taxed at maximum marginal rate (MMR)",
      "Exemption available under Sec 10(20) for income from municipal taxes",
      "Includes municipal corporations, panchayats, cantonment boards",
    ],
  },
  P: {
    code: "P",
    full: "Individual (Person)",
    short: "Individual",
    taxNotes: [
      "New Tax Regime (Default AY 2024-25): ₹0-3L → Nil | ₹3-7L → 5% | ₹7-10L → 10% | ₹10-12L → 15% | ₹12-15L → 20% | Above ₹15L → 30%",
      "Old Regime: ₹0-2.5L → Nil | ₹2.5-5L → 5% | ₹5-10L → 20% | Above ₹10L → 30%",
      "Rebate u/s 87A: Up to ₹25,000 (new regime, income ≤ ₹7L)",
      "Standard deduction: ₹50,000 for salaried individuals",
    ],
  },
  T: {
    code: "T",
    full: "Trust",
    short: "Trust",
    taxNotes: [
      "If registered u/s 12A/12AA: Exempt on income applied to charitable purposes",
      "Must apply 85% of income for charitable/religious purposes",
      "Anonymous donations taxed at 30% (Sec 115BBC)",
      "If not registered: Taxed at maximum marginal rate",
    ],
  },
};

export const AY_REFERENCE_ITEMS: { label: string; value: string }[] = [
  { label: "Assessment Year", value: "2024-25 (FY 2023-24)" },
  { label: "ITR Deadline (Non-Audit)", value: "31st July 2024" },
  { label: "Belated / Revised Return", value: "31st December 2024" },
  { label: "Audit Cases Filing", value: "31st October 2024" },
  { label: "Default Regime", value: "New Tax Regime (AY 2024-25+)" },
  { label: "Surcharge", value: "10% (₹50L–1Cr) | 15% (₹1–2Cr) | 25% (₹2–5Cr) | 37% (>₹5Cr)" },
  { label: "Health & Education Cess", value: "4% on tax + surcharge" },
];

export interface PanAnalysis {
  pan: string;
  formatted: string;
  alphaSeries: string;
  holderTypeCode: string;
  holderTypeFull: string;
  holderTypeShort: string;
  nameChar: string;
  nameMeaning: string;
  numericPart: string;
  checkDigit: string;
  taxNotes: string[];
  surnameHint?: string;
}

export interface PanParseOutcome {
  ok: boolean;
  input: string;
  analysis?: PanAnalysis;
  error?: string;
}

/** Validate and structurally decode a 10-character Indian PAN string. */
export function analyzePan(rawInput: string): PanParseOutcome {
  const pan = rawInput.trim().replace(/[-\s]/g, "").toUpperCase();

  if (!pan) {
    return { ok: false, input: rawInput, error: "PAN number cannot be empty." };
  }

  if (pan.length !== 10) {
    return {
      ok: false,
      input: pan,
      error: `PAN must be exactly 10 characters (got ${pan.length}). Expected format: ABCDE1234F`,
    };
  }

  if (!PAN_REGEX.test(pan)) {
    return {
      ok: false,
      input: pan,
      error: "Invalid PAN format. Expected 5 uppercase letters + 4 digits + 1 uppercase letter (e.g. ABCPD1234E).",
    };
  }

  const fourthChar = pan[3];
  const holder = HOLDER_TYPES[fourthChar];
  if (!holder) {
    return {
      ok: false,
      input: pan,
      error: `Invalid holder type code '${fourthChar}' at position 4. Valid codes: ${Object.keys(HOLDER_TYPES).sort().join(", ")}.`,
    };
  }

  const alphaSeries = pan.slice(0, 3);
  const nameChar = pan[4];
  const numericPart = pan.slice(5, 9);
  const checkDigit = pan[9];

  const nameMeaning =
    fourthChar === "P"
      ? "First letter of holder's surname"
      : "First letter of entity / organization name";

  return {
    ok: true,
    input: pan,
    analysis: {
      pan,
      formatted: `${pan.slice(0, 5)}-${numericPart}-${checkDigit}`,
      alphaSeries,
      holderTypeCode: fourthChar,
      holderTypeFull: holder.full,
      holderTypeShort: holder.short,
      nameChar,
      nameMeaning,
      numericPart,
      checkDigit,
      taxNotes: holder.taxNotes,
      surnameHint:
        fourthChar === "P"
          ? `For individuals, 5th character '${nameChar}' indicates the holder's surname initial.`
          : undefined,
    },
  };
}

export function isLikelyPan(raw: string): boolean {
  const clean = raw.trim().replace(/[-\s]/g, "").toUpperCase();
  return PAN_REGEX.test(clean);
}

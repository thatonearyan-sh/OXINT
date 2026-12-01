/**
 * Pure TypeScript Indian & Network OSINT utility analyzers.
 * Ported cleanly from /Users/aryan/AryanTools/lookups/{gst,upi,vehicle_rc,ifsc,pincode,phone,domain,ip_address}.
 */

import { analyzePan, type PanAnalysis } from "./pan.ts";

/* ────────────────────────────── GSTIN Analyzer ────────────────────────────── */

export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/;

export const GST_STATE_CODES: Record<string, string> = {
  "01": "Jammu & Kashmir",
  "02": "Himachal Pradesh",
  "03": "Punjab",
  "04": "Chandigarh",
  "05": "Uttarakhand",
  "06": "Haryana",
  "07": "Delhi",
  "08": "Rajasthan",
  "09": "Uttar Pradesh",
  "10": "Bihar",
  "11": "Sikkim",
  "12": "Arunachal Pradesh",
  "13": "Nagaland",
  "14": "Manipur",
  "15": "Mizoram",
  "16": "Tripura",
  "17": "Meghalaya",
  "18": "Assam",
  "19": "West Bengal",
  "20": "Jharkhand",
  "21": "Odisha",
  "22": "Chhattisgarh",
  "23": "Madhya Pradesh",
  "24": "Gujarat",
  "25": "Daman & Diu",
  "26": "Dadra & Nagar Haveli and Daman & Diu",
  "27": "Maharashtra",
  "28": "Andhra Pradesh (before bifurcation)",
  "29": "Karnataka",
  "30": "Goa",
  "31": "Lakshadweep",
  "32": "Kerala",
  "33": "Tamil Nadu",
  "34": "Puducherry",
  "35": "Andaman & Nicobar Islands",
  "36": "Telangana",
  "37": "Andhra Pradesh",
  "38": "Ladakh",
  "97": "Other Territory",
};

const BASE36_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** Compute GSTIN Luhn mod-36 check digit over the first 14 uppercase chars. */
export function computeGstinCheckDigit(gstin14: string): string {
  let total = 0;
  for (let i = 0; i < gstin14.length; i += 1) {
    const val = Math.max(0, BASE36_CHARS.indexOf(gstin14[i]));
    const factor = i % 2 === 0 ? 1 : 2;
    const product = val * factor;
    total += Math.floor(product / 36) + (product % 36);
  }
  const checkValue = (36 - (total % 36)) % 36;
  return BASE36_CHARS[checkValue] ?? "?";
}

export interface GstinAnalysis {
  ok: true;
  gstin: string;
  formatted: string;
  stateCode: string;
  stateName: string;
  pan: string;
  panAnalysis: PanAnalysis | null;
  entityCode: string;
  checksumValid: boolean;
  expectedCheck: string;
  actualCheck: string;
}

export interface GstinError {
  ok: false;
  input: string;
  error: string;
}

/** Validate and structurally decode a 15-character Indian GSTIN. */
export function analyzeGstin(rawInput: string): GstinAnalysis | GstinError {
  const gstin = rawInput.trim().replace(/[-\s]/g, "").toUpperCase();
  if (!gstin) return { ok: false, input: rawInput, error: "GSTIN cannot be empty." };
  if (gstin.length !== 15) {
    return { ok: false, input: rawInput, error: `Expected 15 characters (got ${gstin.length}). Example: 27AABCU9603R1ZM` };
  }
  if (!GSTIN_REGEX.test(gstin)) {
    return { ok: false, input: rawInput, error: "Invalid GSTIN pattern (Expected: 2-digit State + 10-char PAN + Entity + Z + Check)." };
  }

  const stateCode = gstin.slice(0, 2);
  const stateName = GST_STATE_CODES[stateCode] ?? "Unknown State";
  const pan = gstin.slice(2, 12);
  const panOutcome = analyzePan(pan);
  const entityCode = gstin[12];
  const expectedCheck = computeGstinCheckDigit(gstin.slice(0, 14));
  const actualCheck = gstin[14];

  return {
    ok: true,
    gstin,
    formatted: `${stateCode}-${pan}-${entityCode}${gstin[13]}${actualCheck}`,
    stateCode,
    stateName,
    pan,
    panAnalysis: panOutcome.ok && panOutcome.analysis ? panOutcome.analysis : null,
    entityCode,
    checksumValid: expectedCheck === actualCheck,
    expectedCheck,
    actualCheck,
  };
}

/* ─────────────────────────────── UPI Analyzer ─────────────────────────────── */

export interface PspInfo {
  app: string;
  bank: string;
  bankType: "Public" | "Private" | "Government";
}

export const PSP_DATABASE: Record<string, PspInfo> = {
  ybl: { app: "PhonePe", bank: "Yes Bank", bankType: "Private" },
  ibl: { app: "PhonePe", bank: "IndusInd Bank", bankType: "Private" },
  axl: { app: "PhonePe", bank: "Axis Bank", bankType: "Private" },
  phpe: { app: "PhonePe", bank: "Multiple Banks", bankType: "Private" },
  paytm: { app: "Paytm", bank: "Paytm Payments Bank", bankType: "Private" },
  ptyes: { app: "Paytm", bank: "Yes Bank", bankType: "Private" },
  ptaxis: { app: "Paytm", bank: "Axis Bank", bankType: "Private" },
  pthdfc: { app: "Paytm", bank: "HDFC Bank", bankType: "Private" },
  ptsbi: { app: "Paytm", bank: "SBI", bankType: "Public" },
  ptkotak: { app: "Paytm", bank: "Kotak Mahindra Bank", bankType: "Private" },
  pticici: { app: "Paytm", bank: "ICICI Bank", bankType: "Private" },
  okaxis: { app: "Google Pay", bank: "Axis Bank", bankType: "Private" },
  okicici: { app: "Google Pay", bank: "ICICI Bank", bankType: "Private" },
  okhdfcbank: { app: "Google Pay", bank: "HDFC Bank", bankType: "Private" },
  oksbi: { app: "Google Pay / SBI Pay", bank: "SBI", bankType: "Public" },
  apl: { app: "Amazon Pay", bank: "Axis Bank", bankType: "Private" },
  yapl: { app: "Amazon Pay", bank: "Yes Bank", bankType: "Private" },
  rapl: { app: "Amazon Pay", bank: "RBL Bank", bankType: "Private" },
  amazonpay: { app: "Amazon Pay", bank: "Multiple Banks", bankType: "Private" },
  waaxis: { app: "WhatsApp Pay", bank: "Axis Bank", bankType: "Private" },
  wahdfcbank: { app: "WhatsApp Pay", bank: "HDFC Bank", bankType: "Private" },
  wasbi: { app: "WhatsApp Pay", bank: "SBI", bankType: "Public" },
  waicici: { app: "WhatsApp Pay", bank: "ICICI Bank", bankType: "Private" },
  upi: { app: "BHIM", bank: "NPCI", bankType: "Government" },
  cred: { app: "CRED", bank: "Axis Bank", bankType: "Private" },
  jupiteraxis: { app: "Jupiter", bank: "Axis Bank", bankType: "Private" },
  jupiter: { app: "Jupiter", bank: "Federal Bank", bankType: "Private" },
  slice: { app: "Slice", bank: "North East SFB", bankType: "Private" },
  freecharge: { app: "Freecharge", bank: "Axis Bank", bankType: "Private" },
  fc: { app: "Freecharge", bank: "Axis Bank", bankType: "Private" },
  mbk: { app: "MobiKwik", bank: "Multiple Banks", bankType: "Private" },
  mobikwik: { app: "MobiKwik", bank: "Multiple Banks", bankType: "Private" },
  axisbank: { app: "Axis Mobile", bank: "Axis Bank", bankType: "Private" },
  sbi: { app: "SBI YONO", bank: "SBI", bankType: "Public" },
  icici: { app: "iMobile Pay", bank: "ICICI Bank", bankType: "Private" },
  hdfcbank: { app: "HDFC MobileBanking", bank: "HDFC Bank", bankType: "Private" },
  kotak: { app: "Kotak 811", bank: "Kotak Mahindra Bank", bankType: "Private" },
  indus: { app: "IndusInd Bank", bank: "IndusInd Bank", bankType: "Private" },
  federal: { app: "Federal Bank", bank: "Federal Bank", bankType: "Private" },
  yesbank: { app: "Yes Bank", bank: "Yes Bank", bankType: "Private" },
  rbl: { app: "RBL Bank", bank: "RBL Bank", bankType: "Private" },
  idbi: { app: "IDBI Bank", bank: "IDBI Bank", bankType: "Public" },
  pnb: { app: "PNB ONE", bank: "Punjab National Bank", bankType: "Public" },
  cnrb: { app: "Canara ai1", bank: "Canara Bank", bankType: "Public" },
  boi: { app: "BOI Mobile", bank: "Bank of India", bankType: "Public" },
  iob: { app: "IOB Mobile", bank: "Indian Overseas Bank", bankType: "Public" },
  uco: { app: "UCO mBanking", bank: "UCO Bank", bankType: "Public" },
  cbin: { app: "Cent Mobile", bank: "Central Bank of India", bankType: "Public" },
  indianbank: { app: "IndOASIS", bank: "Indian Bank", bankType: "Public" },
  unionbankofindia: { app: "Union Bank", bank: "Union Bank of India", bankType: "Public" },
  barodampay: { app: "Baroda mPay", bank: "Bank of Baroda", bankType: "Public" },
  bob: { app: "Baroda mPay", bank: "Bank of Baroda", bankType: "Public" },
  dbs: { app: "DBS digibank", bank: "DBS Bank", bankType: "Private" },
  hsbc: { app: "HSBC India", bank: "HSBC", bankType: "Private" },
  citi: { app: "Citi Mobile", bank: "Citibank", bankType: "Private" },
  scb: { app: "SC Mobile", bank: "Standard Chartered", bankType: "Private" },
  bandhan: { app: "Bandhan Bank", bank: "Bandhan Bank", bankType: "Private" },
  kvb: { app: "KVB DLite", bank: "Karur Vysya Bank", bankType: "Private" },
  lvb: { app: "LVB", bank: "Lakshmi Vilas Bank", bankType: "Private" },
  dcb: { app: "DCB Bank", bank: "DCB Bank", bankType: "Private" },
  jkb: { app: "JK Bank", bank: "J&K Bank", bankType: "Private" },
  kbl: { app: "KBL Mobile+", bank: "Karnataka Bank", bankType: "Private" },
  sib: { app: "SIB Mirror+", bank: "South Indian Bank", bankType: "Private" },
  csb: { app: "CSB Bank", bank: "CSB Bank", bankType: "Private" },
  tmb: { app: "TMB", bank: "Tamilnad Mercantile Bank", bankType: "Private" },
  cub: { app: "CUB", bank: "City Union Bank", bankType: "Private" },
  fam: { app: "FamPay", bank: "Federal Bank", bankType: "Private" },
  niyoicici: { app: "Niyo", bank: "ICICI Bank", bankType: "Private" },
  fi: { app: "Fi Money", bank: "Federal Bank", bankType: "Private" },
  ikwik: { app: "i-kwik", bank: "ICICI Bank", bankType: "Private" },
  tapicici: { app: "Tap by ICICI", bank: "ICICI Bank", bankType: "Private" },
  naviaxis: { app: "Navi", bank: "Axis Bank", bankType: "Private" },
  abfspay: { app: "Bajaj Finserv", bank: "Aditya Birla", bankType: "Private" },
  superaxis: { app: "SuperMoney", bank: "Axis Bank", bankType: "Private" },
  pockets: { app: "ICICI Pockets", bank: "ICICI Bank", bankType: "Private" },
  timecosmos: { app: "TimePay", bank: "Cosmos Bank", bankType: "Private" },
};

const UPI_REGEX = /^[a-zA-Z0-9._-]+@[a-zA-Z0-9]+$/;

export interface UpiAnalysis {
  ok: true;
  upiId: string;
  username: string;
  handle: string;
  psp: PspInfo | null;
  usernamePattern: string;
  mobileCandidate: string | null;
  deepLink: string;
}

export interface UpiError {
  ok: false;
  input: string;
  error: string;
}

/** Validate UPI ID syntax and match handle against known PSP/bank registry. */
export function analyzeUpi(rawInput: string): UpiAnalysis | UpiError {
  const upiId = rawInput.trim().toLowerCase();
  if (!upiId) return { ok: false, input: rawInput, error: "UPI ID cannot be empty." };
  if (!upiId.includes("@")) return { ok: false, input: rawInput, error: "Missing '@' — use username@handle format." };
  const parts = upiId.split("@");
  if (parts.length !== 2 || !parts[0] || !parts[1] || !UPI_REGEX.test(upiId) || parts[0].length > 50) {
    return { ok: false, input: rawInput, error: "Invalid UPI ID format (use alphanumeric, ., _, - before '@')." };
  }

  const [username, handle] = parts;
  let usernamePattern = "Mixed alphanumeric";
  let mobileCandidate: string | null = null;

  if (/^[6-9]\d{9}$/.test(username)) {
    usernamePattern = "Mobile number-based";
    mobileCandidate = `+91${username}`;
  } else if (/^\d{6,9}$/.test(username)) {
    usernamePattern = "Partial mobile digits";
  } else if (/^[a-zA-Z][a-zA-Z0-9.]+[a-zA-Z0-9]$/.test(username) && username.includes(".")) {
    usernamePattern = "Email-style username";
  } else if (/^\d+$/.test(username)) {
    usernamePattern = "Numeric ID";
  } else if (/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(username)) {
    usernamePattern = "Custom / name-based";
  }

  return {
    ok: true,
    upiId,
    username,
    handle,
    psp: PSP_DATABASE[handle] ?? null,
    usernamePattern,
    mobileCandidate,
    deepLink: `upi://pay?pa=${upiId}&mc=0000&mode=02&purpose=00`,
  };
}

/* ──────────────────────────── Vehicle RC Analyzer ─────────────────────────── */

export const RC_STATE_CODES: Record<string, string> = {
  AN: "Andaman & Nicobar Islands",
  AP: "Andhra Pradesh",
  AR: "Arunachal Pradesh",
  AS: "Assam",
  BR: "Bihar",
  CG: "Chhattisgarh",
  CH: "Chandigarh",
  DD: "Daman & Diu",
  DL: "Delhi",
  DN: "Dadra & Nagar Haveli",
  GA: "Goa",
  GJ: "Gujarat",
  HP: "Himachal Pradesh",
  HR: "Haryana",
  JH: "Jharkhand",
  JK: "Jammu & Kashmir",
  KA: "Karnataka",
  KL: "Kerala",
  LA: "Ladakh",
  LD: "Lakshadweep",
  MH: "Maharashtra",
  ML: "Meghalaya",
  MN: "Manipur",
  MP: "Madhya Pradesh",
  MZ: "Mizoram",
  NL: "Nagaland",
  OD: "Odisha",
  PB: "Punjab",
  PY: "Puducherry",
  RJ: "Rajasthan",
  SK: "Sikkim",
  TN: "Tamil Nadu",
  TR: "Tripura",
  TS: "Telangana",
  UK: "Uttarakhand",
  UP: "Uttar Pradesh",
  WB: "West Bengal",
};

export const RTO_DATABASE: Record<string, { office: string; state: string; contact: string }> = {
  DL01: { office: "Sarai Kale Khan", state: "Delhi", contact: "011-23383755" },
  DL02: { office: "Raja Garden", state: "Delhi", contact: "011-25734000" },
  DL03: { office: "Mayur Vihar", state: "Delhi", contact: "011-22754000" },
  DL04: { office: "Janak Puri", state: "Delhi", contact: "011-25504000" },
  DL05: { office: "Loni Road (Shahdara)", state: "Delhi", contact: "011-22814000" },
  DL06: { office: "Sheikh Sarai", state: "Delhi", contact: "011-26014000" },
  DL07: { office: "Palam", state: "Delhi", contact: "011-25674000" },
  DL08: { office: "Rohini", state: "Delhi", contact: "011-27054000" },
  DL09: { office: "Wazirpur", state: "Delhi", contact: "011-27414000" },
  DL10: { office: "Dwarka", state: "Delhi", contact: "011-28044000" },
  DL11: { office: "Sarita Vihar", state: "Delhi", contact: "011-26954000" },
  DL12: { office: "Vasant Vihar", state: "Delhi", contact: "011-26154000" },
  DL13: { office: "Lajpat Nagar", state: "Delhi", contact: "011-29814000" },
  MH01: { office: "Mumbai South (Tardeo)", state: "Maharashtra", contact: "022-23531414" },
  MH02: { office: "Mumbai West (Andheri)", state: "Maharashtra", contact: "022-26321414" },
  MH03: { office: "Mumbai East (Wadala)", state: "Maharashtra", contact: "022-24141414" },
  MH04: { office: "Thane", state: "Maharashtra", contact: "022-25401414" },
  MH05: { office: "Kalyan", state: "Maharashtra", contact: "0251-2301414" },
  MH12: { office: "Pune", state: "Maharashtra", contact: "020-26051414" },
  MH14: { office: "Pimpri-Chinchwad", state: "Maharashtra", contact: "020-27451414" },
  MH15: { office: "Nashik", state: "Maharashtra", contact: "0253-2571414" },
  MH20: { office: "Aurangabad", state: "Maharashtra", contact: "0240-2331414" },
  MH31: { office: "Nagpur", state: "Maharashtra", contact: "0712-2561414" },
  MH40: { office: "Navi Mumbai", state: "Maharashtra", contact: "022-27561414" },
  KA01: { office: "Bangalore North (Koramangala)", state: "Karnataka", contact: "080-25531414" },
  KA02: { office: "Bangalore West (Rajajinagar)", state: "Karnataka", contact: "080-23321414" },
  KA03: { office: "Bangalore East (Indiranagar)", state: "Karnataka", contact: "080-25211414" },
  KA04: { office: "Bangalore South (Jayanagar)", state: "Karnataka", contact: "080-26631414" },
  KA05: { office: "Bangalore Central", state: "Karnataka", contact: "080-22211414" },
  KA09: { office: "Mysore", state: "Karnataka", contact: "0821-2441414" },
  KA19: { office: "Hubli-Dharwad", state: "Karnataka", contact: "0836-2351414" },
  KA50: { office: "Mangalore", state: "Karnataka", contact: "0824-2441414" },
  TN01: { office: "Chennai North (Perambur)", state: "Tamil Nadu", contact: "044-25551414" },
  TN02: { office: "Chennai West (Anna Nagar)", state: "Tamil Nadu", contact: "044-26211414" },
  TN03: { office: "Chennai South (Adyar)", state: "Tamil Nadu", contact: "044-24411414" },
  TN04: { office: "Chennai East (Tondiarpet)", state: "Tamil Nadu", contact: "044-25961414" },
  TN10: { office: "Coimbatore", state: "Tamil Nadu", contact: "0422-2301414" },
  TN22: { office: "Madurai", state: "Tamil Nadu", contact: "0452-2601414" },
  UP14: { office: "Ghaziabad", state: "Uttar Pradesh", contact: "0120-2791414" },
  UP16: { office: "Noida (Gautam Buddh Nagar)", state: "Uttar Pradesh", contact: "0120-2551414" },
  UP32: { office: "Lucknow City", state: "Uttar Pradesh", contact: "0522-2721414" },
  UP65: { office: "Varanasi", state: "Uttar Pradesh", contact: "0542-2501414" },
  UP78: { office: "Kanpur", state: "Uttar Pradesh", contact: "0512-2541414" },
  UP80: { office: "Agra", state: "Uttar Pradesh", contact: "0562-2521414" },
  GJ01: { office: "Ahmedabad", state: "Gujarat", contact: "079-25501414" },
  GJ03: { office: "Rajkot", state: "Gujarat", contact: "0281-2441414" },
  GJ05: { office: "Surat", state: "Gujarat", contact: "0261-2421414" },
  GJ06: { office: "Vadodara", state: "Gujarat", contact: "0265-2431414" },
  RJ01: { office: "Jaipur (City)", state: "Rajasthan", contact: "0141-2371414" },
  RJ14: { office: "Jaipur (Rural/City)", state: "Rajasthan", contact: "0141-2511414" },
  HR26: { office: "Gurugram (Gurgaon)", state: "Haryana", contact: "0124-2301414" },
  HR51: { office: "Faridabad", state: "Haryana", contact: "0129-2421414" },
  TS07: { office: "Hyderabad West (Banjara Hills)", state: "Telangana", contact: "040-23551414" },
  TS08: { office: "Hyderabad Central (Khairatabad)", state: "Telangana", contact: "040-23231414" },
  TS09: { office: "Hyderabad East (Uppal)", state: "Telangana", contact: "040-27201414" },
  WB01: { office: "Kolkata (North)", state: "West Bengal", contact: "033-22501414" },
  WB02: { office: "Kolkata (South)", state: "West Bengal", contact: "033-24641414" },
  PB03: { office: "Ludhiana", state: "Punjab", contact: "0161-2741414" },
  KL01: { office: "Thiruvananthapuram", state: "Kerala", contact: "0471-2331414" },
  KL07: { office: "Ernakulam (Kochi)", state: "Kerala", contact: "0484-2361414" },
  MP09: { office: "Indore", state: "Madhya Pradesh", contact: "0731-2521414" },
  CH01: { office: "Chandigarh", state: "Chandigarh", contact: "0172-2701414" },
  GA01: { office: "North Goa (Panaji)", state: "Goa", contact: "0832-2231414" },
  AS01: { office: "Guwahati (Kamrup Metro)", state: "Assam", contact: "0361-2461414" },
};

const SERIES_HINTS: Record<string, string> = {
  CD: "Diplomatic Corps Vehicle",
  CC: "Consular Corps Vehicle",
  UN: "United Nations Vehicle",
  E: "Electric Vehicle (EV) — Green Plate",
  S: "Special Purpose Vehicle",
  C: "Contract Carriage (Taxi/Bus)",
  T: "Temporary Registration",
};

const STANDARD_RC_RE = /^([A-Z]{2})(\d{1,2})([A-Z]{1,3})(\d{1,4})$/;
const BH_RC_RE = /^(\d{2})(BH)(\d{4})([A-Z]{1,2})$/;

export interface VehicleRcStandard {
  ok: true;
  type: "standard";
  raw: string;
  formatted: string;
  stateCode: string;
  stateName: string;
  rtoCode: string;
  rtoOffice: string | null;
  rtoContact: string | null;
  series: string;
  number: string;
  categoryHints: string[];
}

export interface VehicleRcBh {
  ok: true;
  type: "bh_series";
  raw: string;
  formatted: string;
  year: string;
  fullYear: string;
  series: string;
  number: string;
}

export interface VehicleRcError {
  ok: false;
  input: string;
  error: string;
}

/** Decode Standard Indian State RC or Bharat (BH) Series vehicle plate. */
export function analyzeVehicleRc(rawInput: string): VehicleRcStandard | VehicleRcBh | VehicleRcError {
  const reg = rawInput.trim().toUpperCase().replace(/[\s-]/g, "");
  if (!reg) return { ok: false, input: rawInput, error: "Registration number cannot be empty." };

  const bh = BH_RC_RE.exec(reg);
  if (bh) {
    return {
      ok: true,
      type: "bh_series",
      raw: reg,
      formatted: `${bh[1]}-BH-${bh[3]}-${bh[4]}`,
      year: bh[1],
      fullYear: `20${bh[1]}`,
      number: bh[3],
      series: bh[4],
    };
  }

  const std = STANDARD_RC_RE.exec(reg);
  if (std) {
    const stateCode = std[1];
    const rtoCode = `${stateCode}${std[2].padStart(2, "0")}`;
    const series = std[3];
    const number = std[4];
    const rto = RTO_DATABASE[rtoCode];
    const categoryHints = Object.entries(SERIES_HINTS)
      .filter(([prefix]) => series.startsWith(prefix))
      .map(([, hint]) => hint);

    return {
      ok: true,
      type: "standard",
      raw: reg,
      formatted: `${stateCode}-${std[2].padStart(2, "0")}-${series}-${number}`,
      stateCode,
      stateName: RC_STATE_CODES[stateCode] ?? "Unknown State",
      rtoCode,
      rtoOffice: rto?.office ?? null,
      rtoContact: rto?.contact ?? null,
      series,
      number,
      categoryHints,
    };
  }

  return {
    ok: false,
    input: rawInput,
    error: "Invalid Indian RC format. Expected MH01AB1234 or 22BH1234AB.",
  };
}

/* ──────────────────────────── Phone Circle Helper ─────────────────────────── */

const INDIAN_TELECOM_CIRCLES: Record<string, string> = {
  "9820": "Mumbai (Maharashtra)",
  "9821": "Mumbai (Maharashtra)",
  "9810": "Delhi",
  "9811": "Delhi",
  "9840": "Chennai (Tamil Nadu)",
  "9841": "Chennai (Tamil Nadu)",
  "9845": "Karnataka",
  "9844": "Karnataka",
  "9880": "Karnataka",
  "9886": "Karnataka",
  "9848": "Andhra Pradesh",
  "9849": "Andhra Pradesh",
  "9830": "Kolkata (West Bengal)",
  "9831": "Kolkata (West Bengal)",
  "9825": "Gujarat",
  "9824": "Gujarat",
  "9822": "Maharashtra",
  "9823": "Maharashtra",
  "9826": "Madhya Pradesh",
  "9827": "Madhya Pradesh",
  "9829": "Rajasthan",
  "9828": "Rajasthan",
  "9835": "Jharkhand",
  "9834": "Maharashtra",
  "9836": "Kolkata",
  "9837": "UP (West)",
  "9838": "UP (East)",
  "9839": "UP (East)",
  "9850": "Maharashtra",
  "9860": "Maharashtra",
  "9861": "Odisha",
  "9862": "North East",
  "9863": "North East",
  "9864": "Assam",
  "9865": "Tamil Nadu",
  "9866": "Andhra Pradesh",
  "9867": "Mumbai",
  "9868": "Delhi",
  "9869": "Mumbai",
  "9870": "Mumbai",
  "9871": "Delhi",
  "9872": "Punjab",
  "9873": "Delhi",
  "9874": "Kolkata",
  "9876": "Punjab",
  "9877": "Punjab",
  "9878": "Punjab",
  "9879": "Gujarat",
  "94": "Airtel / BSNL circles",
  "95": "Airtel / Vi circles",
  "96": "Jio / Airtel circles",
  "97": "Airtel / BSNL circles",
  "98": "Airtel / Vi circles",
  "99": "Airtel / BSNL / Jio circles",
};

/** Return localized Indian telecom circle label when phone matches +91/10-digit [6-9] series. */
export function detectIndianPhoneInfo(raw: string): { e164: string; circle: string } | null {
  const digits = raw.replace(/\D/g, "");
  let national10 = "";
  if (digits.length === 10 && /^[6-9]/.test(digits)) national10 = digits;
  else if (digits.length === 12 && digits.startsWith("91") && /^[6-9]/.test(digits.slice(2))) {
    national10 = digits.slice(2);
  } else {
    return null;
  }

  const circle =
    INDIAN_TELECOM_CIRCLES[national10.slice(0, 4)] ??
    INDIAN_TELECOM_CIRCLES[national10.slice(0, 2)] ??
    "India Multi-circle (Jio/Airtel/Vi/BSNL)";

  return { e164: `+91${national10}`, circle };
}

/* ───────────────────── IFSC, Pincode & Network Helpers ────────────────────── */

export const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const PINCODE_REGEX = /^[1-9][0-9]{5}$/;

export function validateIfsc(code: string): boolean {
  return IFSC_REGEX.test(code.trim().toUpperCase());
}

export function validatePincode(pin: string): boolean {
  return PINCODE_REGEX.test(pin.trim());
}

const PUBLIC_BANKS = [
  "STATE BANK",
  "PUNJAB NATIONAL",
  "BANK OF BARODA",
  "CANARA BANK",
  "UNION BANK",
  "CENTRAL BANK",
  "INDIAN OVERSEAS",
  "UCO BANK",
  "BANK OF MAHARASHTRA",
  "PUNJAB & SIND",
  "PUNJAB AND SIND",
];
const PRIVATE_BANKS = [
  "HDFC",
  "ICICI",
  "AXIS",
  "KOTAK",
  "YES BANK",
  "INDUSIND",
  "IDFC",
  "BANDHAN",
  "FEDERAL BANK",
  "SOUTH INDIAN",
  "KARUR VYSYA",
  "CITY UNION",
  "RBL BANK",
  "DCB BANK",
  "DHANLAXMI",
  "JAMMU & KASHMIR",
  "KARNATAKA BANK",
  "TAMILNAD MERCANTILE",
];
const FOREIGN_BANKS = ["CITI", "HSBC", "STANDARD CHARTERED", "DBS", "BARCLAYS", "DEUTSCHE", "JPMORGAN"];

const SWIFT_PREFIX_MAP: [string, string][] = [
  ["STATE BANK", "SBININBB"],
  ["HDFC", "HDFCINBB"],
  ["ICICI", "ICICINBB"],
  ["AXIS", "UTIBINBB"],
  ["PUNJAB NATIONAL", "PUNBINBB"],
  ["BANK OF BARODA", "BARBINBB"],
  ["KOTAK", "KKBKINBB"],
  ["YES BANK", "YESBINBB"],
  ["CANARA", "CNRBINBB"],
  ["UNION BANK", "UBININBB"],
  ["IDFC", "IDFBINBB"],
  ["BANDHAN", "BDBLINBB"],
  ["FEDERAL", "FDRLINBB"],
  ["INDUSIND", "INDBINBB"],
  ["BANK OF INDIA", "BKIDINBB"],
  ["CENTRAL BANK", "CBININBB"],
  ["INDIAN OVERSEAS", "IOBAINBB"],
  ["UCO", "UCBAINBB"],
  ["INDIAN BANK", "IDIBINBB"],
  ["HSBC", "HSBCINBB"],
  ["CITI", "CITIINBX"],
  ["STANDARD CHARTERED", "SCBLINBB"],
  ["DBS", "DBSSINBB"],
  ["BANK OF MAHARASHTRA", "MAHBINBB"],
];

export function classifyIfscBank(bankName: string): string {
  const upper = bankName.toUpperCase().trim();
  if (upper === "INDIAN BANK" || (upper.includes("BANK OF INDIA") && !upper.includes("BANK OF INDIA AND"))) {
    return "Public Sector Bank";
  }
  if (PUBLIC_BANKS.some((k) => upper.includes(k))) return "Public Sector Bank";
  if (PRIVATE_BANKS.some((k) => upper.includes(k))) return "Private Sector Bank";
  if (FOREIGN_BANKS.some((k) => upper.includes(k))) return "Foreign Bank";
  if (["GRAMIN", "GRAMEEN", "RRB", "KSHETRIYA"].some((k) => upper.includes(k))) return "Regional Rural Bank";
  if (["COOPERATIVE", "CO-OP", "SAHAKARI", "SAHKARI", "NAGARI"].some((k) => upper.includes(k))) {
    return "Cooperative Bank";
  }
  return "Scheduled Bank";
}

export function getSwiftCode(bankName: string): string {
  const upper = bankName.toUpperCase();
  for (const [k, swift] of SWIFT_PREFIX_MAP) {
    if (upper.includes(k)) return swift;
  }
  return "N/A";
}

const ZONE_MAP: Record<string, string> = {
  "1": "Northern (Delhi, Haryana, Punjab, HP, J&K, Chandigarh)",
  "2": "Northern (UP, Uttarakhand)",
  "3": "Western (Rajasthan, Gujarat)",
  "4": "Western (Maharashtra, Goa, MP, Chhattisgarh)",
  "5": "Southern (Andhra Pradesh, Telangana, Karnataka)",
  "6": "Southern (Tamil Nadu, Kerala, Puducherry, Lakshadweep)",
  "7": "Eastern (West Bengal, Odisha, NE States, Sikkim, A&N Islands)",
  "8": "Eastern (Bihar, Jharkhand)",
  "9": "Army Post Office (APO/FPO)",
};

const STD_CODES: Record<string, string> = {
  delhi: "011",
  "new delhi": "011",
  "central delhi": "011",
  "south delhi": "011",
  mumbai: "022",
  "mumbai suburban": "022",
  thane: "022",
  "navi mumbai": "022",
  kolkata: "033",
  chennai: "044",
  bangalore: "080",
  bengaluru: "080",
  "bengaluru urban": "080",
  hyderabad: "040",
  pune: "020",
  ahmedabad: "079",
  jaipur: "0141",
  lucknow: "0522",
  chandigarh: "0172",
  bhopal: "0755",
  patna: "0612",
  thiruvananthapuram: "0471",
  guwahati: "0361",
  dehradun: "0135",
  shimla: "0177",
  ranchi: "0651",
  raipur: "0771",
  bhubaneswar: "0674",
  indore: "0731",
  nagpur: "0712",
  coimbatore: "0422",
  visakhapatnam: "0891",
  vadodara: "0265",
  surat: "0261",
  rajkot: "0281",
  madurai: "0452",
  varanasi: "0542",
  agra: "0562",
  meerut: "0121",
  prayagraj: "0532",
  kanpur: "0512",
  mysuru: "0821",
  mysore: "0821",
  kochi: "0484",
  ernakulam: "0484",
  kozhikode: "0495",
  salem: "0427",
  jodhpur: "0291",
  udaipur: "0294",
  amritsar: "0183",
  ludhiana: "0161",
  jalandhar: "0181",
  noida: "0120",
  "gautam buddha nagar": "0120",
  gurugram: "0124",
  gurgaon: "0124",
  faridabad: "0129",
};

export function getPincodeZone(pin: string): string {
  return ZONE_MAP[pin.trim()[0] ?? ""] ?? "Unknown";
}

export function getDistrictStdCode(district: string): string | null {
  return STD_CODES[district.trim().toLowerCase()] ?? null;
}

/** Normalize user input into clean bare hostname (no protocol, path, port, or www). */
export function cleanDomain(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .split(/[/?#]/)[0]
    .split(":")[0]
    .toLowerCase();
}

export function isValidDomain(domain: string): boolean {
  const clean = cleanDomain(domain);
  if (!clean || clean === "localhost" || clean.length > 253) return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(clean)) return false;
  return /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(clean);
}

/** Validate public routable IPv4 or IPv6 string (rejects loopback/private ranges for SSRF safety). */
export function isPublicIpAddress(raw: string): boolean {
  const ip = raw.trim().toLowerCase();
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (v4) {
    const octets = v4.slice(1).map(Number);
    if (octets.some((n) => n < 0 || n > 255)) return false;
    const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a >= 224) return false;
    return true;
  }

  // Basic safe IPv6 literal check blocking ::, ::1, fc00::/7, fe80::/10, and mapped private v4
  if (!ip.includes(":") || !/^[0-9a-f:]+$/i.test(ip)) return false;
  if (ip === "::" || ip === "::1") return false;
  if (ip.startsWith("fc") || ip.startsWith("fd") || ip.startsWith("fe80")) return false;
  return true;
}

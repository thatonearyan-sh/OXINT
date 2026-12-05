import locationData from "../data/locations.ts";
import indiaPostal from "../data/india-postal.ts";
import indiaLocalities from "../data/india-localities.ts";

/**
 * Offline Country -> State -> City synthetic address & persona generator.
 * Postal codes are approximate; phone examples are masked and cannot be dialed.
 */

export interface CitySpec {
  city: string;
  localities: string[];
  postalPrefix: string;
  postalRange?: [number, number];
  postalMode: "in_pin" | "us_zip" | "uk_post" | "de_plz" | "data";
  phonePrefix: string;
}

export interface StateSpec {
  state: string;
  stateCode: string;
  cities: CitySpec[];
}

export interface CountrySpec {
  code: string;
  name: string;
  firstNames: string[];
  lastNames: string[];
  streets: string[];
  states: StateSpec[];
}

export interface GeneratedAddress {
  fullName: string;
  streetAddress: string;
  locality: string;
  city: string;
  state: string;
  stateCode: string;
  postalCode: string;
  country: string;
  countryCode: string;
  phone: string;
  dob: string;
}

const LEGACY_COUNTRIES: CountrySpec[] = [
  {
    code: "IN",
    name: "India",
    firstNames: ["Aarav", "Rohan", "Kabir", "Vivaan", "Aditya", "Ananya", "Priya", "Meera", "Sneha", "Diya", "Karan", "Siddharth"],
    lastNames: ["Sharma", "Verma", "Patel", "Mehta", "Nair", "Kulkarni", "Reddy", "Gupta", "Kapoor", "Desai", "Singh", "Iyer"],
    streets: ["MG Road", "Station Road", "Link Road", "Park Street", "Cross Road", "Main Avenue", "Garden Lane", "Market Road"],
    states: [
      {
        state: "Maharashtra",
        stateCode: "MH",
        cities: [
          { city: "Mumbai", localities: ["Bandra West", "Andheri East", "Colaba", "Powai", "Dadar"], postalPrefix: "4000", postalRange: [1, 98], postalMode: "in_pin", phonePrefix: "+91 98" },
          { city: "Pune", localities: ["Koregaon Park", "Kothrud", "Viman Nagar", "Baner", "Shivajinagar"], postalPrefix: "4110", postalRange: [1, 57], postalMode: "in_pin", phonePrefix: "+91 98" },
          { city: "Nagpur", localities: ["Dharampeth", "Sitabuldi", "Civil Lines", "Sadar"], postalPrefix: "4400", postalRange: [1, 35], postalMode: "in_pin", phonePrefix: "+91 94" },
          { city: "Thane", localities: ["Ghodbandar Road", "Vartak Nagar", "Majiwada", "Naupada"], postalPrefix: "4006", postalRange: [1, 15], postalMode: "in_pin", phonePrefix: "+91 99" },
        ],
      },
      {
        state: "Delhi",
        stateCode: "DL",
        cities: [
          { city: "New Delhi", localities: ["Connaught Place", "Hauz Khas", "Lajpat Nagar", "Karol Bagh", "Saket"], postalPrefix: "1100", postalRange: [1, 49], postalMode: "in_pin", phonePrefix: "+91 98" },
          { city: "Dwarka", localities: ["Sector 6", "Sector 10", "Sector 12", "Sector 22"], postalPrefix: "1100", postalRange: [75, 78], postalMode: "in_pin", phonePrefix: "+91 97" },
        ],
      },
      {
        state: "Karnataka",
        stateCode: "KA",
        cities: [
          { city: "Bengaluru", localities: ["Indiranagar", "Koramangala", "Jayanagar", "Whitefield", "HSR Layout"], postalPrefix: "5600", postalRange: [1, 99], postalMode: "in_pin", phonePrefix: "+91 98" },
          { city: "Mysuru", localities: ["Gokulam", "Vijayanagar", "Saraswathipuram", "Kuvempunagar"], postalPrefix: "5700", postalRange: [1, 26], postalMode: "in_pin", phonePrefix: "+91 94" },
        ],
      },
      {
        state: "Tamil Nadu",
        stateCode: "TN",
        cities: [
          { city: "Chennai", localities: ["Adyar", "Anna Nagar", "T. Nagar", "Velachery", "Mylapore"], postalPrefix: "6000", postalRange: [1, 99], postalMode: "in_pin", phonePrefix: "+91 98" },
          { city: "Coimbatore", localities: ["RS Puram", "Gandhipuram", "Peelamedu", "Race Course"], postalPrefix: "6410", postalRange: [1, 45], postalMode: "in_pin", phonePrefix: "+91 99" },
        ],
      },
      {
        state: "Telangana",
        stateCode: "TS",
        cities: [
          { city: "Hyderabad", localities: ["Banjara Hills", "Jubilee Hills", "Madhapur", "Gachibowli", "Begumpet"], postalPrefix: "5000", postalRange: [1, 89], postalMode: "in_pin", phonePrefix: "+91 98" },
        ],
      },
      {
        state: "Gujarat",
        stateCode: "GJ",
        cities: [
          { city: "Ahmedabad", localities: ["Navrangpura", "Satellite", "Bodakdev", "Prahlad Nagar"], postalPrefix: "3800", postalRange: [1, 61], postalMode: "in_pin", phonePrefix: "+91 98" },
          { city: "Surat", localities: ["Adajan", "Vesu", "Piplod", "Athwa Lines"], postalPrefix: "3950", postalRange: [1, 17], postalMode: "in_pin", phonePrefix: "+91 99" },
        ],
      },
      {
        state: "West Bengal",
        stateCode: "WB",
        cities: [
          { city: "Kolkata", localities: ["Salt Lake Sector V", "Ballygunge", "Park Circus", "New Alipore"], postalPrefix: "7000", postalRange: [1, 99], postalMode: "in_pin", phonePrefix: "+91 98" },
        ],
      },
      {
        state: "Uttar Pradesh",
        stateCode: "UP",
        cities: [
          { city: "Noida", localities: ["Sector 18", "Sector 62", "Sector 50", "Sector 137"], postalPrefix: "2013", postalRange: [1, 13], postalMode: "in_pin", phonePrefix: "+91 99" },
          { city: "Lucknow", localities: ["Gomti Nagar", "Hazratganj", "Aliganj", "Indira Nagar"], postalPrefix: "2260", postalRange: [1, 29], postalMode: "in_pin", phonePrefix: "+91 94" },
        ],
      },
      {
        state: "Rajasthan",
        stateCode: "RJ",
        cities: [
          { city: "Jaipur", localities: ["Malviya Nagar", "Vaishali Nagar", "C-Scheme", "Mansarovar"], postalPrefix: "3020", postalRange: [1, 33], postalMode: "in_pin", phonePrefix: "+91 98" },
        ],
      },
      {
        state: "Haryana",
        stateCode: "HR",
        cities: [
          { city: "Gurugram", localities: ["DLF Phase 3", "Sohna Road", "Cyber City", "Sector 56"], postalPrefix: "1220", postalRange: [1, 18], postalMode: "in_pin", phonePrefix: "+91 98" },
        ],
      },
    ],
  },
  {
    code: "US",
    name: "United States",
    firstNames: ["Liam", "Noah", "Ethan", "Mason", "Lucas", "Olivia", "Emma", "Sophia", "Chloe", "Hannah"],
    lastNames: ["Miller", "Carter", "Bennett", "Parker", "Brooks", "Reed", "Morgan", "Cooper", "Hayes", "Foster"],
    streets: ["Oak Street", "Maple Avenue", "Sunset Blvd", "Pine Drive", "Cedar Lane", "Broadway", "Market Street"],
    states: [
      {
        state: "California",
        stateCode: "CA",
        cities: [
          { city: "Los Angeles", localities: ["Silver Lake", "Westwood", "Venice", "Downtown"], postalPrefix: "900", postalRange: [1, 68], postalMode: "us_zip", phonePrefix: "+1 310" },
          { city: "San Francisco", localities: ["SoMa", "Mission District", "Pacific Heights", "Hayes Valley"], postalPrefix: "941", postalRange: [2, 34], postalMode: "us_zip", phonePrefix: "+1 415" },
          { city: "San Jose", localities: ["Willow Glen", "Santana Row", "Berryessa"], postalPrefix: "951", postalRange: [10, 48], postalMode: "us_zip", phonePrefix: "+1 408" },
        ],
      },
      {
        state: "New York",
        stateCode: "NY",
        cities: [
          { city: "New York City", localities: ["Chelsea", "Midtown", "Tribeca", "Upper West Side"], postalPrefix: "100", postalRange: [1, 38], postalMode: "us_zip", phonePrefix: "+1 212" },
          { city: "Brooklyn", localities: ["Williamsburg", "Park Slope", "DUMBO"], postalPrefix: "112", postalRange: [1, 35], postalMode: "us_zip", phonePrefix: "+1 718" },
        ],
      },
      {
        state: "Texas",
        stateCode: "TX",
        cities: [
          { city: "Austin", localities: ["South Congress", "Zilker", "East Austin"], postalPrefix: "787", postalRange: [1, 59], postalMode: "us_zip", phonePrefix: "+1 512" },
          { city: "Houston", localities: ["Montrose", "Midtown", "The Heights"], postalPrefix: "770", postalRange: [2, 98], postalMode: "us_zip", phonePrefix: "+1 713" },
        ],
      },
      {
        state: "Washington",
        stateCode: "WA",
        cities: [
          { city: "Seattle", localities: ["Capitol Hill", "Ballard", "Belltown"], postalPrefix: "981", postalRange: [1, 44], postalMode: "us_zip", phonePrefix: "+1 206" },
        ],
      },
    ],
  },
  {
    code: "UK",
    name: "United Kingdom",
    firstNames: ["Oliver", "George", "Harry", "Arthur", "Amelia", "Isla", "Charlotte", "Grace"],
    lastNames: ["Taylor", "Davies", "Evans", "Wilson", "Johnson", "Wright", "Walker", "Hughes"],
    streets: ["High Street", "King's Road", "Victoria Road", "Station Road", "Church Lane", "Park Avenue"],
    states: [
      {
        state: "England",
        stateCode: "ENG",
        cities: [
          { city: "London", localities: ["Camden", "Shoreditch", "Kensington", "Soho"], postalPrefix: "SW1A", postalMode: "uk_post", phonePrefix: "+44 77" },
          { city: "Manchester", localities: ["Deansgate", "Northern Quarter", "Didsbury"], postalPrefix: "M1", postalMode: "uk_post", phonePrefix: "+44 78" },
        ],
      },
      {
        state: "Scotland",
        stateCode: "SCT",
        cities: [
          { city: "Edinburgh", localities: ["Old Town", "New Town", "Leith"], postalPrefix: "EH1", postalMode: "uk_post", phonePrefix: "+44 79" },
        ],
      },
    ],
  },
  {
    code: "DE",
    name: "Germany",
    firstNames: ["Lukas", "Jonas", "Maximilian", "Felix", "Mia", "Emma", "Hannah", "Lena"],
    lastNames: ["Müller", "Schmidt", "Weber", "Wagner", "Becker", "Hoffmann", "Schäfer", "Koch"],
    streets: ["Hauptstraße", "Bahnhofstraße", "Friedrichstraße", "Goethestraße", "Schulstraße"],
    states: [
      {
        state: "Berlin",
        stateCode: "BE",
        cities: [
          { city: "Berlin", localities: ["Mitte", "Kreuzberg", "Charlottenburg", "Prenzlauer Berg"], postalPrefix: "101", postalRange: [15, 79], postalMode: "de_plz", phonePrefix: "+49 17" },
        ],
      },
      {
        state: "Bavaria",
        stateCode: "BY",
        cities: [
          { city: "Munich", localities: ["Schwabing", "Maxvorstadt", "Bogenhausen"], postalPrefix: "803", postalRange: [31, 39], postalMode: "de_plz", phonePrefix: "+49 15" },
        ],
      },
    ],
  },
];

// Preserve the original supported locations and append attributed CC0 region/city data.
const extraCountries: CountrySpec[] = [
  { code: "CA", name: "Canada", firstNames: ["Avery", "Sophie", "Liam", "Maya"], lastNames: ["Martin", "Roy", "Wilson", "Lee"], streets: ["Example Avenue", "Sample Street"], states: [] },
  { code: "AU", name: "Australia", firstNames: ["Oliver", "Charlotte", "Jack", "Amelia"], lastNames: ["Smith", "Taylor", "Wilson", "Brown"], streets: ["Example Road", "Sample Street"], states: [] },
  { code: "AE", name: "United Arab Emirates", firstNames: ["Omar", "Noor", "Zayed", "Mariam"], lastNames: ["Hassan", "Ali", "Khan", "Saleh"], streets: ["Example Street", "Sample Road"], states: [] },
];
export const ADDRESS_COUNTRIES: CountrySpec[] = [...LEGACY_COUNTRIES, ...extraCountries].map(country => {
  const data = locationData[country.code as keyof typeof locationData] ?? [];
  const states = country.states.map(s => ({ ...s, cities: [...s.cities] }));
  for (const region of data) {
    let state = states.find(s => s.stateCode === region.stateCode || s.state.toLowerCase() === region.state.toLowerCase());
    if (!state) { state = { state: region.state, stateCode: region.stateCode, cities: [] }; states.push(state); }
    for (const [city, postal] of region.cities) {
      if (!state.cities.some(existing => existing.city.toLowerCase() === city.toLowerCase())) {
        state.cities.push({ city, localities: [], postalPrefix: postal || (country.code === "IN" ? indiaPostal[state.stateCode]?.[city.toLowerCase()] || "" : ""), postalMode: "data", phonePrefix: "" });
      }
    }
  }
  return { ...country, states };
});

function randInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function pick<T>(arr: T[]): T {
  return arr[randInt(0, arr.length - 1)];
}

function buildPostalCode(spec: CitySpec): string {
  if (spec.postalMode === "data") return spec.postalPrefix;
  const [low, high] = spec.postalRange || [1, 99];
  const tail = String(randInt(low, high)).padStart(2, "0");
  if (spec.postalMode === "uk_post") {
    const letters = "ABCDEFGHJKLMNPRSTUVWXY";
    return `${spec.postalPrefix} ${randInt(1, 9)}${letters[randInt(0, letters.length - 1)]}${letters[randInt(0, letters.length - 1)]}`;
  }
  return `${spec.postalPrefix}${tail}`;
}

/** Mask all generated phone examples so they cannot be dialed. */
function buildPhone(countryCode: string): string {
  const masked: Record<string, string> = {
    IN: "+91 98XX XXX XXX", US: "+1 202-555-01XX", CA: "+1 416-555-01XX",
    UK: "+44 7700 900XXX", DE: "+49 30 23125 XXX", AU: "+61 491 570 XXX", AE: "+971 5X XXX XXXX",
  };
  return masked[countryCode] || "Masked number unavailable";
}

/** Generate N synthetic addresses matching a specific Country -> State -> City selection. */
export function generateSyntheticAddresses(opts: {
  countryCode: string;
  stateName?: string;
  cityName?: string;
  count?: number;
}): GeneratedAddress[] {
  const country = ADDRESS_COUNTRIES.find((c) => c.code === opts.countryCode) || ADDRESS_COUNTRIES[0];
  const stateObj =
    (opts.stateName ? country.states.find((s) => s.state === opts.stateName) : null) || pick(country.states);
  const knownPostalCities = stateObj.cities.filter((c) => Boolean(c.postalPrefix));
  const cityObj = (opts.cityName ? stateObj.cities.find((c) => c.city === opts.cityName) : null)
    || pick(knownPostalCities.length ? knownPostalCities : stateObj.cities);

  const count = Math.max(1, Math.min(20, opts.count ?? 1));
  const out: GeneratedAddress[] = [];

  for (let i = 0; i < count; i += 1) {
    const first = pick(country.firstNames);
    const last = pick(country.lastNames);
    const pairs = country.code === "IN" ? indiaLocalities[stateObj.stateCode]?.[cityObj.city.toLowerCase()] : undefined;
    const matched = pairs?.length ? pick(pairs) : null;
    const locality = matched?.[0] || (cityObj.localities.length ? pick(cityObj.localities) : "");
    const street = pick(country.streets);
    const houseNo = country.code === "IN" ? `${pick(["Flat", "Plot", "H.No"])} ${randInt(12, 490)}, ${randInt(1, 14)}B` : `${randInt(101, 4899)}`;
    const streetLine = country.code === "DE" ? `${street} ${randInt(1, 140)}` : `${houseNo} ${street}`;
    const streetAddress = locality ? `${streetLine}, ${locality}` : streetLine;

    const year = randInt(1985, 2004);
    const month = String(randInt(1, 12)).padStart(2, "0");
    const day = String(randInt(1, 28)).padStart(2, "0");

    out.push({
      fullName: `${first} ${last}`,
      streetAddress,
      locality,
      city: cityObj.city,
      state: stateObj.state,
      stateCode: stateObj.stateCode,
      postalCode: matched?.[1] || (locality ? "" : buildPostalCode(cityObj)),
      country: country.name,
      countryCode: country.code,
      phone: buildPhone(country.code),
      dob: `${year}-${month}-${day}`,
    });
  }

  return out;
}

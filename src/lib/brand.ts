export const BRAND = {
  name: "OXINT",
  tagline: "Breach & identifier lookup.",
  subtitle: "",
} as const;

export const PALETTE = {
  matteSlate: "#233440",
  warmPaper: "#F5F1E8",
  softIvory: "#FFFCF5",
  deepPine: "#2E443D",
  mistBlue: "#A9C9D5",
} as const;

export interface ResearchCategory {
  id: string;
  title: string;
  eyebrow: string;
  description: string;
  sampleQuery: string;
  mode: "smart" | "exact" | "raw";
  image: string;
  alt: string;
}

export const RESEARCH_CATEGORIES: ResearchCategory[] = [
  {
    id: "records",
    title: "All-Domain Email",
    eyebrow: "01",
    description: "example@",
    sampleQuery: "example@",
    mode: "raw",
    image: "/assets/categories/ocean-tool-document-research-index-cards.webp",
    alt: "Archival index cards",
  },
  {
    id: "geospatial",
    title: "Composite (AND)",
    eyebrow: "02",
    description: "Petrov 79002206090",
    sampleQuery: "Petrov 79002206090",
    mode: "smart",
    image: "/assets/categories/ocean-tool-geospatial-research-estuary-survey.webp",
    alt: "Topographic survey",
  },
  {
    id: "identity",
    title: "Vehicle / VIN",
    eyebrow: "03",
    description: "XTA21150053965897",
    sampleQuery: "XTA21150053965897",
    mode: "smart",
    image: "/assets/categories/ocean-tool-image-verification-film-negatives.webp",
    alt: "Film negatives",
  },
  {
    id: "footprints",
    title: "Batch Queue",
    eyebrow: "04",
    description: "UTF-8 list (250 max)",
    sampleQuery: "example@gmail.com\n@gmail.com",
    mode: "raw",
    image: "/assets/categories/ocean-tool-web-archives-digitized-record.webp",
    alt: "Digitized archive",
  },
];

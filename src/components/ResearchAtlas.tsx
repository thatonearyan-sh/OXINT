"use client";

import { RESEARCH_CATEGORIES, type ResearchCategory } from "@/lib/brand";
import { SearchIcon } from "./Icons";

interface ResearchAtlasProps {
  onSelectCategory: (cat: ResearchCategory) => void;
  onQuickSample: (query: string, mode: "smart" | "exact" | "raw", batch?: boolean) => void;
}

export function ResearchAtlas({ onSelectCategory, onQuickSample }: ResearchAtlasProps) {
  return <section className="field-examples" aria-labelledby="example-heading">
    <div className="field-examples-head"><div><p className="field-eyebrow">A place to begin</p><h2 id="example-heading">Try an example.</h2></div><p>Pick a starting point. You can edit it before searching.</p></div>
    <div className="field-examples-grid">
      {RESEARCH_CATEGORIES.map((cat, i) => <button key={cat.id} type="button" className="field-example" onClick={() => onSelectCategory(cat)}>
        <span className="field-example-index">0{i + 1} / SAMPLE</span>
        <strong>{cat.title}</strong><code>{cat.description}</code><span className="field-example-arrow" aria-hidden="true">↗</span>
      </button>)}
    </div>
    <div className="field-examples-quick"><span>SEARCH NOW</span><button type="button" onClick={() => onQuickSample("example@gmail.com", "smart", false)}><SearchIcon width={14} height={14}/> example@gmail.com</button><button type="button" onClick={() => onQuickSample("example@", "raw", false)}>example@</button><button type="button" onClick={() => onQuickSample("@gmail.com", "raw", false)}>@gmail.com</button></div>
  </section>;
}

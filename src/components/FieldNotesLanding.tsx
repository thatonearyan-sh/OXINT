"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { NavMoreMenu } from "./NavMoreMenu";
import { useFieldHeader } from "./useFieldHeader";
import { PACKAGE_PLANS } from "@/lib/offers";

const tools = [
  ["PAN decoder", "Check format and entity class.", "/tools/pan-decoder"],
  ["IFSC lookup", "Find bank and branch details.", "/tools/ifsc-lookup"],
  ["Pincode lookup", "Find post offices by pincode.", "/tools/pincode-lookup"],
  ["IP lookup", "Check IP location and network.", "/tools/ip-lookup"],
  ["Domain DNS", "Check DNS and registration records.", "/tools/domain-dns"],
  ["Address generator", "Generate addresses for testing.", "/tools/address-generator"],
] as const;

export function FieldNotesLanding({ onSignIn, onSignUp, freeDailyLimit }: { onSignIn: () => void; onSignUp: () => void; freeDailyLimit: number }) {
  const header = useFieldHeader();
  const menuRef = useRef<HTMLDetailsElement>(null);
  const menuOpenedByHover = useRef(false);
  const landingRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = landingRef.current;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!root || reduced.matches || !("IntersectionObserver" in window)) return;
    const elements = Array.from(root.querySelectorAll<HTMLElement>(
      ".field-intro > div, .field-search .field-picture, .field-search .field-split > div:last-child, .field-tools-head, .field-tools-grid, .field-developer-split > div, .field-prices, .field-access-intro > *"
    ));
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add("field-reveal-visible");
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: .08, rootMargin: "0px 0px -35px 0px" });
    elements.forEach(element => {
      if (element.getBoundingClientRect().top > window.innerHeight) {
        element.classList.add("field-reveal-pending");
        observer.observe(element);
      }
    });
    const onMotionChange = () => {
      if (reduced.matches) {
        elements.forEach(element => element.classList.add("field-reveal-visible"));
        observer.disconnect();
      }
    };
    reduced.addEventListener("change", onMotionChange);
    return () => { observer.disconnect(); reduced.removeEventListener("change", onMotionChange); };
  }, []);
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const menu = menuRef.current;
      if (!menu) return;
      const y = menu.getBoundingClientRect().top + 27;
      const dark = [...document.querySelectorAll<HTMLElement>(".field-dark")].some(section => {
        const r = section.getBoundingClientRect(); return r.top <= y && r.bottom > y;
      });
      menu.classList.toggle("is-scrolled", scrollY > 35);
      menu.classList.toggle("on-dark", dark);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    const closeOutside = (event: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(event.target as Node)) menuRef.current.open = false; };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape" && menuRef.current?.open) { menuRef.current.open = false; menuRef.current.querySelector("summary")?.focus(); } };
    addEventListener("scroll", schedule, { passive: true }); addEventListener("resize", schedule); addEventListener("pageshow", schedule);
    document.addEventListener("click", closeOutside); document.addEventListener("keydown", escape); update();
    return () => { removeEventListener("scroll", schedule); removeEventListener("resize", schedule); removeEventListener("pageshow", schedule); document.removeEventListener("click", closeOutside); document.removeEventListener("keydown", escape); cancelAnimationFrame(frame); };
  }, []);
  const closeMenu = () => { if (menuRef.current) menuRef.current.open = false; };
  return <div className="field-notes" ref={landingRef}>
    <details className="field-menu" ref={menuRef} onPointerLeave={event => { if (event.pointerType !== "touch" && menuRef.current) { menuOpenedByHover.current = false; menuRef.current.open = false; } }}>
      <summary aria-label="Open navigation" onPointerEnter={event => { if (event.pointerType !== "touch" && menuRef.current && !menuRef.current.open) { menuOpenedByHover.current = true; menuRef.current.open = true; } }} onClick={event => { if (event.detail !== 0 && menuOpenedByHover.current && menuRef.current?.open) event.preventDefault(); menuOpenedByHover.current = false; }}><i /><i /><i /></summary>
      <nav aria-label="Field notes navigation" onClick={closeMenu}>
        <a href="#field-cover">Cover</a><a href="#field-inside">Inside OXINT</a><a href="#field-search">Search</a><a href="#field-tools">Tools</a><a href="#field-pricing">Pricing</a><Link href="/api-docs">API docs ↗</Link><button type="button" onClick={onSignIn}>Sign in ↗</button>
      </nav>
    </details>
    <section className="field-cover" id="field-cover" aria-labelledby="field-title">
      <header className={`field-cover-bar${header.hidden ? " header-hidden" : ""}`}><span className="field-wordmark">OXINT</span><nav className="landing-primary" aria-label="Primary navigation"><button type="button" onClick={onSignIn}>Search</button><Link href="/tools">Tools</Link><Link href="/pricing">Plans</Link><Link href="/api-access">API</Link><NavMoreMenu items={[{href:"/api-docs",label:"API docs"},{href:"/account",label:"Account"},{href:"/faq",label:"Help & FAQ"},{href:"/status",label:"Service status"},{href:"/privacy",label:"Privacy"},{href:"/terms",label:"Terms"}]} /></nav><Link className="landing-mobile-api" href="/api-docs">API docs <span aria-hidden="true">↗</span></Link></header>
      <div className="field-cover-hero">
        <h1 id="field-title"><span>OXINT</span><span>ATLAS</span></h1>
        <img className="field-researcher" src="/assets/field-notes/researcher.webp" alt="Illustrated researcher reading a map" fetchPriority="high" />
        <img className="field-marker" src="/assets/field-notes/map-marker.webp" alt="" />
        <div className="field-cover-copy"><strong>Search · tools · API</strong><p>Look up a name, email or phone.</p></div>
        <button type="button" className="field-cover-button" onClick={onSignIn}>Open workspace <span aria-hidden="true">↗</span></button>
      </div>
      <div className="field-cover-foot"><span>Field Notes · No. 01</span><a href="#field-inside">See what’s inside ↓</a></div>
    </section>

    <section id="field-inside" className="field-section"><div className="field-shell">
      <div className="field-section-top"><span>01 / What is OXINT?</span><span>Start with what you have.</span></div>
      <div className="field-intro"><div><p className="field-eyebrow">Inside OXINT</p><h2 className="field-title">Search what<br />you know.</h2><p className="field-lead">Names, emails, phone numbers, domains and IPs. Search records or open a tool.</p><a className="field-action" href="#field-search">See how it works <span>↘</span></a></div>
        <div className="field-art-stack"><figure><img src="/assets/field-notes/connections-approved.webp" alt="Illustrated map with connected research markers" loading="lazy" /><figcaption>Fig. 01 · Research map</figcaption></figure><div><img src="/assets/field-notes/map.webp" alt="" loading="lazy" /><span>Research notes</span></div></div>
      </div></div></section>

    <section id="field-search" className="field-section field-dark field-search"><div className="field-shell">
      <div className="field-section-top"><span>02 / Search &amp; investigate</span><span>Search. Review. Follow up.</span></div>
      <div className="field-split"><div className="field-picture"><img src="/assets/field-notes/survey-approved.webp" alt="Survey markers across a landscape" loading="lazy" /></div><div><p className="field-eyebrow">Search workspace</p><h2 className="field-title">Search<br />records.</h2><p className="field-lead">Search a target or a batch. Save results, export them or follow a new lead.</p><ul className="field-list"><li>Email, phone, name, ID, IP &amp; vehicle <span>01</span></li><li>Combined &amp; batch searches <span>02</span></li><li>Saved records, history &amp; exports <span>03</span></li></ul><p className="field-fine">Results depend on available sources. Some features depend on your plan.</p><button className="field-action field-action-light" type="button" onClick={onSignIn}>Open workspace <span>↗</span></button></div></div>
    </div></section>

    <section id="field-tools" className="field-section"><div className="field-shell"><div className="field-section-top"><span>03 / Tools &amp; utilities</span><span>Six tools. One place.</span></div><div className="field-tools-head"><div><p className="field-eyebrow">The field kit</p><h2 className="field-title">Look closer.</h2></div><p className="field-lead">For identifiers, networks and test data. Format checks do not verify ownership or identity.</p></div>
      <div className="field-tools-grid">{tools.map(([name, desc, href],i) => <Link href={href} className="field-tool" key={name}><span>FIELD TOOL / {String(i+1).padStart(2,"0")}</span><h3>{name}</h3><p>{desc}</p><b aria-hidden="true">↗</b></Link>)}</div>
      <div className="field-tools-foot"><p>Access depends on your plan. Generated addresses are for testing.</p><Link className="field-action field-action-outline" href="/tools">Visit tools hub <span>↗</span></Link></div>
    </div></section>

    <section id="field-developer" className="field-section field-dark field-developer"><div className="field-shell"><div className="field-section-top"><span>04 / Developer API</span><span>For your own projects.</span></div><div className="field-split field-developer-split"><div><p className="field-eyebrow">Developer API</p><h2 className="field-title">Build with OXINT.</h2><p className="field-lead">Search, enrich and run tools from your own app.</p><div className="field-tags"><span>REST API v1</span><span>Scoped keys</span><span>OpenAPI 3.1</span></div><Link className="field-action field-action-light" href="/api-docs">Read API docs <span>↗</span></Link></div><div className="field-picture"><img src="/assets/field-notes/lighthouse.webp" alt="Lighthouse illuminating routes between coastal beacons" loading="lazy" /></div></div></div></section>

    <section id="field-pricing" className="field-section"><div className="field-shell"><div className="field-section-top"><span>05 / Plans &amp; access</span><span>Choose what fits.</span></div><div className="field-tools-head"><div><p className="field-eyebrow">Get started</p><h2 className="field-title">Your plan,<br />your pace.</h2></div><p className="field-lead">Start free or choose a pack. Compare passes, top-ups and API options on the pricing page.</p></div>
      <div className="field-prices"><article><span>01 / FREE EXPLORER</span><h3>$0</h3><p>{freeDailyLimit} free searches a day.</p><button className="field-action field-action-outline" type="button" onClick={onSignUp}>Create account ↗</button></article>{PACKAGE_PLANS.map(p=><article key={p.id}><span>0{PACKAGE_PLANS.indexOf(p)+2} / {p.name.toUpperCase()}</span><h3>${p.priceUsd}</h3><p>${p.includedCreditsUsd} wallet credit · {p.dailyFreeLimit} free searches/day.</p><Link className="field-action field-action-outline" href={`/checkout?kind=package&plan=${p.id}`}>Choose pack ↗</Link></article>)}</div><div className="field-tools-foot"><p>Plan limits and feature access vary. See full details before buying.</p><Link href="/pricing" className="field-action">Compare all plans <span>↗</span></Link></div>
    </div></section>
    <section className="field-access-intro"><p className="field-eyebrow">Your next step</p><h2 className="field-title">Start your search.</h2><p>Open the workspace or compare plans.</p><div className="field-close-actions"><button className="field-action" type="button" onClick={onSignIn}>Open workspace <span aria-hidden="true">↗</span></button><Link className="field-action field-action-outline" href="/pricing">Compare plans <span aria-hidden="true">↗</span></Link></div></section>
  </div>;
}

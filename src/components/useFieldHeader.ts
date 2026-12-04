"use client";
import { useEffect, useRef, useState } from "react";

/** Shared header behavior for the workspace and all interior pages. */
export function useFieldHeader() {
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const openedByHover = useRef(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelClose = () => { if (closeTimer.current) clearTimeout(closeTimer.current); closeTimer.current = null; };
  const pointerOpen = (event: React.PointerEvent) => {
    if (event.pointerType === "touch" || window.innerWidth < 768) return;
    cancelClose();
    if (!open) { openedByHover.current = true; setOpen(true); }
  };
  const pointerLeave = (event: React.PointerEvent) => {
    if (event.pointerType === "touch") return;
    cancelClose(); closeTimer.current = setTimeout(() => { openedByHover.current = false; setOpen(false); }, 200);
  };
  const toggle = (event: React.MouseEvent) => {
    cancelClose();
    if (event.detail !== 0 && openedByHover.current) { openedByHover.current = false; return; }
    openedByHover.current = false;
    setOpen(value => !value);
  };
  useEffect(() => () => { if (closeTimer.current) clearTimeout(closeTimer.current); }, []);
  useEffect(() => {
    let previous = window.scrollY, raf = 0;
    const update = () => {
      raf = 0;
      const current = Math.max(window.scrollY, 0), delta = current - previous;
      if (current < 80 || delta < -5) setHidden(false);
      else if (delta > 5 && !open && !document.querySelector(".site-header:focus-within")) setHidden(true);
      if (Math.abs(delta) > 5 || current < 80) previous = current;
    };
    const scroll = () => { if (!raf) raf = requestAnimationFrame(update); };
    window.addEventListener("scroll", scroll, { passive: true });
    return () => { window.removeEventListener("scroll", scroll); cancelAnimationFrame(raf); };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setOpen(false); document.querySelector<HTMLButtonElement>(".site-header .mobile-menu-toggle")?.focus(); }
    };
    const outside = (event: MouseEvent) => {
      if (!(event.target as Element).closest(".site-header")) setOpen(false);
    };
    document.addEventListener("keydown", key); document.addEventListener("mousedown", outside);
    return () => { document.removeEventListener("keydown", key); document.removeEventListener("mousedown", outside); };
  }, [open]);
  return { open, setOpen, hidden, toggle, pointerOpen, pointerLeave, cancelClose };
}

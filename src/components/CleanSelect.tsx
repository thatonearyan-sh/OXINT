"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDownIcon } from "./Icons";

export interface SelectOption<T extends string | number> {
  value: T;
  label: string;
}

interface CleanSelectProps<T extends string | number> {
  id: string;
  label: string;
  value: T;
  options: SelectOption<T>[];
  onChange: (val: T) => void;
}

export function CleanSelect<T extends string | number>({
  id,
  label,
  value,
  options,
  onChange,
}: CleanSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [alignRight, setAlignRight] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const selectedIdx = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  );
  const selected = options[selectedIdx] || options[0];

  useEffect(() => {
    if (!open) return;
    if (rootRef.current) {
      const rect = rootRef.current.getBoundingClientRect();
      setAlignRight(rect.left + 210 > window.innerWidth - 12);
    }

    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIdx((prev) => (prev + 1) % Math.max(1, options.length));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIdx((prev) => (prev - 1 + options.length) % Math.max(1, options.length));
      } else if (e.key === "Home") {
        e.preventDefault();
        setActiveIdx(0);
      } else if (e.key === "End") {
        e.preventDefault();
        setActiveIdx(Math.max(0, options.length - 1));
      } else if (e.key === "Enter" || e.key === " ") {
        const picked = options[activeIdx];
        if (picked) {
          e.preventDefault();
          onChange(picked.value);
          setOpen(false);
          triggerRef.current?.focus();
        }
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, activeIdx, options, onChange]);

  return (
    <div ref={rootRef} className="clean-select-root">
      <button
        ref={triggerRef}
        id={id}
        type="button"
        className="clean-select-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          setOpen((prev) => {
            const next = !prev;
            if (next) setActiveIdx(selectedIdx);
            return next;
          });
        }}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            setActiveIdx(selectedIdx);
            setOpen(true);
          }
        }}
      >
        <span className="clean-select-prefix">{label}</span>
        <span className="clean-select-val font-mono">{selected?.label}</span>
        <ChevronDownIcon
          width={14}
          height={14}
          style={{
            color: "var(--pine)",
            transform: open ? "rotate(180deg)" : "rotate(0deg)",
            transition: "transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)",
            flexShrink: 0,
          }}
        />
      </button>

      <div
        className={`clean-select-menu${alignRight ? " align-right" : ""}`}
        data-open={open ? "true" : "false"}
        role="listbox"
        aria-labelledby={id}
        aria-hidden={!open}
      >
        {options.map((opt, idx) => {
          const isSel = opt.value === value;
          const isHighlighted = idx === activeIdx;
          return (
            <button
              key={String(opt.value)}
              type="button"
              role="option"
              tabIndex={open ? 0 : -1}
              aria-selected={isSel}
              className="clean-select-option"
              style={
                isHighlighted
                  ? { backgroundColor: "rgba(46, 68, 61, 0.11)" }
                  : undefined
              }
              onMouseEnter={() => setActiveIdx(idx)}
              onClick={() => {
                onChange(opt.value);
                setOpen(false);
                triggerRef.current?.focus();
              }}
            >
              <span className="font-mono">{opt.label}</span>
              {isSel && <span style={{ color: "var(--pine)", fontWeight: 700 }}>✓</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

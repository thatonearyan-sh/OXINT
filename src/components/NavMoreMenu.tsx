"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDownIcon } from "./Icons";

export interface NavMoreItem {
  href: string;
  label: string;
  prefetch?: boolean;
}

interface NavMoreMenuProps {
  items: NavMoreItem[];
  activePath?: string | null;
  ariaLabel?: string;
  triggerLabel?: string;
  isActive?: boolean;
  onNavigate?: () => void;
}

export function NavMoreMenu({
  items,
  activePath = null,
  ariaLabel = "More pages",
  triggerLabel = "More",
  isActive = false,
  onNavigate,
}: NavMoreMenuProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openedAtRef = useRef<number>(0);

  const cancelClose = () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const openOnPointer = () => {
    cancelClose();
    if (!open) {
      openedAtRef.current = Date.now();
      setOpen(true);
    }
  };

  const scheduleClose = () => {
    cancelClose();
    closeTimerRef.current = setTimeout(() => {
      setOpen(false);
      closeTimerRef.current = null;
    }, 130);
  };

  useEffect(() => {
    return () => cancelClose();
  }, []);

  useEffect(() => {
    setOpen(false);
  }, [activePath]);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div
      className="nav-dropdown-wrap"
      ref={wrapRef}
      onPointerEnter={(e) => {
        if (e.pointerType !== "touch") {
          openOnPointer();
        }
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== "touch") {
          scheduleClose();
        }
      }}
    >
      <button
        type="button"
        className="nav-tab-btn"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-current={isActive ? "page" : undefined}
        onClick={() => {
          cancelClose();
          if (open && Date.now() - openedAtRef.current < 320) {
            return;
          }
          setOpen((prev) => !prev);
        }}
      >
        <span>{triggerLabel}</span>
        <ChevronDownIcon
          width={13}
          height={13}
          style={{
            transform: open ? "rotate(180deg)" : "rotate(0deg)",
            transition: "transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)",
          }}
        />
      </button>

      <div
        className="nav-dropdown-menu"
        data-open={open ? "true" : "false"}
        role="menu"
        aria-label={ariaLabel}
        aria-hidden={!open}
      >
        {items.map((item) => {
          const itemCurrent = Boolean(activePath && activePath.startsWith(item.href));
          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch={item.prefetch ?? false}
              tabIndex={open ? 0 : -1}
              role="menuitem"
              aria-current={itemCurrent ? "page" : undefined}
              className="nav-dropdown-item"
              onClick={() => {
                cancelClose();
                setOpen(false);
                onNavigate?.();
              }}
            >
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

"use client";

import { useState } from "react";
import { ChevronDownIcon } from "./Icons";

interface FooterColumnDrawerProps {
  title: string;
  children: React.ReactNode;
}

export function FooterColumnDrawer({ title, children }: FooterColumnDrawerProps) {
  const [open, setOpen] = useState(false);

  return (
    <div className="footer-col-group">
      <button
        type="button"
        className="footer-col-trigger"
        aria-expanded={open}
        onClick={() => setOpen((p) => !p)}
      >
        <span>{title}</span>
        <ChevronDownIcon
          width={15}
          height={15}
          className="footer-col-chevron"
          style={{
            transform: open ? "rotate(180deg)" : "rotate(0deg)",
            transition: "transform 0.25s cubic-bezier(0.22, 1, 0.36, 1)",
          }}
        />
      </button>
      <strong className="footer-col-heading">{title}</strong>
      <div className="footer-drawer-collapse" data-open={open ? "true" : "false"}>
        <div className="footer-col-links" data-open={open ? "true" : "false"}>
          {children}
        </div>
      </div>
    </div>
  );
}

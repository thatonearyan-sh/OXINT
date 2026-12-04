"use client";

import { useId, useState } from "react";

interface FooterColumnDrawerProps {
  title: string;
  children: React.ReactNode;
}

export function FooterColumnDrawer({ title, children }: FooterColumnDrawerProps) {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  return (
    <div className="footer-col-group">
      <button
        type="button"
        className="footer-col-trigger"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((p) => !p)}
      >
        <span>{title}</span>
        <span className="footer-drawer-plus" aria-hidden="true" />
      </button>
      <strong className="footer-col-heading">{title}</strong>
      <div id={panelId} className="footer-drawer-collapse" data-open={open ? "true" : "false"}>
        <div className="footer-col-links" data-open={open ? "true" : "false"}>
          {children}
        </div>
      </div>
    </div>
  );
}

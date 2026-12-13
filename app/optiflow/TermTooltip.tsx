"use client";

import { useState } from "react";
import { PLAIN_GLOSSARY } from "./format";

interface TermTooltipProps {
  termKey: keyof typeof PLAIN_GLOSSARY;
  label: string;
  className?: string;
}

export function TermTooltip({ termKey, label, className = "" }: TermTooltipProps) {
  const [open, setOpen] = useState(false);
  const entry = PLAIN_GLOSSARY[termKey];
  if (!entry) return <span className={className}>{label}</span>;

  return (
    <span
      className={`relative inline-flex items-center gap-1 ${className}`}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        onBlur={() => setOpen(false)}
        aria-expanded={open}
        className="inline-flex items-center gap-1 bg-transparent border-0 p-0 text-inherit font-inherit cursor-help underline decoration-dotted underline-offset-4"
        style={{ textDecorationColor: "var(--border-strong)" }}
      >
        <span>{label}</span>
        <span
          aria-hidden="true"
          className="inline-flex items-center justify-center w-4 h-4 rounded-full text-[11px] font-semibold"
          style={{
            background: "var(--bg-surface-elevated)",
            color: "var(--text-secondary)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          ?
        </span>
      </button>
      {open ? (
        <span
          role="tooltip"
          className="of-glass absolute left-0 bottom-full mb-2 z-50 w-64 p-3 rounded-xl text-left text-xs leading-relaxed pointer-events-none"
          style={{
            border: "1px solid var(--border-strong)",
            color: "var(--text-primary)",
            boxShadow: "var(--shadow-soft)",
          }}
        >
          <strong className="block mb-1 text-[13px]" style={{ color: "var(--text-primary)" }}>
            {entry.title}
          </strong>
          <span style={{ color: "var(--text-secondary)" }}>{entry.body}</span>
        </span>
      ) : null}
    </span>
  );
}

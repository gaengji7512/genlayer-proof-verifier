"use client";

import { useEffect } from "react";
import { CONTRACT_SOURCE } from "@/lib/contract-source";
import { STUDIO_URL } from "@/lib/networks";
import { CopyButton } from "@/components/primitives";
import { CodeIcon, ExternalIcon, XIcon } from "@/components/icons";

function downloadSource() {
  const blob = new Blob([CONTRACT_SOURCE], { type: "text/x-python;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "contract.py";
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export function ContractDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  const lines = CONTRACT_SOURCE.replace(/\n$/, "").split("\n");

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 p-3 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="contract-drawer-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="mt-4 flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-ink-900 shadow-2xl sm:mt-10">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2">
            <CodeIcon className="h-4 w-4 text-iris-300" />
            <h3 id="contract-drawer-title" className="text-sm font-semibold text-white">
              contract.py
            </h3>
            <span className="mono text-[10px] text-mist-600">{lines.length} lines</span>
          </div>
          <div className="flex items-center gap-1.5">
            <CopyButton value={CONTRACT_SOURCE} label="Copy source" />
            <button type="button" className="btn-quiet" onClick={downloadSource}>
              Download
            </button>
            <a
              className="btn-quiet"
              href={STUDIO_URL}
              target="_blank"
              rel="noreferrer noopener"
            >
              <ExternalIcon className="h-3.5 w-3.5" />
              <span>Open Studio</span>
            </a>
            <button
              type="button"
              className="btn-quiet"
              onClick={onClose}
              aria-label="Close contract source"
              autoFocus
            >
              <XIcon className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="overflow-auto bg-ink-950/80">
          <pre className="min-w-full p-0 text-[12px] leading-[1.65]">
            <code>
              {lines.map((line, index) => (
                <span key={index} className="flex">
                  <span className="sticky left-0 w-11 shrink-0 select-none bg-ink-950/90 pr-3 text-right text-[10px] text-mist-600">
                    {index + 1}
                  </span>
                  <span className="mono whitespace-pre pr-6 text-mist-200">
                    {line || " "}
                  </span>
                </span>
              ))}
            </code>
          </pre>
        </div>

        <div className="border-t border-white/10 px-4 py-3 text-[11px] leading-relaxed text-mist-500 sm:px-5">
          Deploy this file in GenLayer Studio (New contract → paste → Deploy), then copy the
          deployed address into the Contract panel above.
        </div>
      </div>
    </div>
  );
}

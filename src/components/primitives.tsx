"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckIcon, CopyIcon } from "@/components/icons";

export function CopyButton({
  value,
  label = "Copy",
  copiedLabel = "Copied",
  className = "btn-quiet",
}: {
  value: string;
  label?: string;
  copiedLabel?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const onCopy = useCallback(async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        const area = document.createElement("textarea");
        area.value = value;
        area.setAttribute("readonly", "");
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        document.execCommand("copy");
        document.body.removeChild(area);
      }
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }, [value]);

  return (
    <button type="button" onClick={onCopy} className={className} aria-live="polite">
      {copied ? (
        <CheckIcon className="h-3.5 w-3.5 text-mint-400" />
      ) : (
        <CopyIcon className="h-3.5 w-3.5" />
      )}
      <span>{copied ? copiedLabel : label}</span>
    </button>
  );
}

export function StatusDot({ tone }: { tone: "idle" | "live" | "ok" | "warn" | "error" }) {
  const color =
    tone === "ok"
      ? "bg-mint-400"
      : tone === "live"
        ? "bg-aqua-400"
        : tone === "warn"
          ? "bg-amber-400"
          : tone === "error"
            ? "bg-rose-400"
            : "bg-mist-600";
  const pulse = tone === "live" ? "animate-pulse-soft" : "";
  return (
    <span className="relative inline-flex h-2 w-2">
      <span className={`h-2 w-2 rounded-full ${color} ${pulse}`} />
      {tone === "live" ? (
        <span className={`absolute inset-0 h-2 w-2 rounded-full ${color} opacity-50 animate-ping`} />
      ) : null}
    </span>
  );
}

export function Notice({
  kind,
  children,
}: {
  kind: "info" | "warn" | "error";
  children: React.ReactNode;
}) {
  const styles =
    kind === "error"
      ? "border-rose-400/30 bg-rose-400/[0.07] text-rose-300"
      : kind === "warn"
        ? "border-amber-400/30 bg-amber-400/[0.07] text-amber-300"
        : "border-aqua-400/25 bg-aqua-400/[0.06] text-aqua-300";
  return (
    <div className={`rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${styles}`}>
      {children}
    </div>
  );
}

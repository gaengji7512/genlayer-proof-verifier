"use client";

import type { VerificationStats } from "@/lib/genlayer";
import { RefreshIcon, Spinner, ExternalIcon } from "@/components/icons";
import { StatusDot } from "@/components/primitives";

export type StatsState =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "ready"; data: VerificationStats }
  | { state: "error"; message: string };

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-white/[0.07] bg-ink-950/50 px-3 py-2.5">
      <p className="text-[10px] uppercase tracking-[0.12em] text-mist-600">{label}</p>
      <p className="mono mt-1 text-lg font-semibold leading-none text-white">{value}</p>
    </div>
  );
}

export function StatsPanel({
  status,
  onRefresh,
  disabled,
}: {
  status: StatsState;
  onRefresh: () => void;
  disabled: boolean;
}) {
  const data = status.state === "ready" ? status.data : null;
  const rate =
    data && data.verifiedCount > 0
      ? Math.round((data.matchedCount / data.verifiedCount) * 100)
      : 0;

  return (
    <section className="card">
      <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-4">
        <div className="flex items-center gap-2">
          <StatusDot tone={status.state === "error" ? "error" : data ? "ok" : "idle"} />
          <h2 className="text-sm font-semibold text-white">On-chain state</h2>
          <span className="mono rounded-md border border-white/10 bg-white/[0.03] px-1.5 py-0.5 text-[10px] text-mist-500">
            get_stats()
          </span>
        </div>
        <button
          type="button"
          className="btn-quiet"
          onClick={onRefresh}
          disabled={disabled || status.state === "loading"}
          aria-label="Refresh on-chain state"
        >
          {status.state === "loading" ? (
            <Spinner className="h-3 w-3" />
          ) : (
            <RefreshIcon className="h-3.5 w-3.5" />
          )}
          <span>Refresh</span>
        </button>
      </div>

      <div className="card-pad space-y-3">
        {status.state === "idle" ? (
          <p className="text-xs leading-relaxed text-mist-500">
            {disabled
              ? "Set a contract address to read its state."
              : "Loading the latest state…"}
          </p>
        ) : status.state === "error" ? (
          <p className="rounded-lg border border-rose-400/25 bg-rose-400/[0.06] px-3 py-2 text-[11px] leading-relaxed text-rose-300">
            {status.message}
          </p>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2">
              <Tile label="Verified" value={data ? data.verifiedCount.toLocaleString() : "—"} />
              <Tile label="Matched" value={data ? data.matchedCount.toLocaleString() : "—"} />
              <Tile label="Match rate" value={data && data.verifiedCount ? `${rate}%` : "—"} />
            </div>

            {data && data.verifiedCount === 0 ? (
              <p className="text-[11px] leading-relaxed text-mist-500">
                This contract has not verified anything yet. Your first write creates the
                initial record.
              </p>
            ) : null}

            {data && data.latestUrl ? (
              <div className="rounded-xl border border-white/[0.07] bg-ink-950/40 px-3.5 py-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] uppercase tracking-[0.12em] text-mist-600">
                    Latest record
                  </span>
                  <span
                    className={`pill ${
                      data.latestResult
                        ? "border-mint-400/30 bg-mint-400/10 text-mint-300"
                        : "border-amber-400/30 bg-amber-400/10 text-amber-300"
                    }`}
                  >
                    {data.latestResult ? "true" : "false"}
                  </span>
                </div>

                <p className="mt-1.5 text-[12px] font-medium text-mist-100">
                  “{data.latestKeyword}”
                </p>

                <a
                  href={data.latestUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="mt-0.5 inline-flex max-w-full items-center gap-1 break-all text-[11px] text-iris-300 hover:text-iris-400"
                >
                  <span className="break-all">{data.latestUrl}</span>
                  <ExternalIcon className="h-3 w-3 shrink-0" />
                </a>

                {data.latestReason ? (
                  <p className="mt-2 border-t border-white/[0.06] pt-2 text-[11px] leading-relaxed text-mist-400">
                    {data.latestReason}
                  </p>
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}

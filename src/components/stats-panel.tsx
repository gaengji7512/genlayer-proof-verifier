"use client";

import { useState } from "react";
import type { RequestRecord, VerificationStats } from "@/lib/genlayer";
import { RefreshIcon, Spinner, ExternalIcon, AlertIcon } from "@/components/icons";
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

function RecordView({ record }: { record: RequestRecord }) {
  return (
    <div className="rounded-xl border border-white/[0.07] bg-ink-950/40 px-3.5 py-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] uppercase tracking-[0.12em] text-mist-600">
          get_request_result
        </span>
        <span
          className={`pill ${
            record.matches
              ? "border-mint-400/30 bg-mint-400/10 text-mint-300"
              : "border-amber-400/30 bg-amber-400/10 text-amber-300"
          }`}
        >
          {record.matches ? "true" : "false"}
        </span>
      </div>

      <p className="mono mt-1.5 break-all text-[10px] text-mist-500">{record.requestId}</p>
      <p className="mt-1 text-[12px] font-medium text-mist-100">“{record.keyword}”</p>
      <a
        href={record.url}
        target="_blank"
        rel="noreferrer noopener"
        className="mt-0.5 inline-flex max-w-full items-center gap-1 break-all text-[11px] text-iris-300 hover:text-iris-400"
      >
        <span className="break-all">{record.url}</span>
        <ExternalIcon className="h-3 w-3 shrink-0" />
      </a>

      {record.reason ? (
        <p className="mt-2 border-t border-white/[0.06] pt-2 text-[11px] leading-relaxed text-mist-400">
          {record.reason}
        </p>
      ) : null}

      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 border-t border-white/[0.06] pt-2 text-[10px] text-mist-600">
        <div className="flex justify-between gap-2">
          <dt>seq</dt>
          <dd className="mono text-mist-400">{record.seq || "—"}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>page fingerprint</dt>
          <dd className="mono text-mist-400">{record.fingerprint || "—"}</dd>
        </div>
      </dl>
    </div>
  );
}

export function StatsPanel({
  status,
  onRefresh,
  onLookup,
  disabled,
}: {
  status: StatsState;
  onRefresh: () => void;
  onLookup: (requestId: string) => Promise<RequestRecord | null>;
  disabled: boolean;
}) {
  const data = status.state === "ready" ? status.data : null;
  const rate =
    data && data.verifiedCount > 0
      ? Math.round((data.matchedCount / data.verifiedCount) * 100)
      : 0;

  const [lookupId, setLookupId] = useState("");
  const [lookupState, setLookupState] = useState<
    | { state: "idle" }
    | { state: "loading" }
    | { state: "ready"; record: RequestRecord }
    | { state: "missing"; requestId: string }
    | { state: "error"; message: string }
  >({ state: "idle" });

  async function lookup() {
    const requestId = lookupId.trim();
    if (!requestId) return;
    setLookupState({ state: "loading" });
    try {
      const record = await onLookup(requestId);
      if (record) setLookupState({ state: "ready", record });
      else setLookupState({ state: "missing", requestId });
    } catch (error) {
      setLookupState({
        state: "error",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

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
            {disabled ? "Set a contract address to read its state." : "Loading the latest state…"}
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

            <p className="text-[11px] leading-relaxed text-mist-500">
              Counters are aggregate only. A verdict is always read per submission with{" "}
              <span className="mono text-mist-300">get_request_result(request_id)</span> — this
              contract has no global “latest result” to mix requests up with.
            </p>

            <div className="rounded-xl border border-white/[0.07] bg-ink-950/40 px-3.5 py-3">
              <label className="text-[10px] uppercase tracking-[0.12em] text-mist-600" htmlFor="lookup-id">
                Look up a request_id
              </label>
              <div className="mt-1.5 flex gap-2">
                <input
                  id="lookup-id"
                  className="input mono text-[11px]"
                  placeholder="request_id from a submission"
                  value={lookupId}
                  onChange={(event) => {
                    setLookupId(event.target.value);
                    setLookupState({ state: "idle" });
                  }}
                  spellCheck={false}
                  autoComplete="off"
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      void lookup();
                    }
                  }}
                />
                <button
                  type="button"
                  className="btn-ghost shrink-0"
                  onClick={() => void lookup()}
                  disabled={disabled || !lookupId.trim() || lookupState.state === "loading"}
                >
                  {lookupState.state === "loading" ? <Spinner className="h-3 w-3" /> : null}
                  Read
                </button>
              </div>

              {lookupState.state === "missing" ? (
                <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-relaxed text-amber-300">
                  <AlertIcon className="mt-0.5 h-3 w-3 shrink-0" />
                  <span>
                    No record for <span className="mono">{lookupState.requestId}</span> — it was
                    never recorded (failed, invalid, or a different contract).
                  </span>
                </p>
              ) : lookupState.state === "error" ? (
                <p className="mt-2 text-[11px] leading-relaxed text-rose-300">
                  {lookupState.message}
                </p>
              ) : lookupState.state === "ready" ? (
                <div className="mt-2">
                  <RecordView record={lookupState.record} />
                </div>
              ) : null}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

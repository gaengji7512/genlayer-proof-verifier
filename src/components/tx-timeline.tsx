"use client";

import { useEffect, useState } from "react";
import type { TxStage } from "@/lib/genlayer";
import { explorerTxUrl, type NetworkKey } from "@/lib/networks";
import { CopyButton, StatusDot } from "@/components/primitives";
import {
  AlertIcon,
  CheckIcon,
  ExternalIcon,
  Spinner,
  XIcon,
} from "@/components/icons";

export type TxView = {
  stage: TxStage;
  hash?: string;
  statusName?: string;
  phaseLabel?: string;
  executionResult?: string;
  error?: string;
  startedAt?: number;
  finishedAt?: number;
};

export type Verdict = {
  matches: boolean;
  reason: string;
  url: string;
  keyword: string;
};

const STEPS = [
  { title: "Signed & submitted", hint: "Your wallet signs, the node accepts the write" },
  { title: "Validator consensus", hint: "Each validator re-fetches the page and runs the AI task" },
  { title: "Finalized", hint: "Verdict and counters are written to contract state" },
];

function stepState(index: number, stage: TxStage): "done" | "active" | "pending" | "failed" {
  const order: TxStage[] = ["signing", "submitted", "consensus", "decided", "finalized"];
  const currentIndex = order.indexOf(stage);

  if (stage === "failed") {
    // Everything before the consensus step is done; the current stage failed.
    return index <= 0 ? "failed" : "pending";
  }
  if (stage === "idle") return "pending";

  const thresholds = [1, 2, 4]; // stage index needed to consider step `index` done
  if (currentIndex >= thresholds[index]) return "done";
  const activeThreshold = [0, 1, 3];
  if (currentIndex >= activeThreshold[index]) return "active";
  return "pending";
}

function useElapsed(startedAt?: number, finishedAt?: number) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!startedAt || finishedAt) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [startedAt, finishedAt]);

  if (!startedAt) return null;
  const end = finishedAt ?? now;
  const seconds = Math.max(0, Math.round((end - startedAt) / 1000));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return minutes > 0 ? `${minutes}m ${rest.toString().padStart(2, "0")}s` : `${rest}s`;
}

export function TransactionPanel({
  tx,
  network,
  verdict,
}: {
  tx: TxView;
  network: NetworkKey;
  verdict: Verdict | null;
}) {
  const elapsed = useElapsed(tx.startedAt, tx.finishedAt);
  const failed = tx.stage === "failed";
  const active = ["signing", "submitted", "consensus", "decided"].includes(tx.stage);
  const txHash = tx.hash;

  return (
    <section className={`card ${active ? "live-border" : ""}`}>
      <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-4">
        <div className="flex items-center gap-2">
          <StatusDot tone={failed ? "error" : active ? "live" : tx.stage === "finalized" ? "ok" : "idle"} />
          <h2 className="text-sm font-semibold text-white">Transaction</h2>
        </div>
        <div className="flex items-center gap-2 text-[11px] text-mist-500">
          {tx.statusName ? (
            <span className="mono rounded-md border border-white/10 bg-white/[0.03] px-1.5 py-0.5">
              {tx.statusName}
            </span>
          ) : null}
          {elapsed ? <span>{elapsed}</span> : null}
        </div>
      </div>

      <div className="card-pad space-y-5">
        {tx.stage === "idle" ? (
          <p className="text-xs leading-relaxed text-mist-500">
            No transaction yet. Submit a verification and this panel follows it from
            signature to finality.
          </p>
        ) : (
          <ol className="space-y-4">
            {STEPS.map((step, index) => {
              const state = stepState(index, tx.stage);
              return (
                <li key={step.title} className="flex gap-3">
                  <div className="flex flex-col items-center">
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold ${
                        state === "done"
                          ? "border-mint-400/40 bg-mint-400/15 text-mint-300"
                          : state === "active"
                            ? "border-aqua-400/50 bg-aqua-400/10 text-aqua-300"
                            : state === "failed"
                              ? "border-rose-400/40 bg-rose-400/10 text-rose-300"
                              : "border-white/10 bg-white/[0.02] text-mist-600"
                      }`}
                    >
                      {state === "done" ? (
                        <CheckIcon className="h-3.5 w-3.5" />
                      ) : state === "failed" ? (
                        <XIcon className="h-3.5 w-3.5" />
                      ) : state === "active" ? (
                        <Spinner className="h-3 w-3" />
                      ) : (
                        index + 1
                      )}
                    </span>
                    {index < STEPS.length - 1 ? (
                      <span
                        className={`mt-1 w-px flex-1 ${
                          stepState(index + 1, tx.stage) === "pending"
                            ? "bg-white/10"
                            : "bg-mint-400/30"
                        }`}
                        style={{ minHeight: 18 }}
                      />
                    ) : null}
                  </div>
                  <div className="-mt-0.5 pb-1">
                    <p
                      className={`text-[13px] font-medium ${
                        state === "pending" ? "text-mist-500" : "text-mist-100"
                      }`}
                    >
                      {step.title}
                    </p>
                    <p className="text-[11px] leading-relaxed text-mist-600">
                      {index === 1 && state === "active" && tx.phaseLabel
                        ? tx.phaseLabel
                        : step.hint}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        )}

        {tx.stage === "signing" ? (
          <p className="text-[11px] text-mist-500">Approve the transaction in your wallet…</p>
        ) : null}

        {tx.executionResult && tx.executionResult !== "FINISHED_WITH_RETURN" ? (
          <div className="flex items-start gap-2 rounded-xl border border-amber-400/25 bg-amber-400/[0.06] px-3 py-2 text-[11px] leading-relaxed text-amber-300">
            <AlertIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              Execution finished with <span className="mono">{tx.executionResult}</span>. The
              contract reverted, so state was not updated — check the URL and that the page is
              publicly reachable.
            </span>
          </div>
        ) : null}

        {tx.error ? (
          <div className="rounded-xl border border-rose-400/25 bg-rose-400/[0.06] px-3 py-2 text-[11px] leading-relaxed text-rose-300">
            {tx.error}
          </div>
        ) : null}

        {txHash ? (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-ink-950/50 px-3.5 py-2.5">
            <div className="min-w-0">
              <p className="text-[10px] uppercase tracking-wider text-mist-600">Transaction hash</p>
              <p className="mono truncate text-[12px] text-mist-200" title={txHash}>
                {txHash}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <CopyButton value={txHash} label="Copy" className="btn-quiet" />
              <a
                className="btn-quiet"
                href={explorerTxUrl(network, txHash)}
                target="_blank"
                rel="noreferrer noopener"
              >
                <ExternalIcon className="h-3.5 w-3.5" />
                <span>Explorer</span>
              </a>
            </div>
          </div>
        ) : null}

        {verdict ? (
          <div
            className={`animate-fade-up rounded-xl border px-4 py-3.5 ${
              verdict.matches
                ? "border-mint-400/30 bg-mint-400/[0.07]"
                : "border-amber-400/30 bg-amber-400/[0.07]"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={`text-[11px] font-semibold uppercase tracking-[0.14em] ${
                  verdict.matches ? "text-mint-300" : "text-amber-300"
                }`}
              >
                {verdict.matches ? "Condition matched" : "Condition not matched"}
              </span>
              <span className="mono rounded-md border border-white/10 bg-black/20 px-1.5 py-0.5 text-[10px] text-mist-300">
                {verdict.matches ? "true" : "false"}
              </span>
            </div>
            <p className="mt-1.5 text-[12px] leading-relaxed text-mist-200">
              {verdict.reason || "The validators accepted this verdict."}
            </p>
            <p className="mt-1.5 break-all text-[11px] text-mist-500">
              “{verdict.keyword}” on {verdict.url}
            </p>
          </div>
        ) : null}
      </div>
    </section>
  );
}

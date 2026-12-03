"use client";

import { useEffect, useState } from "react";
import { ADDRESS_PATTERN, truncateMiddle, type WalletAddress } from "@/lib/genlayer";
import { explorerAddressUrl, STUDIO_URL, type NetworkKey } from "@/lib/networks";
import { CopyButton, StatusDot } from "@/components/primitives";
import { CodeIcon, ExternalIcon, Spinner } from "@/components/icons";

export type ProbeState =
  | { state: "idle" }
  | { state: "checking" }
  | { state: "ok"; methods: string[] }
  | { state: "error"; message: string };

export function ContractPanel({
  network,
  address,
  probe,
  onSave,
  onCheck,
  onOpenSource,
}: {
  network: NetworkKey;
  address: string;
  probe: ProbeState;
  onSave: (address: WalletAddress | null) => void;
  onCheck: () => void;
  onOpenSource: () => void;
}) {
  const [draft, setDraft] = useState(address);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(address);
  }, [address]);

  const dirty = draft.trim() !== address;

  function save() {
    const value = draft.trim();
    if (!value) {
      setError(null);
      onSave(null);
      return;
    }
    if (!ADDRESS_PATTERN.test(value)) {
      setError("That is not a 42-character 0x address.");
      return;
    }
    setError(null);
    onSave(value as WalletAddress);
  }

  return (
    <section className="card">
      <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-4">
        <div className="flex items-center gap-2">
          <StatusDot tone={address ? (probe.state === "ok" ? "ok" : probe.state === "error" ? "error" : "idle") : "idle"} />
          <h2 className="text-sm font-semibold text-white">Contract</h2>
        </div>
        <button type="button" className="btn-quiet" onClick={onOpenSource}>
          <CodeIcon className="h-3.5 w-3.5" />
          <span>contract.py</span>
        </button>
      </div>

      <div className="card-pad space-y-3">
        <div>
          <label className="label" htmlFor="contract-address">
            Deployed ContentVerifier address
          </label>
          <div className="flex gap-2">
            <input
              id="contract-address"
              className="input mono text-[12px]"
              placeholder="0x…"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              spellCheck={false}
              autoComplete="off"
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  save();
                }
              }}
            />
            <button type="button" className="btn-ghost shrink-0" onClick={save} disabled={!dirty && !!address}>
              Save
            </button>
          </div>
          {error ? <p className="mt-1.5 text-[11px] text-rose-300">{error}</p> : null}
        </div>

        {address ? (
          <div className="rounded-xl border border-white/10 bg-ink-950/50 px-3.5 py-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] uppercase tracking-wider text-mist-600">
                Active contract
              </span>
              <div className="flex items-center gap-1">
                <CopyButton value={address} />
                <a
                  className="btn-quiet"
                  href={explorerAddressUrl(network, address)}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  <ExternalIcon className="h-3.5 w-3.5" />
                  <span>Explorer</span>
                </a>
              </div>
            </div>
            <p className="mono mt-1 text-[13px] text-mist-100" title={address}>
              {truncateMiddle(address, 12, 8)}
            </p>

            <div className="mt-2 flex items-start justify-between gap-3">
              <div className="text-[11px] leading-relaxed">
                {probe.state === "idle" ? (
                  <span className="text-mist-500">Not verified against the chain yet.</span>
                ) : probe.state === "checking" ? (
                  <span className="inline-flex items-center gap-2 text-mist-300">
                    <Spinner /> Reading contract schema…
                  </span>
                ) : probe.state === "ok" ? (
                  <span className="text-mint-400">
                    ContentVerifier confirmed · {probe.methods.length} methods
                  </span>
                ) : (
                  <span className="text-rose-300">{probe.message}</span>
                )}
              </div>
              <button
                type="button"
                className="btn-quiet shrink-0"
                onClick={onCheck}
                disabled={probe.state === "checking"}
              >
                Check
              </button>
            </div>

            {probe.state === "ok" ? (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {probe.methods.map((method) => (
                  <span
                    key={method}
                    className="mono rounded-md border border-white/10 bg-white/[0.03] px-1.5 py-0.5 text-[10px] text-mist-300"
                  >
                    {method}()
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        ) : (
          <p className="text-[11px] leading-relaxed text-mist-600">
            Nothing saved for this network. Deploy <span className="mono text-mist-300">contract.py</span>{" "}
            in GenLayer Studio, then paste the address here — it is remembered per
            network in this browser.
          </p>
        )}

        <div className="flex items-center justify-between gap-2 pt-1">
          <a
            className="link inline-flex items-center gap-1 text-[11px]"
            href={STUDIO_URL}
            target="_blank"
            rel="noreferrer noopener"
          >
            Deploy in GenLayer Studio
            <ExternalIcon className="h-3 w-3" />
          </a>
          <span className="text-[10px] text-mist-600">Saved locally</span>
        </div>
      </div>
    </section>
  );
}

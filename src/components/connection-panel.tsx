"use client";

import { CopyButton, StatusDot } from "@/components/primitives";
import {
  ExternalIcon,
  Spinner,
  WalletIcon,
  BoltIcon,
} from "@/components/icons";
import { explorerAddressUrl, NETWORK_LIST, type NetworkKey } from "@/lib/networks";
import { formatGen, truncateMiddle, type WalletAddress } from "@/lib/genlayer";

export type WalletSummary = {
  kind: "wallet" | "local";
  address: WalletAddress;
};

export function ConnectionPanel({
  network,
  onNetworkChange,
  wallet,
  balance,
  connecting,
  onConnectWallet,
  onUseTestSigner,
  onDisconnect,
  info,
  warning,
}: {
  network: NetworkKey;
  onNetworkChange: (network: NetworkKey) => void;
  wallet: WalletSummary | null;
  balance?: bigint;
  connecting: boolean;
  onConnectWallet: () => void;
  onUseTestSigner: () => void;
  onDisconnect: () => void;
  info?: string | null;
  warning?: string | null;
}) {
  return (
    <section className="card">
      <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-4">
        <div className="flex items-center gap-2">
          <StatusDot tone={wallet ? "ok" : "idle"} />
          <h2 className="text-sm font-semibold text-white">Connection</h2>
        </div>
        <span className="text-[11px] text-mist-600">
          {wallet ? (wallet.kind === "wallet" ? "Injected wallet" : "In-browser signer") : "Not connected"}
        </span>
      </div>

      <div className="card-pad space-y-5">
        <div>
          <span className="label">Network</span>
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-ink-950/60 p-1">
            {NETWORK_LIST.map((option) => {
              const active = option.key === network;
              return (
                <button
                  key={option.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onNetworkChange(option.key)}
                  className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
                    active
                      ? "bg-white/[0.09] text-white shadow-sm"
                      : "text-mist-500 hover:text-mist-200"
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-mist-600">
            {NETWORK_LIST.find((option) => option.key === network)?.description}
          </p>
        </div>

        {wallet ? (
          <div className="space-y-3">
            <div className="rounded-xl border border-white/10 bg-ink-950/50 px-3.5 py-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] uppercase tracking-wider text-mist-600">
                  Signer address
                </span>
                <div className="flex items-center gap-1">
                  <CopyButton value={wallet.address} className="btn-quiet" />
                  <a
                    className="btn-quiet"
                    href={explorerAddressUrl(network, wallet.address)}
                    target="_blank"
                    rel="noreferrer noopener"
                  >
                    <ExternalIcon className="h-3.5 w-3.5" />
                    <span>Explorer</span>
                  </a>
                </div>
              </div>
              <p className="mono mt-1 text-[13px] text-mist-100" title={wallet.address}>
                {truncateMiddle(wallet.address, 10, 8)}
              </p>
              <div className="mt-2 flex items-center justify-between text-[11px] text-mist-500">
                <span>Balance</span>
                <span className="mono text-mist-300">
                  {balance === undefined ? "…" : `${formatGen(balance)} GEN`}
                </span>
              </div>
            </div>

            {balance === 0n ? (
              <p className="text-[11px] leading-relaxed text-amber-300">
                This signer has no GEN yet. A write needs gas — fund it from the{" "}
                <a
                  className="link"
                  href={network === "studionet" ? "https://studio.genlayer.com" : "https://testnet-faucet.genlayer.foundation"}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  {network === "studionet" ? "Studio simulator" : "Bradbury faucet"}
                </a>{" "}
                first.
              </p>
            ) : null}

            <button type="button" className="btn-ghost w-full" onClick={onDisconnect}>
              Disconnect
            </button>
          </div>
        ) : (
          <div className="space-y-2.5">
            <button
              type="button"
              className="btn-primary w-full"
              onClick={onConnectWallet}
              disabled={connecting}
            >
              {connecting ? <Spinner /> : <WalletIcon className="h-4 w-4" />}
              Connect browser wallet
            </button>
            <button
              type="button"
              className="btn-ghost w-full"
              onClick={onUseTestSigner}
              disabled={connecting}
            >
              {connecting ? <Spinner /> : <BoltIcon className="h-4 w-4" />}
              Use a throwaway test signer
            </button>
            <p className="text-[11px] leading-relaxed text-mist-600">
              MetaMask (or any EIP-1193 wallet) signs as you. The test signer is a
              key generated in this tab — nothing to install, kept only for this
              session.
            </p>
          </div>
        )}

        {info ? (
          <p className="rounded-lg border border-aqua-400/20 bg-aqua-400/[0.05] px-3 py-2 text-[11px] leading-relaxed text-aqua-300">
            {info}
          </p>
        ) : null}
        {warning ? (
          <p className="rounded-lg border border-amber-400/25 bg-amber-400/[0.06] px-3 py-2 text-[11px] leading-relaxed text-amber-300">
            {warning}
          </p>
        ) : null}
      </div>
    </section>
  );
}

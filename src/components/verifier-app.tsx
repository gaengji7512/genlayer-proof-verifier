"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ConnectionPanel, type WalletSummary } from "@/components/connection-panel";
import { ContractPanel, type ProbeState } from "@/components/contract-panel";
import { StatsPanel, type StatsState } from "@/components/stats-panel";
import { TransactionPanel, type TxView, type Verdict } from "@/components/tx-timeline";
import { VerifyForm } from "@/components/verify-form";
import { ContractDrawer } from "@/components/contract-drawer";
import {
  ADDRESS_PATTERN,
  createLocalSignerClient,
  createReadClient,
  createWalletClient,
  describeTransaction,
  errorMessage,
  getBalance,
  probeContract,
  readStats,
  requestWalletAddress,
  ensureWalletChain,
  submitVerification,
  type Client,
  type Eip1193Provider,
  type TransactionHash,
  type VerificationStats,
  type WalletAddress,
} from "@/lib/genlayer";
import { isNetworkKey, networkInfo, type NetworkKey } from "@/lib/networks";

const STORAGE = {
  network: "glcv:network",
  contract: (network: NetworkKey) => `glcv:contract:${network}`,
  signerKey: "glcv:signer-key",
};

const POLL_INTERVAL_MS = 3000;
const MAX_POLLS = 100; // ≈ 5 minutes of consensus time
const STATS_AUTO_REFRESH_MS = 30_000;
const BUSY_STAGES = ["signing", "submitted", "consensus", "decided"];

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readStoredNetwork(): NetworkKey | null {
  try {
    const value = localStorage.getItem(STORAGE.network);
    return isNetworkKey(value) ? value : null;
  } catch {
    return null;
  }
}

export function VerifierApp() {
  const [hydrated, setHydrated] = useState(false);
  const [network, setNetwork] = useState<NetworkKey>("testnetBradbury");
  const [readClient, setReadClient] = useState<Client | null>(null);

  const [wallet, setWallet] = useState<WalletSummary | null>(null);
  const [signerClient, setSignerClient] = useState<Client | null>(null);
  const [balance, setBalance] = useState<bigint | undefined>(undefined);
  const [connecting, setConnecting] = useState(false);
  const [connectionInfo, setConnectionInfo] = useState<string | null>(null);
  const [connectionWarning, setConnectionWarning] = useState<string | null>(null);

  const [contractAddress, setContractAddress] = useState("");
  const [probe, setProbe] = useState<ProbeState>({ state: "idle" });
  const [stats, setStats] = useState<StatsState>({ state: "idle" });

  const [tx, setTx] = useState<TxView>({ stage: "idle" });
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const providerRef = useRef<Eip1193Provider | null>(null);
  const privateKeyRef = useRef<`0x${string}` | null>(null);
  const runRef = useRef(0);
  const statsSeq = useRef(0);

  const busy = BUSY_STAGES.includes(tx.stage);
  const addressReady = ADDRESS_PATTERN.test(contractAddress);
  const canWrite = Boolean(signerClient && addressReady);

  useEffect(() => {
    return () => {
      runRef.current += 1;
    };
  }, []);

  /* ---------------------------------------------------------------- hydration */
  useEffect(() => {
    const stored = readStoredNetwork();
    if (stored) setNetwork(stored);
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE.network, network);
    } catch {
      /* storage can be unavailable in private modes */
    }
  }, [hydrated, network]);

  /* -------------------------------------------------------------- read client */
  useEffect(() => {
    let cancelled = false;
    setReadClient(null);
    createReadClient(network)
      .then((client) => {
        if (!cancelled) setReadClient(client);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setStats({ state: "error", message: `Could not reach ${networkInfo(network).label}: ${errorMessage(error)}` });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [network]);

  /* -------------------------------------------- contract address per network */
  useEffect(() => {
    if (!hydrated) return;
    let stored = "";
    try {
      stored = localStorage.getItem(STORAGE.contract(network)) ?? "";
    } catch {
      stored = "";
    }
    setContractAddress(ADDRESS_PATTERN.test(stored) ? stored : "");
    setProbe({ state: "idle" });
    setStats({ state: "idle" });
    setTx({ stage: "idle" });
    setVerdict(null);
  }, [hydrated, network]);

  /* ------------------------------------------------------------ stats loading */
  const refreshStats = useCallback(
    async (addressArg?: string, clientArg?: Client): Promise<VerificationStats | null> => {
      const address = addressArg ?? contractAddress;
      const client = clientArg ?? readClient;
      if (!client || !ADDRESS_PATTERN.test(address)) {
        setStats({ state: "idle" });
        return null;
      }
      const seq = ++statsSeq.current;
      setStats((previous) => (previous.state === "ready" ? previous : { state: "loading" }));
      try {
        const data = await readStats(client, address as WalletAddress);
        if (seq === statsSeq.current) setStats({ state: "ready", data });
        return data;
      } catch (error) {
        if (seq === statsSeq.current) {
          setStats({ state: "error", message: errorMessage(error) });
        }
        return null;
      }
    },
    [contractAddress, readClient],
  );

  useEffect(() => {
    if (!readClient || !addressReady) return;
    void refreshStats();
    const id = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        void refreshStats();
      }
    }, STATS_AUTO_REFRESH_MS);
    return () => clearInterval(id);
  }, [readClient, addressReady, refreshStats]);

  /* -------------------------------------------------------------- schema probe */
  const checkContract = useCallback(
    async (addressArg?: string) => {
      const address = addressArg ?? contractAddress;
      if (!readClient || !ADDRESS_PATTERN.test(address)) return;
      setProbe({ state: "checking" });
      try {
        const result = await probeContract(readClient, address as WalletAddress);
        if (!result.hasVerify) {
          setProbe({
            state: "error",
            message: `Contract found, but it has no ${"verify_url_keyword"}() method (${result.methods.length} methods).`,
          });
          return;
        }
        setProbe({ state: "ok", methods: result.methods });
      } catch (error) {
        setProbe({ state: "error", message: `Could not read the schema: ${errorMessage(error)}` });
      }
    },
    [contractAddress, readClient],
  );

  useEffect(() => {
    if (!readClient || !addressReady) return;
    void checkContract(contractAddress);
  }, [readClient, addressReady, contractAddress, checkContract]);

  /* ------------------------------------------------------------------ balance */
  useEffect(() => {
    if (!readClient || !wallet) {
      setBalance(undefined);
      return;
    }
    let cancelled = false;
    getBalance(readClient, wallet.address)
      .then((value) => {
        if (!cancelled) setBalance(value);
      })
      .catch(() => {
        if (!cancelled) setBalance(undefined);
      });
    return () => {
      cancelled = true;
    };
  }, [readClient, wallet]);

  /* ------------------------------------------------------------------ connect */
  async function connectBrowserWallet() {
    setConnecting(true);
    setConnectionInfo(null);
    setConnectionWarning(null);
    try {
      const provider = (window as unknown as { ethereum?: Eip1193Provider }).ethereum;
      if (!provider) {
        setConnectionWarning(
          "No browser wallet detected. Install MetaMask, or continue with the throwaway test signer.",
        );
        return;
      }
      const address = await requestWalletAddress(provider);
      if (!address) {
        setConnectionWarning("The wallet did not return an account.");
        return;
      }
      const client = await createWalletClient(network, address, provider);
      const switchWarning = await ensureWalletChain(provider, network);

      providerRef.current = provider;
      privateKeyRef.current = null;
      setSignerClient(client);
      setWallet({ kind: "wallet", address });
      setVerdict(null);
      setTx({ stage: "idle" });

      if (switchWarning) {
        setConnectionWarning(
          `Wallet connected, but switching to ${networkInfo(network).label} did not finish: ${switchWarning}`,
        );
      } else {
        setConnectionInfo(`Connected on ${networkInfo(network).label}.`);
      }
    } catch (error) {
      setConnectionWarning(errorMessage(error));
    } finally {
      setConnecting(false);
    }
  }

  async function useTestSigner() {
    setConnecting(true);
    setConnectionInfo(null);
    setConnectionWarning(null);
    try {
      let storedKey: `0x${string}` | null = null;
      try {
        const raw = sessionStorage.getItem(STORAGE.signerKey);
        if (raw && /^0x[0-9a-fA-F]{64}$/.test(raw)) storedKey = raw as `0x${string}`;
      } catch {
        storedKey = null;
      }

      const { client, address, privateKey } = await createLocalSignerClient(network, storedKey ?? undefined);
      try {
        sessionStorage.setItem(STORAGE.signerKey, privateKey);
      } catch {
        /* ignore */
      }

      providerRef.current = null;
      privateKeyRef.current = privateKey;
      setSignerClient(client);
      setWallet({ kind: "local", address });
      setVerdict(null);
      setTx({ stage: "idle" });
      setConnectionInfo(
        network === "testnetBradbury"
          ? "Throwaway signer created for this tab. Fund it from the faucet if the balance is zero."
          : "Throwaway signer created for this tab.",
      );
    } catch (error) {
      setConnectionWarning(errorMessage(error));
    } finally {
      setConnecting(false);
    }
  }

  function disconnect() {
    providerRef.current = null;
    privateKeyRef.current = null;
    try {
      sessionStorage.removeItem(STORAGE.signerKey);
    } catch {
      /* ignore */
    }
    runRef.current += 1;
    setSignerClient(null);
    setWallet(null);
    setBalance(undefined);
    setConnectionInfo(null);
    setConnectionWarning(null);
    setVerdict(null);
    if (tx.stage !== "finalized") setTx({ stage: "idle" });
  }

  /* ---------------------------------------------------------- network switch */
  async function changeNetwork(next: NetworkKey) {
    if (next === network) return;
    runRef.current += 1;
    setNetwork(next);
    setBalance(undefined);
    setConnectionInfo(null);
    setConnectionWarning(null);

    if (!wallet) {
      setSignerClient(null);
      return;
    }

    try {
      if (wallet.kind === "local" && privateKeyRef.current) {
        const { client, address } = await createLocalSignerClient(next, privateKeyRef.current);
        setSignerClient(client);
        setWallet({ kind: "local", address });
      } else if (wallet.kind === "wallet" && providerRef.current) {
        const client = await createWalletClient(next, wallet.address, providerRef.current);
        const warning = await ensureWalletChain(providerRef.current, next);
        setSignerClient(client);
        if (warning) setConnectionWarning(`Network switch: ${warning}`);
      }
    } catch (error) {
      setConnectionWarning(errorMessage(error));
      setSignerClient(null);
    }
  }

  /* --------------------------------------------------------------- save address */
  function saveAddress(address: WalletAddress | null) {
    setContractAddress(address ?? "");
    setProbe({ state: "idle" });
    setVerdict(null);
    try {
      if (address) localStorage.setItem(STORAGE.contract(network), address);
      else localStorage.removeItem(STORAGE.contract(network));
    } catch {
      /* ignore */
    }
    if (!address) {
      setStats({ state: "idle" });
      setTx({ stage: "idle" });
    }
  }

  /* ------------------------------------------------------------------- verify */
  async function handleVerify(url: string, keyword: string) {
    if (!readClient || !signerClient || !addressReady) return;
    const run = ++runRef.current;
    setVerdict(null);
    setTx({
      stage: "signing",
      startedAt: Date.now(),
      phaseLabel: "Waiting for the signature",
    });

    let hash: `0x${string}` | undefined;

    try {
      hash = await submitVerification(signerClient, contractAddress as WalletAddress, url, keyword);
      if (run !== runRef.current) return;

      setTx({
        stage: "submitted",
        hash,
        statusName: "SUBMITTED",
        startedAt: Date.now(),
        phaseLabel: "Submitted to the network",
      });

      let consecutiveErrors = 0;

      for (let poll = 0; poll < MAX_POLLS; poll += 1) {
        await sleep(POLL_INTERVAL_MS);
        if (run !== runRef.current) return;

        let snapshot;
        try {
          const transaction = await readClient.getTransaction({ hash: hash as TransactionHash });
          consecutiveErrors = 0;
          snapshot = describeTransaction(transaction);
        } catch (error) {
          consecutiveErrors += 1;
          if (consecutiveErrors >= 5) {
            throw new Error(`Lost contact with the network while waiting: ${errorMessage(error)}`);
          }
          continue;
        }

        setTx((previous) => ({
          ...previous,
          stage: snapshot.stage,
          statusName: snapshot.statusName,
          phaseLabel: snapshot.phaseLabel,
          executionResult: snapshot.executionResult,
          hash,
        }));

        if (snapshot.stage === "finalized") {
          setTx((previous) => ({ ...previous, finishedAt: Date.now() }));
          const data = await refreshStats(contractAddress, readClient);
          const executed =
            !snapshot.executionResult || snapshot.executionResult === "FINISHED_WITH_RETURN";
          const isThisSubmission =
            data !== null &&
            data.latestUrl === url &&
            data.latestKeyword === keyword;
          if (data && executed && isThisSubmission && run === runRef.current) {
            setVerdict({
              matches: data.latestResult,
              reason: data.latestReason,
              url,
              keyword,
            });
          }
          return;
        }

        if (snapshot.stage === "failed") {
          setTx((previous) => ({ ...previous, finishedAt: Date.now() }));
          return;
        }
      }

      setTx((previous) => ({
        ...previous,
        stage: "consensus",
        phaseLabel:
          "Still processing. The network has not finalized yet — open the explorer to follow it.",
        finishedAt: Date.now(),
      }));
    } catch (error) {
      if (run !== runRef.current) return;
      setTx((previous) => ({
        ...previous,
        stage: "failed",
        hash: previous.hash ?? hash,
        error: errorMessage(error),
        finishedAt: Date.now(),
      }));
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        <div className="space-y-4">
          <section className="card card-pad">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-white">Verify a web page</h2>
                <p className="mt-1 text-xs leading-relaxed text-mist-500">
                  Write <span className="mono text-mist-300">verify_url_keyword(url, condition)</span>{" "}
                  on the contract. Validators each fetch the page and vote on the verdict.
                </p>
              </div>
              <span className="pill border-iris-400/30 bg-iris-500/10 text-iris-300">write</span>
            </div>
            <VerifyForm onSubmit={handleVerify} busy={busy} ready={canWrite} />
          </section>

          <TransactionPanel tx={tx} network={network} verdict={verdict} />
        </div>

        <div className="space-y-4">
          <ConnectionPanel
            network={network}
            onNetworkChange={changeNetwork}
            wallet={wallet}
            balance={balance}
            connecting={connecting}
            onConnectWallet={connectBrowserWallet}
            onUseTestSigner={useTestSigner}
            onDisconnect={disconnect}
            info={connectionInfo}
            warning={connectionWarning}
          />

          <ContractPanel
            network={network}
            address={contractAddress}
            probe={probe}
            onSave={saveAddress}
            onCheck={() => void checkContract()}
            onOpenSource={() => setDrawerOpen(true)}
          />

          <StatsPanel
            status={stats}
            onRefresh={() => void refreshStats()}
            disabled={!addressReady || !readClient}
          />
        </div>
      </div>

      <ContractDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} />
    </div>
  );
}

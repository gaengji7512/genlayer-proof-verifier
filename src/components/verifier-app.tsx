"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ConnectionPanel, type WalletSummary } from "@/components/connection-panel";
import { ContractPanel, type ProbeState } from "@/components/contract-panel";
import { StatsPanel, type StatsState } from "@/components/stats-panel";
import { TransactionPanel, type VerifyRequestView } from "@/components/tx-timeline";
import { VerifyForm } from "@/components/verify-form";
import { ContractDrawer } from "@/components/contract-drawer";
import {
  ADDRESS_PATTERN,
  CONTRACT_METHODS,
  createLocalSignerClient,
  createReadClient,
  createWalletClient,
  describeTransaction,
  errorMessage,
  getBalance,
  newRequestId,
  probeContract,
  readRequestRecord,
  readStats,
  requestWalletAddress,
  ensureWalletChain,
  submitVerification,
  waitForRequestRecord,
  type Client,
  type Eip1193Provider,
  type RequestRecord,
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

  /** Every submission, in the order they were started; each owns its request_id. */
  const [requests, setRequests] = useState<VerifyRequestView[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const providerRef = useRef<Eip1193Provider | null>(null);
  const privateKeyRef = useRef<`0x${string}` | null>(null);
  /** Bumped whenever the connection/network/contract changes: old pollers stop. */
  const sessionRef = useRef(0);
  const statsSeq = useRef(0);
  /** Serializes broadcasting only, so concurrent submits never share a nonce. */
  const writeQueueRef = useRef<Promise<unknown>>(Promise.resolve());

  const addressReady = ADDRESS_PATTERN.test(contractAddress);
  // Writes need a signer and a contract whose schema proves the request_id API.
  const canWrite = Boolean(signerClient && addressReady && probe.state === "ok");

  const updateRequest = useCallback(
    (requestId: string, patch: Partial<VerifyRequestView>) => {
      setRequests((previous) =>
        previous.map((request) =>
          request.requestId === requestId ? { ...request, ...patch } : request,
        ),
      );
    },
    [],
  );

  // Leaving the page stops every poller: no state updates after unmount.
  useEffect(() => {
    return () => {
      sessionRef.current += 1;
    };
  }, []);

  const cancelInFlight = useCallback((message: string) => {
    sessionRef.current += 1;
    setRequests((previous) =>
      previous.map((request) =>
        BUSY_STAGES.includes(request.stage)
          ? { ...request, stage: "failed", error: message, finishedAt: Date.now() }
          : request,
      ),
    );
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
            message: `Contract found, but it has no ${CONTRACT_METHODS.write}() method (${result.methods.length} methods).`,
          });
          return;
        }
        if (!result.hasRequestResult) {
          setProbe({
            state: "error",
            message:
              `This contract was deployed from an older contract.py: it has ${CONTRACT_METHODS.write}() but no ` +
              `${CONTRACT_METHODS.readRequest}()/request_id binding. Deploy the current contract.py again, then save the new address.`,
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
      cancelInFlight("Canceled: the signer changed.");
      setSignerClient(client);
      setWallet({ kind: "wallet", address });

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
      cancelInFlight("Canceled: the signer changed.");
      setSignerClient(client);
      setWallet({ kind: "local", address });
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
    cancelInFlight("Canceled: the signer was disconnected.");
    setSignerClient(null);
    setWallet(null);
    setBalance(undefined);
    setConnectionInfo(null);
    setConnectionWarning(null);
  }

  /* ---------------------------------------------------------- network switch */
  async function changeNetwork(next: NetworkKey) {
    if (next === network) return;
    cancelInFlight("Canceled: the network changed before this request finished.");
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
    cancelInFlight("Canceled: the contract address changed before this request finished.");
    setContractAddress(address ?? "");
    setProbe({ state: "idle" });
    try {
      if (address) localStorage.setItem(STORAGE.contract(network), address);
      else localStorage.removeItem(STORAGE.contract(network));
    } catch {
      /* ignore */
    }
    if (!address) setStats({ state: "idle" });
  }

  /* ------------------------------------------------------- record reader helper */
  const requestsRef = useRef<VerifyRequestView[]>(requests);
  useEffect(() => {
    requestsRef.current = requests;
  }, [requests]);

  const readRecordFor = useCallback(
    async (requestId: string, clientArg?: Client, addressArg?: string) => {
      const client = clientArg ?? readClient;
      const address = addressArg ?? contractAddress;
      if (!client || !ADDRESS_PATTERN.test(address)) return null;
      updateRequest(requestId, { recordState: "loading" });
      try {
        const record = await readRequestRecord(client, address as WalletAddress, requestId);
        if (!record) {
          updateRequest(requestId, { recordState: "missing" });
          return null;
        }
        if (record.requestId !== requestId) {
          updateRequest(requestId, {
            recordState: "missing",
            error: `The contract returned a record for a different request_id (${record.requestId}); it is not shown here.`,
          });
          return null;
        }
        const request = requestsRef.current.find((item) => item.requestId === requestId);
        if (request && (record.url !== request.url || record.keyword !== request.keyword)) {
          updateRequest(requestId, {
            recordState: "missing",
            error: "The record's url/condition does not match this submission; it is not shown here.",
          });
          return null;
        }
        updateRequest(requestId, { record, recordState: "ready" });
        return record;
      } catch (error) {
        updateRequest(requestId, { recordState: "missing", error: errorMessage(error) });
        return null;
      }
    },
    [contractAddress, readClient, updateRequest],
  );

  /** Manual re-read of one request's own record (On-chain state or a request card). */
  const lookupRequest = useCallback(
    async (requestId: string): Promise<RequestRecord | null> => {
      const client = readClient;
      if (!client || !addressReady) return null;
      return readRequestRecord(client, contractAddress as WalletAddress, requestId.trim());
    },
    [addressReady, contractAddress, readClient],
  );

  /* ------------------------------------------------------------------- verify */
  async function handleVerify(url: string, keyword: string) {
    if (!readClient || !signerClient || !addressReady) return;

    // One fresh id per submission, created before the transaction is signed.
    const requestId = newRequestId();
    const session = sessionRef.current;

    const request: VerifyRequestView = {
      requestId,
      url,
      keyword,
      createdAt: Date.now(),
      stage: "signing",
      recordState: "waiting",
      startedAt: Date.now(),
      phaseLabel: "Waiting for the signature",
    };
    setRequests((previous) => [request, ...previous]);

    let hash: `0x${string}` | undefined;

    try {
      // Broadcasting is queued so concurrent submits cannot reuse a nonce; the
      // tracking below still runs per request, in parallel.
      const task = writeQueueRef.current.then(() =>
        submitVerification(
          signerClient,
          contractAddress as WalletAddress,
          url,
          keyword,
          requestId,
        ),
      );
      writeQueueRef.current = task.then(
        () => undefined,
        () => undefined,
      );
      hash = await task;
      if (session !== sessionRef.current) return;

      updateRequest(requestId, {
        stage: "submitted",
        hash,
        statusName: "SUBMITTED",
        startedAt: Date.now(),
        phaseLabel: "Submitted to the network",
      });

      let consecutiveErrors = 0;

      for (let poll = 0; poll < MAX_POLLS; poll += 1) {
        await sleep(POLL_INTERVAL_MS);
        if (session !== sessionRef.current) return;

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

        updateRequest(requestId, {
          stage: snapshot.stage,
          statusName: snapshot.statusName,
          phaseLabel: snapshot.phaseLabel,
          executionResult: snapshot.executionResult,
          hash,
        });

        if (snapshot.stage === "finalized") {
          updateRequest(requestId, { finishedAt: Date.now() });
          const executed =
            !snapshot.executionResult || snapshot.executionResult === "FINISHED_WITH_RETURN";
          if (!executed) {
            updateRequest(requestId, { recordState: "missing" });
            return;
          }

          // The verdict is looked up by THIS request's id only.
          updateRequest(requestId, { recordState: "loading" });
          let record: RequestRecord | null = null;
          try {
            record = await waitForRequestRecord(
              readClient,
              contractAddress as WalletAddress,
              requestId,
            );
          } catch (error) {
            if (session === sessionRef.current) {
              updateRequest(requestId, {
                recordState: "missing",
                error: `Could not read get_request_result(${requestId}): ${errorMessage(error)}`,
              });
            }
            return;
          }
          if (session !== sessionRef.current) return;

          if (!record) {
            updateRequest(requestId, { recordState: "missing" });
          } else if (record.requestId !== requestId) {
            updateRequest(requestId, {
              recordState: "missing",
              error: `Refusing to display a record for a different request_id (${record.requestId}).`,
            });
          } else if (record.url !== url || record.keyword !== keyword) {
            updateRequest(requestId, {
              recordState: "missing",
              error: "Refusing to display a record whose url/condition differs from this submission.",
            });
          } else {
            updateRequest(requestId, { record, recordState: "ready" });
            void refreshStats(contractAddress, readClient);
          }
          return;
        }

        if (snapshot.stage === "failed") {
          updateRequest(requestId, { finishedAt: Date.now(), recordState: "missing" });
          return;
        }
      }

      updateRequest(requestId, {
        stage: "consensus",
        phaseLabel:
          "Still processing. The network has not finalized yet — open the explorer to follow it.",
        finishedAt: Date.now(),
      });
    } catch (error) {
      if (session !== sessionRef.current) return;
      updateRequest(requestId, {
        stage: "failed",
        hash,
        error: errorMessage(error),
        finishedAt: Date.now(),
        recordState: "missing",
      });
    }
  }

  const inFlight = requests.filter((request) => BUSY_STAGES.includes(request.stage)).length;
  const finished = requests.length - inFlight;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        <div className="space-y-4">
          <section className="card card-pad">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-white">Verify a web page</h2>
                <p className="mt-1 text-xs leading-relaxed text-mist-500">
                  Write{" "}
                  <span className="mono text-mist-300">
                    verify_url_keyword(url, condition, request_id)
                  </span>{" "}
                  on the contract. Every submission gets its own request id, so its result is
                  read back by that id alone.
                </p>
              </div>
              <span className="pill border-iris-400/30 bg-iris-500/10 text-iris-300">write</span>
            </div>
            <VerifyForm onSubmit={handleVerify} ready={canWrite} />
          </section>

          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2 px-1">
              <h2 className="text-sm font-semibold text-white">
                Requests
                <span className="ml-2 text-[11px] font-normal text-mist-500">
                  {requests.length === 0
                    ? "none yet"
                    : `${requests.length} · ${inFlight} in flight · ${finished} finished`}
                </span>
              </h2>
              {requests.length > 0 ? (
                <button
                  type="button"
                  className="btn-quiet"
                  onClick={() =>
                    setRequests((previous) => previous.filter((item) => BUSY_STAGES.includes(item.stage)))
                  }
                  disabled={finished === 0}
                >
                  Clear finished
                </button>
              ) : null}
            </div>

            {requests.length === 0 ? (
              <p className="card card-pad text-xs leading-relaxed text-mist-500">
                No submissions yet. Each one is tracked on its own: submit the same URL and
                condition twice and both results stay separate.
              </p>
            ) : (
              requests.map((request) => (
                <TransactionPanel
                  key={request.requestId}
                  request={request}
                  network={network}
                  onReadRecord={(requestId) => void readRecordFor(requestId)}
                  onDismiss={(requestId) =>
                    setRequests((previous) =>
                      previous.filter((item) => item.requestId !== requestId),
                    )
                  }
                />
              ))
            )}
          </section>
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
            onLookup={lookupRequest}
            disabled={!addressReady || !readClient}
          />
        </div>
      </div>

      <ContractDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} />
    </div>
  );
}

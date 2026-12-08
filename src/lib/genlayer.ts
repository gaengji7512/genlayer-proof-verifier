import type { createClient } from "genlayer-js";
import type {
  CalldataEncodable,
  ContractSchema,
  GenLayerChain,
  GenLayerClient,
  GenLayerTransaction,
  TransactionHash,
} from "genlayer-js/types";
import type { NetworkKey } from "@/lib/networks";
import { networkInfo } from "@/lib/networks";

/** The concrete client type produced by `createClient()`. */
export type Client = GenLayerClient<GenLayerChain>;

export type WalletAddress = `0x${string}`;
export type { TransactionHash };

export type Eip1193Provider = {
  request: (args: {
    method: string;
    params?: unknown[] | Record<string, unknown>;
  }) => Promise<unknown>;
};

export type VerificationStats = {
  verifiedCount: number;
  matchedCount: number;
};

/**
 * One submission's own on-chain record, read back with
 * `get_request_result(request_id)`. The UI renders only these records, never a
 * global "latest result".
 */
export type RequestRecord = {
  requestId: string;
  url: string;
  keyword: string;
  matches: boolean;
  reason: string;
  fingerprint: string;
  seq: number;
  verifiedCount: number;
  matchedCount: number;
};

async function chainFor(network: NetworkKey): Promise<GenLayerChain> {
  const chains = await import("genlayer-js/chains");
  return network === "studionet" ? chains.studionet : chains.testnetBradbury;
}

/** Read-only client: talks to the GenLayer RPC directly, no wallet involved. */
export async function createReadClient(network: NetworkKey): Promise<Client> {
  const { createClient } = await import("genlayer-js");
  return createClient({ chain: await chainFor(network) });
}

/** Client that signs through an injected wallet (MetaMask) for the given address. */
export async function createWalletClient(
  network: NetworkKey,
  address: WalletAddress,
  provider: Eip1193Provider,
): Promise<Client> {
  const { createClient } = await import("genlayer-js");
  const chain = await chainFor(network);
  const config: NonNullable<Parameters<typeof createClient>[0]> = {
    chain,
    account: address,
    // The SDK types its injected provider structurally; an EIP-1193 provider fits.
    provider: provider as NonNullable<Parameters<typeof createClient>[0]>["provider"],
  };
  return createClient(config);
}

/** Client backed by an in-browser key pair (createAccount) — no wallet extension needed. */
export async function createLocalSignerClient(
  network: NetworkKey,
  privateKey?: `0x${string}`,
): Promise<{ client: Client; address: WalletAddress; privateKey: `0x${string}` }> {
  const { createClient, createAccount, generatePrivateKey } = await import("genlayer-js");
  const key = privateKey ?? (generatePrivateKey() as `0x${string}`);
  const account = createAccount(key);
  const client = createClient({ chain: await chainFor(network), account });
  return { client, address: account.address as WalletAddress, privateKey: key };
}

/** Ask an injected wallet for its accounts. */
export async function requestWalletAddress(
  provider: Eip1193Provider,
): Promise<WalletAddress | null> {
  const accounts = (await provider.request({ method: "eth_requestAccounts" })) as string[];
  const address = accounts?.[0];
  return address ? (address as WalletAddress) : null;
}

/**
 * Ask the injected wallet to switch to the GenLayer network, adding it first
 * when the wallet does not know the chain yet. Resolves with a readable warning
 * instead of throwing, because the user can also switch the chain by hand.
 */
export async function ensureWalletChain(
  provider: Eip1193Provider,
  network: NetworkKey,
): Promise<string | null> {
  const info = networkInfo(network);
  const chainId = `0x${info.chainId.toString(16)}`;

  try {
    const current = (await provider.request({ method: "eth_chainId" })) as string;
    if (typeof current === "string" && current.toLowerCase() === chainId) return null;

    try {
      await provider.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId }],
      });
      return null;
    } catch {
      // 4902 / unknown chain: add it, then switch.
      await provider.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId,
            chainName: info.label,
            rpcUrls: [info.rpcUrl],
            nativeCurrency: { name: "GEN Token", symbol: "GEN", decimals: 18 },
            blockExplorerUrls: [info.explorerUrl],
          },
        ],
      });
      await provider.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId }],
      });
      return null;
    }
  } catch (error) {
    return errorMessage(error);
  }
}

export const CONTRACT_METHODS = {
  write: "verify_url_keyword",
  readStats: "get_stats",
  readRequest: "get_request_result",
} as const;

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;

/** A fresh id per submission: the key the verdict is stored and read under. */
export function newRequestId(): string {
  const cryptoApi = globalThis.crypto as Crypto | undefined;
  if (cryptoApi?.randomUUID) return cryptoApi.randomUUID();
  const bytes = new Uint8Array(16);
  if (cryptoApi?.getRandomValues) cryptoApi.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function isRequestId(value: string): boolean {
  return REQUEST_ID_PATTERN.test(value);
}

type Record_ = Record<string, unknown>;

function toRecord(raw: unknown): Record_ | null {
  if (raw == null) return null;
  if (raw instanceof Map) return Object.fromEntries(raw as Map<string, unknown>);
  if (typeof raw === "string") {
    const text = raw.trim();
    if (!text.startsWith("{")) return null;
    try {
      return toRecord(JSON.parse(text));
    } catch {
      return null;
    }
  }
  if (Array.isArray(raw)) {
    // Some decoders give dicts back as [key, value, key, value, ...].
    if (raw.length > 0 && raw.length % 2 === 0) {
      const obj: Record_ = {};
      for (let i = 0; i < raw.length; i += 2) {
        if (typeof raw[i] !== "string") return null;
        obj[String(raw[i])] = raw[i + 1];
      }
      return obj;
    }
    return null;
  }
  if (typeof raw === "object") return raw as Record_;
  return null;
}

function asNumber(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function asBoolean(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    return normalized === "true" || normalized === "1" || normalized === "yes";
  }
  if (typeof value === "number") return value !== 0;
  return false;
}

function asString(value: unknown): string {
  if (typeof value === "string") return value;
  if (value == null) return "";
  return String(value);
}

/** Normalize whatever `get_stats()` returns into a plain object. */
export function normalizeStats(raw: unknown): VerificationStats | null {
  const record = toRecord(raw);
  if (!record) return null;
  return {
    verifiedCount: asNumber(record.verified_count),
    matchedCount: asNumber(record.matched_count),
  };
}

/**
 * Normalize `get_request_result(request_id)`: the contract returns the JSON
 * string it stored for that one submission (empty string when unknown).
 */
export function parseRequestRecord(raw: unknown): RequestRecord | null {
  const record = toRecord(raw);
  if (!record) return null;
  const requestId = asString(record.request_id);
  const url = asString(record.url);
  if (!requestId || !url) return null;
  return {
    requestId,
    url,
    keyword: asString(record.target_keyword),
    matches: asBoolean(record.matches),
    reason: asString(record.reason),
    fingerprint: asString(record.content_fingerprint),
    seq: asNumber(record.seq),
    verifiedCount: asNumber(record.verified_count),
    matchedCount: asNumber(record.matched_count),
  };
}

export async function readStats(
  client: Client,
  address: WalletAddress,
): Promise<VerificationStats> {
  const raw = await client.readContract({
    address,
    functionName: CONTRACT_METHODS.readStats,
    args: [],
    jsonSafeReturn: true,
  });
  const stats = normalizeStats(raw);
  if (!stats) {
    throw new Error("get_stats() did not return the expected object shape.");
  }
  return stats;
}

/** Read exactly one submission's record. `null` means it is not on-chain (yet). */
export async function readRequestRecord(
  client: Client,
  address: WalletAddress,
  requestId: string,
): Promise<RequestRecord | null> {
  const raw = await client.readContract({
    address,
    functionName: CONTRACT_METHODS.readRequest,
    args: [requestId],
    jsonSafeReturn: true,
  });
  return parseRequestRecord(raw);
}

/**
 * Poll `get_request_result(request_id)` until this request's own record shows up.
 * Only the record for `requestId` is ever returned; another request's result can
 * never satisfy this wait.
 */
export async function waitForRequestRecord(
  client: Client,
  address: WalletAddress,
  requestId: string,
  options: { attempts?: number; intervalMs?: number } = {},
): Promise<RequestRecord | null> {
  const attempts = options.attempts ?? 6;
  const intervalMs = options.intervalMs ?? 1500;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const record = await readRequestRecord(client, address, requestId);
    if (record) return record;
    if (attempt < attempts - 1) await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  return null;
}

export type ContractProbe = {
  schema: ContractSchema;
  methods: string[];
  hasVerify: boolean;
  hasStats: boolean;
  hasRequestResult: boolean;
};

/** Read the deployed contract schema to confirm the address really is a ContentVerifier. */
export async function probeContract(
  client: Client,
  address: WalletAddress,
): Promise<ContractProbe> {
  const schema = await client.getContractSchema(address);
  const methods = Object.keys(schema?.methods ?? {});
  return {
    schema,
    methods,
    hasVerify: methods.includes(CONTRACT_METHODS.write),
    hasStats: methods.includes(CONTRACT_METHODS.readStats),
    hasRequestResult: methods.includes(CONTRACT_METHODS.readRequest),
  };
}

const FEE_REQUIRED =
  /(fees?\s+(are|is)\s+required|requires?\s+(a\s+|an\s+)?fees?|feeValue|fee deposit|insufficient fee|fee policy|missing fees?)/i;

function looksLikeFeeRequirement(error: unknown): boolean {
  return FEE_REQUIRED.test(errorMessage(error));
}

/**
 * Submit `verify_url_keyword`. Network chains price transactions, and the SDK
 * rejects a write that arrives without a fee envelope before broadcasting, so on
 * that specific rejection we estimate the fee and resubmit once.
 */
export async function submitVerification(
  client: Client,
  address: WalletAddress,
  url: string,
  keyword: string,
  requestId: string,
): Promise<`0x${string}`> {
  const args: CalldataEncodable[] = [url, keyword, requestId];

  try {
    const hash = await client.writeContract({
      address,
      functionName: CONTRACT_METHODS.write,
      args,
    });
    return hash as `0x${string}`;
  } catch (error) {
    if (!looksLikeFeeRequirement(error)) throw error;

    const estimate = await client.estimateTransactionFeesForWrite({
      address,
      functionName: CONTRACT_METHODS.write,
      args,
    });
    const hash = await client.writeContract({
      address,
      functionName: CONTRACT_METHODS.write,
      args,
      fees: {
        distribution: estimate.distribution,
        feeValue: estimate.feeValue,
      },
    });
    return hash as `0x${string}`;
  }
}

export type TxStage =
  | "idle"
  | "signing"
  | "submitted"
  | "consensus"
  | "decided"
  | "finalized"
  | "failed";

export type TxSnapshot = {
  stage: TxStage;
  statusName: string;
  phaseLabel: string;
  executionResult?: string;
  outcome?: string;
  error?: string;
};

const PHASE_LABELS: Record<string, string> = {
  uninitialized: "Queued for execution",
  pending: "Picked up by the leader",
  proposing: "Leader is fetching the page and running the AI task",
  committing: "Validators are committing their votes",
  revealing: "Validators are revealing their votes",
  "appeal-revealing": "Appeal round — validators revealing",
  "appeal-committing": "Appeal round — validators committing",
  "leader-revealing": "Leader revealing the proposal",
};

/** Map a GenLayer transaction into the UI's lifecycle stages. */
export function describeTransaction(tx: GenLayerTransaction): TxSnapshot {
  const statusName = String(tx.statusName ?? tx.status ?? "UNKNOWN");
  const executionResult = tx.txExecutionResultName
    ? String(tx.txExecutionResultName)
    : undefined;
  const lifecycle = tx.lifecycle;

  if (!lifecycle) {
    return { stage: "submitted", statusName, phaseLabel: "Submitted to the network", executionResult };
  }

  switch (lifecycle.state) {
    case "processing":
      return {
        stage: "consensus",
        statusName,
        phaseLabel: PHASE_LABELS[lifecycle.phase] ?? `Processing (${lifecycle.phase})`,
        executionResult,
      };
    case "decided":
      if (lifecycle.outcome === "accepted") {
        return {
          stage: "decided",
          statusName,
          phaseLabel: "Consensus reached — accepted",
          executionResult,
        };
      }
      return {
        stage: "failed",
        statusName,
        phaseLabel:
          lifecycle.outcome === "undetermined"
            ? "Undetermined — validators did not agree"
            : `Consensus failed (${lifecycle.outcome})`,
        executionResult,
        outcome: lifecycle.outcome,
      };
    case "finalized":
      return {
        stage: "finalized",
        statusName,
        phaseLabel: "Finalized on-chain",
        executionResult,
        outcome: lifecycle.outcome,
      };
    case "canceled":
      return {
        stage: "failed",
        statusName,
        phaseLabel: "Transaction canceled",
        executionResult,
      };
    default:
      return { stage: "consensus", statusName, phaseLabel: "Processing", executionResult };
  }
}

export async function getBalance(client: Client, address: WalletAddress): Promise<bigint> {
  return client.getBalance({ address });
}

export function formatGen(value: bigint | undefined): string {
  if (value == null) return "—";
  const whole = Number(value) / 1e18;
  if (whole === 0) return "0";
  if (whole < 0.0001) return "<0.0001";
  return whole.toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 4,
  });
}

/** Turn any thrown value (SDK/viem/RPC error) into one readable line. */
export function errorMessage(error: unknown): string {
  if (error == null) return "Unknown error";
  if (typeof error === "string") return error;
  if (error instanceof Error) {
    const extra = error as Error & {
      shortMessage?: string;
      details?: string;
      cause?: unknown;
    };
    const message = extra.shortMessage || extra.message || extra.details;
    if (message) return message;
    if (extra.cause) return errorMessage(extra.cause);
    return String(error);
  }
  if (typeof error === "object") {
    const record = error as Record<string, unknown>;
    if (typeof record.message === "string" && record.message) return record.message;
    if (typeof record.data === "string") return record.data;
    if (record.data && typeof record.data === "object") {
      const nested = record.data as Record<string, unknown>;
      if (typeof nested.message === "string") return nested.message;
    }
    try {
      return JSON.stringify(error);
    } catch {
      return "Unknown error";
    }
  }
  return String(error);
}

export function truncateMiddle(value: string, head = 6, tail = 4): string {
  if (!value) return "";
  if (value.length <= head + tail + 2) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

export const ADDRESS_PATTERN = /^0x[a-fA-F0-9]{40}$/;

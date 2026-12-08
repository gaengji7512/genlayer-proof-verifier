#!/usr/bin/env node
/**
 * Reproducible end-to-end check: every verdict belongs to the request that asked
 * for it — identical (url, condition) submissions, concurrent submissions, and
 * content changes included.
 *
 * It drives a deployed ContentVerifier over GenLayer RPC (genlayer-js):
 *
 *   scenario 1  N submissions with the SAME url and condition, sent at the same
 *               time with distinct request_ids. Each `get_request_result(id)`
 *               must return that submission's own record; none may be missing,
 *               overwritten or attributed to another id.
 *   scenario 2  reusing a request_id must revert and leave the first record
 *               untouched (no silent overwrite).
 *   scenario 3  (opt-in, --content-change) the same URL is edited between two
 *               submissions; each record keeps the verdict from the page it saw.
 *               You need a URL you can edit (a raw gist, your own page).
 *
 * Usage:
 *   node scripts/verify_concurrent_requests.mjs \
 *     --contract 0xYourDeployedContentVerifier \
 *     --private-key 0x... \
 *     [--network testnetBradbury|studionet] \
 *     [--url https://example.com] \
 *     [--keyword example] \
 *     [--count 3] \
 *     [--content-change --flip-wait-seconds 60]
 *
 * The key can also come from GENLAYER_PRIVATE_KEY, and it is only ever used to
 * sign these writes locally. Requires a small GEN balance on the network for
 * fees (testnet faucet: https://testnet-faucet.genlayer.foundation).
 *
 * Exit code 0 = every assertion held, 1 = a check failed, 2 = bad usage.
 */

import { createHash, randomUUID } from "node:crypto";
import readline from "node:readline/promises";
import process from "node:process";

function parseArgs(argv) {
  const args = { network: "testnetBradbury", count: 3, contentChange: false, flipWaitSeconds: 90 };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    const next = () => {
      const value = argv[i + 1];
      if (value == null || value.startsWith("--")) throw new Error(`missing value for ${token}`);
      i += 1;
      return value;
    };
    switch (token) {
      case "--contract":
        args.contract = next();
        break;
      case "--private-key":
        args.privateKey = next();
        break;
      case "--network":
        args.network = next();
        break;
      case "--url":
        args.url = next();
        break;
      case "--keyword":
        args.keyword = next();
        break;
      case "--count":
        args.count = Number.parseInt(next(), 10);
        break;
      case "--content-change":
        args.contentChange = true;
        break;
      case "--flip-wait-seconds":
        args.flipWaitSeconds = Number.parseInt(next(), 10);
        break;
      case "--help":
      case "-h":
        args.help = true;
        break;
      default:
        throw new Error(`unknown argument ${token}`);
    }
  }
  return args;
}

const USAGE = `Usage:
  node scripts/verify_concurrent_requests.mjs --contract 0x... --private-key 0x... \\
    [--network testnetBradbury|studionet] [--url https://example.com] [--keyword example] \\
    [--count 3] [--content-change] [--flip-wait-seconds 90]`;

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  console.log(USAGE);
  process.exit(0);
}

const privateKey = args.privateKey ?? process.env.GENLAYER_PRIVATE_KEY;
if (!args.contract || !/^0x[0-9a-fA-F]{40}$/.test(args.contract) || !privateKey) {
  console.error(USAGE);
  console.error("\n--contract (0x address) and --private-key (or GENLAYER_PRIVATE_KEY) are required.");
  process.exit(2);
}
if (!Number.isInteger(args.count) || args.count < 2) {
  console.error("--count must be an integer >= 2 (a concurrency check needs at least two requests).");
  process.exit(2);
}

const url = args.url ?? "https://example.com";
const keyword = args.keyword ?? "example domain";

/* ------------------------------------------------------------------------- */
/* pretty output                                                              */
/* ------------------------------------------------------------------------- */
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok, detail });
  const mark = ok ? "PASS" : "FAIL";
  console.log(`${mark}  ${name}${detail ? ` — ${detail}` : ""}`);
}
function section(title) {
  console.log(`\n=== ${title} ===`);
}
const short = (value) => (value.length > 18 ? `${value.slice(0, 10)}…${value.slice(-6)}` : value);

/* ------------------------------------------------------------------------- */
/* genlayer-js client                                                         */
/* ------------------------------------------------------------------------- */
const { createClient, createAccount } = await import("genlayer-js");
const chains = await import("genlayer-js/chains");
const chain = args.network === "studionet" ? chains.studionet : chains.testnetBradbury;
const account = createAccount(privateKey);
const client = createClient({ chain, account });

const FEES_REQUIRED = /(fees?\s+(are|is)\s+required|requires?\s+(a\s+|an\s+)?fees?|feeValue|insufficient fee|fee policy|missing fees?)/i;

function messageOf(error) {
  if (!error) return String(error);
  return error.shortMessage ?? error.message ?? JSON.stringify(error);
}

async function write(argsForCall) {
  try {
    return await client.writeContract({
      address: args.contract,
      functionName: "verify_url_keyword",
      args: argsForCall,
    });
  } catch (error) {
    if (!FEES_REQUIRED.test(messageOf(error))) throw error;
    const estimate = await client.estimateTransactionFeesForWrite({
      address: args.contract,
      functionName: "verify_url_keyword",
      args: argsForCall,
    });
    return client.writeContract({
      address: args.contract,
      functionName: "verify_url_keyword",
      args: argsForCall,
      fees: { distribution: estimate.distribution, feeValue: estimate.feeValue },
    });
  }
}

async function getRecord(requestId) {
  const raw = await client.readContract({
    address: args.contract,
    functionName: "get_request_result",
    args: [requestId],
    jsonSafeReturn: true,
  });
  if (raw == null || raw === "") return null;
  const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
  return {
    requestId: String(parsed.request_id ?? ""),
    url: String(parsed.url ?? ""),
    keyword: String(parsed.target_keyword ?? ""),
    matches: parsed.matches === true || parsed.matches === "true",
    reason: String(parsed.reason ?? ""),
    fingerprint: String(parsed.content_fingerprint ?? ""),
    seq: Number(parsed.seq ?? 0),
  };
}

const FINAL = new Set(["finalized", "decided", "canceled"]);

async function waitForFinal(hash, timeoutMs = 8 * 60_000) {
  const startedAt = Date.now();
  let last = null;
  while (Date.now() - startedAt < timeoutMs) {
    const tx = await client.getTransaction({ hash });
    last = tx;
    const state = tx?.lifecycle?.state;
    if (state && FINAL.has(state)) return tx;
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  throw new Error(`transaction ${hash} was not decided within ${Math.round(timeoutMs / 1000)}s (last state: ${JSON.stringify(last?.lifecycle ?? last?.statusName)})`);
}

async function settle(hash) {
  const tx = await waitForFinal(hash);
  const resultName = tx?.txExecutionResultName ?? tx?.txExecutionResult;
  const executed = !resultName || String(resultName).includes("FINISHED_WITH_RETURN");
  const accepted = tx?.lifecycle?.outcome ? tx.lifecycle.outcome === "accepted" : true;
  return { tx, executed: executed && accepted, outcome: tx?.lifecycle?.outcome ?? "unknown" };
}

function fingerprintNow() {
  return createHash("sha256").update(`${url}|${keyword}|${Date.now()}`).digest("hex").slice(0, 8);
}

/* ------------------------------------------------------------------------- */
/* 0. contract shape                                                          */
/* ------------------------------------------------------------------------- */
section("0. Deployed contract exposes the per-request API");
try {
  const schema = await client.getContractSchema(args.contract);
  const methods = Object.keys(schema?.methods ?? {});
  check("schema has verify_url_keyword", methods.includes("verify_url_keyword"), methods.join(", "));
  check("schema has get_request_result", methods.includes("get_request_result"));
  check("schema has get_stats", methods.includes("get_stats"));
  if (!methods.includes("get_request_result")) {
    console.error("\nThis deployment predates the request_id fix. Deploy the current contract.py and rerun.");
    process.exit(1);
  }
} catch (error) {
  console.error(`Could not read the contract schema: ${messageOf(error)}`);
  process.exit(1);
}

/* ------------------------------------------------------------------------- */
/* 1. identical url + condition, submitted concurrently                       */
/* ------------------------------------------------------------------------- */
section(`1. ${args.count} concurrent submissions with the SAME url + condition`);
console.log(`   url:     ${url}`);
console.log(`   keyword: ${keyword}`);

const concurrent = Array.from({ length: args.count }, () => ({
  requestId: randomUUID(),
  hash: null,
}));

const settledWrites = await Promise.allSettled(
  concurrent.map((item) => write([url, keyword, item.requestId])),
);

// A nonce clash is a wallet-side detail, not a result-mixing bug: retry those
// broadcasts one at a time so every request still gets its own transaction.
const nonceClashes = [];
for (let index = 0; index < settledWrites.length; index += 1) {
  const outcome = settledWrites[index];
  if (outcome.status === "fulfilled") {
    concurrent[index].hash = outcome.value;
    continue;
  }
  if (/nonce|replacement transaction|already known/i.test(messageOf(outcome.reason))) {
    nonceClashes.push(concurrent[index].requestId);
    concurrent[index].hash = await write([url, keyword, concurrent[index].requestId]);
    continue;
  }
  throw outcome.reason;
}
check(
  "every concurrent submission was broadcast",
  concurrent.every((item) => typeof item.hash === "string" && item.hash.startsWith("0x")),
  nonceClashes.length
    ? `${nonceClashes.length} rebroadcast after a wallet nonce clash (the network still ran them concurrently)`
    : `${concurrent.length} transactions in flight`,
);

const settledTxs = await Promise.all(concurrent.map((item) => settle(item.hash)));

check(
  "every concurrent transaction reached consensus",
  settledTxs.every((item) => item.executed),
  settledTxs.map((item) => item.outcome).join(", "),
);

const records = [];
for (const item of concurrent) {
  const record = await getRecord(item.requestId);
  records.push({ item, record });
}

check(
  "each request_id has its own record",
  records.every(({ item, record }) => record && record.requestId === item.requestId),
);
check(
  "no record was misattributed to another request",
  records.every(({ item, record }) => !record || (record.url === url && record.keyword === keyword)),
);
check(
  "identical submissions did not collapse into one record",
  new Set(records.map(({ record }) => record?.seq)).size === concurrent.length,
  records.map(({ record }) => `seq ${record?.seq}`).join(", "),
);

console.log("");
for (const { item, record } of records) {
  console.log(
    `   ${short(item.requestId)}  tx ${short(item.hash)}  ->  record ${record ? `matches=${record.matches} seq=${record.seq}` : "MISSING"}`,
  );
}

/* ------------------------------------------------------------------------- */
/* 2. reusing a request_id cannot overwrite                                   */
/* ------------------------------------------------------------------------- */
section("2. A reused request_id reverts and keeps the first record");
const reusableId = `dup-${fingerprintNow()}`;
const firstHash = await write([url, keyword, reusableId]);
const firstSettle = await settle(firstHash);
check("first submission with this id executed", firstSettle.executed, firstSettle.outcome);
const firstRecord = await getRecord(reusableId);
check("first record exists", Boolean(firstRecord), firstRecord ? `seq ${firstRecord.seq}` : "missing");

let duplicateRejected = false;
let duplicateMessage = "";
try {
  const duplicateHash = await write([url, `${keyword} (duplicate attempt)`, reusableId]);
  await settle(duplicateHash);
} catch (error) {
  duplicateRejected = true;
  duplicateMessage = messageOf(error);
}
// Some RPCs accept the broadcast and revert during execution; re-read either way.
const afterRecord = await getRecord(reusableId);
const unchanged =
  JSON.stringify(firstRecord) === JSON.stringify(afterRecord) ||
  (firstRecord && afterRecord && firstRecord.reason === afterRecord.reason && firstRecord.seq === afterRecord.seq);
check(
  "duplicate request_id did not overwrite the earlier record",
  Boolean(firstRecord) && unchanged,
  duplicateRejected ? duplicateMessage : "record re-read after the duplicate attempt",
);

/* ------------------------------------------------------------------------- */
/* 3. content change between two submissions (opt-in)                        */
/* ------------------------------------------------------------------------- */
if (args.contentChange) {
  section("3. The same URL changes between two submissions");
  console.log(`   Point --url at a page you can edit: ${url}`);
  console.log("   Request A is submitted now; change the page content after it is recorded.");

  const beforeId = randomUUID();
  await settle(await write([url, keyword, beforeId]));
  const beforeRecord = await getRecord(beforeId);
  check("request A recorded", Boolean(beforeRecord), beforeRecord ? `matches=${beforeRecord.matches}` : "missing");

  if (process.stdin.isTTY) {
    const ui = readline.createInterface({ input: process.stdin, output: process.stdout });
    console.log("\n   Edit the page now (add or remove the condition), then press Enter…");
    await ui.question("");
    ui.close();
  } else {
    console.log(`\n   Waiting ${args.flipWaitSeconds}s for the page to change…`);
    await new Promise((resolve) => setTimeout(resolve, args.flipWaitSeconds * 1000));
  }

  const afterId = randomUUID();
  await settle(await write([url, keyword, afterId]));
  const afterRecord = await getRecord(afterId);
  const beforeAgain = await getRecord(beforeId);

  check("request B recorded", Boolean(afterRecord), afterRecord ? `matches=${afterRecord.matches}` : "missing");
  check(
    "request A still returns its own verdict after B",
    JSON.stringify(beforeAgain) === JSON.stringify(beforeRecord),
    beforeRecord ? `matches=${beforeRecord.matches}` : "missing",
  );
  check(
    "A and B read different page versions",
    Boolean(beforeRecord) && Boolean(afterRecord) && beforeRecord.fingerprint !== afterRecord.fingerprint,
    `${beforeRecord?.fingerprint} vs ${afterRecord?.fingerprint}`,
  );
  if (beforeRecord && afterRecord && beforeRecord.matches === afterRecord.matches) {
    console.log("   note: both verdicts are equal — did the page actually change?");
  }
  console.log(
    `\n   A ${short(beforeId)} -> matches=${beforeRecord?.matches} (fingerprint ${beforeRecord?.fingerprint})`,
  );
  console.log(
    `   B ${short(afterId)} -> matches=${afterRecord?.matches} (fingerprint ${afterRecord?.fingerprint})`,
  );
}

/* ------------------------------------------------------------------------- */
/* summary                                                                    */
/* ------------------------------------------------------------------------- */
const failed = results.filter((item) => !item.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length > 0) {
  console.error(failed.map((item) => `  FAIL ${item.name}`).join("\n"));
  process.exit(1);
}
console.log("Request-scoped results verified on-chain.");

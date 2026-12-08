# GenLayer Proof Verifier

An Intelligent Contract on **GenLayer** that verifies live web pages with decentralized AI
consensus — plus a production frontend that runs the full transaction lifecycle in the
browser.

A caller submits a URL, a condition, and a **request id**. Every validator independently
fetches the page, renders it to text, and asks an LLM whether the page satisfies that
condition. The verdict is written to contract state **under that request id** only when the
validators agree, and it is read back with `get_request_result(request_id)`. No oracle, no
API key, no single server to trust — and no shared "latest result" that could show one
caller another caller's verdict.

<p align="center">
  <img src="public/logo.png" width="140" alt="Proof Verifier logo" />
</p>

## Why every result is request-scoped

`Projects` review on GenLayer Portal asked for one thing: the result a caller sees must be
tied to **that submission**, not to a global "latest" value, and concurrent submissions —
including the exact same URL and condition, and content changes in between — must not be
able to hide or misattribute one another's result.

| Requirement | How this repository satisfies it |
| --- | --- |
| A result is bound to one submission | `verify_url_keyword(url, target_keyword, request_id)` stores the full verdict in `records[request_id]` (`TreeMap[str, str]`). `get_request_result(request_id)` returns exactly that record — or `""`. |
| Identical `(url, condition)` submissions never collide | Two submissions with the same URL and condition but different request ids produce two independent records with their own `seq`, `matches`, `reason` and `content_fingerprint`. |
| A later request cannot hide or overwrite an earlier one | Records are keyed by request id and written once. `get_stats()` no longer exposes any "latest result" field, so a display cannot fall back to it. |
| A reused request id cannot silently replace a result | `verify_url_keyword` reverts with `request_id is already recorded` before any fetch; the earlier record and the counters are untouched. |
| Content change between overlapping requests | Each record stores the verdict of the page version **it** judged plus a `content_fingerprint` of that text, so A (keyword present) keeps `matches=true` even after B reads the edited page and records `matches=false`. |
| The UI never shows another request's verdict | The frontend creates a `crypto.randomUUID()` per submit, tracks each request in its own card, and after finality reads `get_request_result(request_id)` only. It refuses (and reports) a record whose `request_id`, `url` or condition differs from the submission. |

Contract state after two identical submissions is therefore:

```
records["a1b2…"] = {"request_id":"a1b2…","url":"https://example.com","target_keyword":"AIRDROP",
                    "matches":true,"reason":"…","content_fingerprint":"9f1c…","seq":1,
                    "verified_count":1,"matched_count":1}
records["c3d4…"] = {"request_id":"c3d4…", … ,"seq":2,"verified_count":2,"matched_count":2}
get_stats()      = {"verified_count":2,"matched_count":2}
```

## Deploy the app

The frontend in this repository deploys to Vercel with zero configuration.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fgaengji7512%2Fgenlayer-proof-verifier)

- **App**: deploy the repository root to Vercel (framework auto-detected as Next.js).
- **Contract**: deployed separately in GenLayer Studio — see [Deploying the contract](#deploying-the-contract).
- **Health check**: `GET /api/health` → `{"status":"ok","contract":"ContentVerifier"}`.

## What it does

| Capability | How |
| --- | --- |
| Read a live web page on-chain | `gl.nondet.web.render(url, mode="text")` inside the non-deterministic block |
| Judge it with an LLM | `gl.nondet.exec_prompt(..., response_format="json")` returns `{matches, reason}` |
| Agree without trusting one node | `gl.vm.run_nondet_unsafe(leader_fn, validator_fn)` — validators re-run the task |
| Keep a portable, per-request record | `records[request_id]` holds the verdict; `verified_count` / `matched_count` are aggregates |

Typical uses: quest and bounty verification ("does this post contain the required
hashtag?"), grant and milestone checks, listing moderation, and any workflow that needs a
public, reproducible answer to "does this page say X?" — with an auditable answer per
submission.

## Architecture

```
┌──────────────────────────┐     genlayer-js      ┌─────────────────────────────┐
│  Next.js frontend (this  │  ───────────────▶    │  GenLayer RPC               │
│  repo)                   │                      │  (Studio or Bradbury)       │
│  · wallet / test signer  │  ◀───────────────    │                             │
│  · verify form           │   tx lifecycle       │  ConsensusMain / Validators │
│  · per-request cards     │                      │        │                    │
└──────────────────────────┘                      │        ▼                    │
                                                  │  ContentVerifier contract   │
                                                  │  (contract.py)              │
                                                  └─────────────────────────────┘
```

Inside a `verify_url_keyword` call:

1. **Validate** — the URL must be an absolute public `http(s)` URL (localhost, link-local
   and private hosts are rejected), the condition must be non-empty, the request id must be
   a 1–128 character ASCII token (`A-Z a-z 0-9 - _ . :`), and it must not already exist.
2. **Leader** — renders the page to text (12,000 character cap), builds a strict prompt,
   parses `{"matches": bool, "reason": str}`, and fingerprints the judged text.
3. **Validators** — each re-runs the same task and accepts only when its own `matches`
   boolean equals the leader's. The free-text reason and fingerprint are stored for humans
   but are never part of the comparison.
4. **Write** — on agreement the contract writes the record under `request_id` and
   increments the counters. A failed fetch, malformed verdict or duplicate id reverts the
   call, so bad input never mutates state.

## Repository layout

```
contract.py                       Intelligent contract (GenLayer Python), class ContentVerifier
src/app/                          Next.js App Router pages, layout, /api/health
src/components/                   UI: verify form, connection, contract, per-request cards, stats
src/lib/genlayer.ts               genlayer-js client + request-scoped read/write helpers
src/lib/networks.ts               Network metadata (Studio, Bradbury), explorer links
src/lib/contract-source.ts        Generated copy of contract.py for the in-app viewer
scripts/sync-contract.mjs         Regenerates contract-source.ts before dev/build
scripts/verify_concurrent_requests.mjs  On-chain concurrency/isolation check (see below)
tests/                            Direct-VM contract tests for request isolation
public/logo.png                   512×512 project logo
```

## Contract API

| Method | Type | Signature | Returns |
| --- | --- | --- | --- |
| `verify_url_keyword` | write | `verify_url_keyword(url: str, target_keyword: str, request_id: str) -> bool` | Consensus boolean; writes `records[request_id]` and increments the counters |
| `get_request_result` | view | `get_request_result(request_id: str) -> str` | JSON record of exactly that submission, or `""` when the id was never recorded |
| `get_stats` | view | `get_stats() -> dict` | `verified_count`, `matched_count` (aggregates only) |

Record JSON: `request_id`, `url`, `target_keyword`, `matches`, `reason`,
`content_fingerprint`, `seq`, `verified_count`, `matched_count`.

`target_keyword` is a keyword, a phrase, or a short yes/no condition. Pages in any language
are judged by meaning rather than exact spelling.

## Frontend

- **Two wallet paths** — connect an injected EIP-1193 wallet (MetaMask and compatible), or
  generate a throwaway signer with `createAccount()` that lives only in the current tab.
- **Two networks** — GenLayer Studio (simulator) and Bradbury testnet, switchable at any
  time; the deployed contract address is remembered per network in `localStorage`.
- **A request card per submission** — each submit gets a `crypto.randomUUID()` request id,
  shown on its card with copy button, its own transaction hash and its own lifecycle. You
  can submit again (same URL and condition included) while earlier requests are still
  running; cards never merge or overwrite each other. Broadcasting is serialised only to
  avoid a wallet nonce clash — tracking stays per request.
- **Verdicts come from that request's record** — after finality the UI calls
  `get_request_result(request_id)` (with a short retry window) and displays the record only
  if its `request_id`, `url` and condition match the submission. If the record is absent it
  says so and offers **Read again**; it never substitutes another request's verdict.
- **On-chain state panel** — aggregate counters plus a `request_id` lookup that reads any
  single record with `get_request_result`.
- **Contract guardrails** — the address is checked with `getContractSchema`; a deployment
  that lacks `get_request_result` is flagged as an older `contract.py` that must be
  redeployed before writes are enabled.
- **No secrets in the build** — every GenLayer call is made from the browser with
  `genlayer-js`; the app needs no server-side keys.

### Network settings

| Network | Chain ID | RPC | Explorer |
| --- | --- | --- | --- |
| GenLayer Studio | 61999 | `https://studio.genlayer.com/api` | `https://explorer-studio.genlayer.com` |
| Bradbury Testnet | 4221 | `https://rpc.testnet-chain.genlayer.com` | `https://explorer-bradbury.genlayer.com` |

Bradbury writes pay fees in testnet GEN. Fund a fresh signer at
`https://testnet-faucet.genlayer.foundation`.

## Local development

Requirements: Node.js 20+ and npm.

```bash
npm install
npm run dev          # http://localhost:3000
```

Other scripts:

```bash
npm run typecheck    # tsc --noEmit
npm run build        # production build (runs sync:contract first)
npm start            # serve the production build
```

`npm run dev` and `npm run build` both regenerate `src/lib/contract-source.ts` from
`contract.py`, so the in-app source viewer can never drift from the deployed contract.

## Reproducible verification

Everything below was run on this commit; the observed output is quoted.

### 1. Contract lint and schema

```bash
genvm-lint check contract.py
```

```
✓ Lint passed (3 checks)
✓ Validation passed
  Contract: ContentVerifier
  Methods: 3 (2 view, 1 write)
```

### 2. Request isolation in the direct VM (no network, no key)

`tests/test_request_isolation.py` executes the real `contract.py` in GenLayer's direct VM
(`genlayer-test`) with mocked web and LLM responses.

```bash
python3 -m pip install genlayer-test pytest
python3 -m pytest tests -v
```

Observed: **22 passed**.

| Test | Review case it proves |
| --- | --- |
| `test_identical_url_and_condition_requests_keep_separate_records` | a) same URL + condition, distinct ids → two records, distinct `seq`, A unchanged after B |
| `test_many_identical_requests_all_remain_readable` | a) five identical submissions → five readable records |
| `test_content_change_between_requests_keeps_each_verdict` | b) A judged v1 (`true`), B judged v2 (`false`); different fingerprints; A untouched |
| `test_content_change_in_reverse_order_keeps_each_verdict` | b) order independence |
| `test_same_page_different_conditions_do_not_overwrite` | two conditions on one page keep their own verdicts |
| `test_duplicate_request_id_reverts_and_preserves_original` | c) reuse reverts `request_id is already recorded`, original record intact |
| `test_unknown_or_empty_request_id_returns_empty_string` | reads are strictly id-scoped |
| `test_stats_have_no_global_latest_result_field` | a display cannot fall back to a global "latest" |
| `test_input_validation_reverts` (+ unreachable / empty page / malformed LLM) | invalid input or a failed fetch never leaves a record |
| `test_llm_string_booleans_are_parsed`, `test_validator_compares_only_decision_field` | existing consensus behaviour preserved |

### 3. On-chain check against a deployed instance

`scripts/verify_concurrent_requests.mjs` drives a deployed `ContentVerifier` over RPC with
`genlayer-js` — real transactions, real validators:

```bash
node scripts/verify_concurrent_requests.mjs \
  --contract 0xYourDeployedContentVerifier \
  --private-key 0xYourTestKey \
  --network testnetBradbury \
  --url https://example.com \
  --keyword "example domain" \
  --count 3
```

It submits three identical `(url, condition)` requests **concurrently** with distinct
request ids, waits for each transaction to be decided, then reads
`get_request_result(request_id)` for each and asserts: every id has its own record, no record
belongs to another id, and the records did not collapse into one. It then reuses a request id
and asserts the earlier record is unchanged. Add `--content-change` and point `--url` at a
page you can edit: the script submits A, waits for you to change the page, submits B, and
shows that A and B keep the verdict and fingerprint of the version each one read.

Exit code `0` means every assertion held. A funded test key is needed for fees.

### 4. Frontend

```bash
npx tsc --noEmit     # 0 errors
npm run build        # succeeds; static / and /api/health
```

## Deploying the contract

> **Redeploy required for the review fix.** A `ContentVerifier` deployed from an earlier
> `contract.py` has `verify_url_keyword(url, target_keyword)` and a global latest record;
> it does **not** have `get_request_result`/request ids. Deploy the current `contract.py`
> and paste the new address into the app. The **Contract** panel's check reports such an old
> deployment instead of letting writes fail.

1. Open [GenLayer Studio](https://studio.genlayer.com).
2. Create a new contract, paste the contents of [`contract.py`](contract.py), and deploy.
3. Pick the network you want the frontend to talk to (Studio for a fast simulation,
   Bradbury for real validator consensus).
4. Copy the deployed address and paste it into the **Contract** panel of the app. Use the
   **Check** button to confirm the schema exposes `verify_url_keyword`,
   `get_request_result` and `get_stats`.

The same file is available inside the app (**Contract → contract.py**) with copy and
download buttons, so anyone can deploy their own instance.

## Deploying the frontend on Vercel

One click:

<https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fgaengji7512%2Fgenlayer-proof-verifier>

Or manually: import the repository in Vercel, keep the root directory as `./`, and deploy.
The Next.js framework preset needs no environment variables. Vercel redeploys `main`
automatically on push; otherwise press **Redeploy**.

Optional environment variables:

| Name | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SITE_URL` | Canonical site URL used for Open Graph metadata. On Vercel, `VERCEL_PROJECT_PRODUCTION_URL` is used automatically when this is unset. |

## Repository

<https://github.com/gaengji7512/genlayer-proof-verifier>

## Verification status

| Check | Result |
| --- | --- |
| `genvm-lint check contract.py` | passes — 3 methods (2 view, 1 write) |
| `python3 -m pytest tests -v` | 22 passed |
| `npx tsc --noEmit` | 0 errors |
| `npm run build` | succeeds (static `/` and `/api/health`) |
| `GET /` and `GET /api/health` on `next start` | HTTP 200 |

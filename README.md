# GenLayer Proof Verifier

An Intelligent Contract on **GenLayer** that verifies live web pages with decentralized AI
consensus — plus a production frontend that runs the full transaction lifecycle in the
browser.

A caller submits a URL and a condition. Every validator independently fetches the page,
renders it to text, and asks an LLM whether the page satisfies that condition. The verdict
is written to contract state only when the validators agree. No oracle, no API key, no
single server to trust.

<p align="center">
  <img src="public/logo.png" width="140" alt="Proof Verifier logo" />
</p>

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
| Keep a portable record | `verified_count`, `matched_count` and the latest verdict live in contract state |

Typical uses: quest and bounty verification ("does this post contain the required
hashtag?"), grant and milestone checks, listing moderation, and any workflow that needs a
public, reproducible answer to "does this page say X?".

## Architecture

```
┌──────────────────────────┐     genlayer-js      ┌─────────────────────────────┐
│  Next.js frontend (this  │  ───────────────▶    │  GenLayer RPC               │
│  repo)                   │                      │  (Studio or Bradbury)       │
│  · wallet / test signer  │  ◀───────────────    │                             │
│  · verify form           │   tx lifecycle       │  ConsensusMain / Validators │
│  · lifecycle + stats     │                      │        │                    │
└──────────────────────────┘                      │        ▼                    │
                                                  │  ContentVerifier contract   │
                                                  │  (contract.py)              │
                                                  └─────────────────────────────┘
```

Inside a `verify_url_keyword` call:

1. **Validate** — the URL must be an absolute public `http(s)` URL (localhost, link-local
   and private hosts are rejected) and the condition must be non-empty.
2. **Leader** — renders the page to text (12,000 character cap), builds a strict prompt,
   and parses `{"matches": bool, "reason": str}`.
3. **Validators** — each re-runs the same task and accepts only when its own `matches`
   boolean equals the leader's. The free-text reason is stored for humans but is never part
   of the comparison.
4. **Write** — on agreement the contract increments the counters and stores the latest
   record. A failed fetch or malformed verdict reverts the call, so bad input never mutates
   state.

## Repository layout

```
contract.py                  Intelligent contract (GenLayer Python), class ContentVerifier
src/app/                     Next.js App Router pages, layout, /api/health
src/components/              UI: verify form, connection, contract, transaction, stats
src/lib/genlayer.ts          genlayer-js client + lifecycle helpers (dynamic import, browser only)
src/lib/networks.ts          Network metadata (Studio, Bradbury), explorer links
src/lib/contract-source.ts   Generated copy of contract.py for the in-app viewer
scripts/sync-contract.mjs    Regenerates contract-source.ts before dev/build
scripts/make-logo.py         Renders public/logo.png (512) and logo-1024.png
public/logo.png              512×512 project logo
```

## Contract API

| Method | Type | Signature | Returns |
| --- | --- | --- | --- |
| `verify_url_keyword` | write | `verify_url_keyword(url: str, target_keyword: str) -> bool` | Consensus boolean; updates counters and the latest record |
| `get_stats` | view | `get_stats() -> dict` | `verified_count`, `matched_count`, `latest_url`, `latest_keyword`, `latest_result`, `latest_reason` |

`target_keyword` is a keyword, a phrase, or a short yes/no condition. Pages in any language
are judged by meaning rather than exact spelling.

## Frontend

- **Two wallet paths** — connect an injected EIP-1193 wallet (MetaMask and compatible), or
  generate a throwaway signer with `createAccount()` that lives only in the current tab.
- **Two networks** — GenLayer Studio (simulator) and Bradbury testnet, switchable at any
  time; the deployed contract address is remembered per network in `localStorage`.
- **Full transaction lifecycle** — the UI shows the submitted hash, the raw consensus status
  (`PROPOSING`, `COMMITTING`, `REVEALING`, …), whether execution succeeded, and the final
  state; after finality it re-reads `get_stats()` and shows the new verdict.
- **Contract guardrails** — the address is checked with `getContractSchema` so a typo or a
  different contract is flagged before you write.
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

## Deploying the contract

1. Open [GenLayer Studio](https://studio.genlayer.com).
2. Create a new contract, paste the contents of [`contract.py`](contract.py), and deploy.
3. Pick the network you want the frontend to talk to (Studio for a fast simulation,
   Bradbury for real validator consensus).
4. Copy the deployed address and paste it into the **Contract** panel of the app. Use the
   **Check** button to confirm the schema exposes `verify_url_keyword` and `get_stats`.

The same file is available inside the app (**Contract → contract.py**) with copy and
download buttons, so anyone can deploy their own instance.

## Deploying the frontend on Vercel

One click:

<https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fgaengji7512%2Fgenlayer-proof-verifier>

Or manually: import the repository in Vercel, keep the root directory as `./`, and deploy.
The Next.js framework preset needs no environment variables.

Optional environment variables:

| Name | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SITE_URL` | Canonical site URL used for Open Graph metadata. On Vercel, `VERCEL_PROJECT_PRODUCTION_URL` is used automatically when this is unset. |

## Repository

<https://github.com/gaengji7512/genlayer-proof-verifier>

## Verification status

| Check | Result |
| --- | --- |
| `genvm-lint check contract.py` | passes |
| `npx tsc --noEmit` | 0 errors |
| `npm run build` | succeeds (static `/` and `/api/health`) |
| `GET /` and `GET /api/health` on `next start` | HTTP 200 |

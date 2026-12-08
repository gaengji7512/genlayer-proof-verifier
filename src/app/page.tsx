import type { Metadata, Viewport } from "next";
import Image from "next/image";
import { VerifierApp } from "@/components/verifier-app";
import {
  ArrowRightIcon,
  CheckIcon,
  ExternalIcon,
  GithubIcon,
  GlobeIcon,
  ShieldIcon,
} from "@/components/icons";
import { DOCS_URL, REPO_URL, STUDIO_URL } from "@/lib/networks";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL
  ? new URL(process.env.NEXT_PUBLIC_SITE_URL)
  : process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? new URL(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`)
    : new URL("http://localhost:3000");

export const metadata: Metadata = {
  metadataBase: siteUrl,
  title: "Proof Verifier — on-chain AI page verification on GenLayer",
  description:
    "Proof Verifier is a GenLayer intelligent contract (`ContentVerifier`) that checks whether a live web page satisfies a condition, using decentralized AI validator consensus. Full transaction lifecycle in the browser.",
  applicationName: "Proof Verifier",
  keywords: [
    "GenLayer",
    "intelligent contract",
    "AI consensus",
    "content verification",
    "web verification",
  ],
  openGraph: {
    title: "Proof Verifier — GenLayer intelligent contract",
    description:
      "Verify any web page against a condition with decentralized AI consensus. Submit, follow consensus, and read the on-chain verdict.",
    type: "website",
    url: "/",
    images: [{ url: "/logo.png", width: 512, height: 512, alt: "Proof Verifier" }],
  },
  twitter: {
    card: "summary",
    title: "Proof Verifier — GenLayer intelligent contract",
    description:
      "Verify any web page against a condition with decentralized AI consensus on GenLayer.",
    images: ["/logo.png"],
  },
};

export const viewport: Viewport = {
  themeColor: "#05060b",
  colorScheme: "dark",
};

const NAV = [
  { label: "App", href: "#app" },
  { label: "How it works", href: "#how-it-works" },
  { label: "Contract", href: "#contract" },
];

const METHOD_ROWS = [
  {
    name: "verify_url_keyword",
    kind: "write",
    signature: "verify_url_keyword(url: str, target_keyword: str, request_id: str) -> bool",
    description:
      "Fetches the page, renders it to text, and asks the LLM whether the page satisfies the condition. The verdict is written under request_id only when validators independently reach the same boolean. Reusing an id reverts.",
  },
  {
    name: "get_request_result",
    kind: "view",
    signature: "get_request_result(request_id: str) -> str",
    description:
      "Returns the JSON record stored for exactly that submission — url, condition, matches, reason, fingerprint and seq — or an empty string when the id was never recorded. The console reads this, never a global latest value.",
  },
  {
    name: "get_stats",
    kind: "view",
    signature: "get_stats() -> dict",
    description:
      "Aggregate counters only: verified_count and matched_count. There is no latest_result field to misattribute a verdict with.",
  },
];

export default function Home() {
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-40 border-b border-white/[0.06] bg-ink-950/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <a href="/" className="flex items-center gap-3">
            <Image
              src="/logo.png"
              alt="Proof Verifier logo"
              width={36}
              height={36}
              className="rounded-xl ring-1 ring-white/10"
              priority
            />
            <span className="flex flex-col leading-tight">
              <span className="text-sm font-semibold text-white">Proof Verifier</span>
              <span className="text-[10px] uppercase tracking-[0.18em] text-mist-600">
                GenLayer Intelligent Contract
              </span>
            </span>
          </a>

          <nav className="hidden items-center gap-1 md:flex">
            {NAV.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="rounded-lg px-3 py-2 text-xs font-medium text-mist-400 transition hover:bg-white/[0.04] hover:text-white"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-1.5">
            <a
              href={DOCS_URL}
              target="_blank"
              rel="noreferrer noopener"
              className="btn-quiet hidden sm:inline-flex"
            >
              <GlobeIcon className="h-3.5 w-3.5" />
              <span>Docs</span>
            </a>
            <a
              href={REPO_URL}
              target="_blank"
              rel="noreferrer noopener"
              className="btn-quiet"
              aria-label="GitHub repository"
            >
              <GithubIcon className="h-4 w-4" />
              <span className="hidden sm:inline">GitHub</span>
            </a>
          </div>
        </div>
      </header>

      <main>
        {/* ------------------------------------------------------------- hero */}
        <section className="relative overflow-hidden border-b border-white/[0.06]">
          <div className="pointer-events-none absolute inset-0 bg-grid-faint [background-size:56px_56px] [mask-image:radial-gradient(ellipse_at_50%_0%,black,transparent_72%)]" />
          <div className="pointer-events-none absolute -top-40 left-1/2 h-[420px] w-[820px] -translate-x-1/2 rounded-full bg-iris-600/20 blur-[120px]" />

          <div className="relative mx-auto grid max-w-6xl gap-12 px-4 py-16 sm:px-6 sm:py-20 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:gap-10">
            <div>
              <span className="pill border-iris-400/30 bg-iris-500/10 text-iris-300">
                <span className="h-1.5 w-1.5 rounded-full bg-iris-300" />
                AI validator consensus · GenLayer
              </span>

              <h1 className="mt-5 text-balance text-4xl font-semibold leading-[1.08] tracking-tight text-white sm:text-5xl">
                Prove what a web page says,
                <span className="bg-gradient-to-r from-iris-300 via-iris-400 to-aqua-300 bg-clip-text text-transparent">
                  {" "}
                  on-chain.
                </span>
              </h1>

              <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-mist-300">
                Proof Verifier is an intelligent contract that reads a live URL and a
                condition, then lets independent validators re-fetch the page and vote
                before anything is stored. No oracle, no API key, no single server to
                trust.
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3">
                <a href="#app" className="btn-primary">
                  Launch the app
                  <ArrowRightIcon className="h-4 w-4" />
                </a>
                <a
                  href={REPO_URL}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="btn-ghost"
                >
                  <GithubIcon className="h-4 w-4" />
                  Source code
                </a>
              </div>

              <dl className="mt-9 grid max-w-lg grid-cols-3 gap-3">
                {[
                  { icon: GlobeIcon, title: "Real page fetch", hint: "on-chain web render" },
                  { icon: ShieldIcon, title: "Re-executed", hint: "validators vote" },
                  { icon: CheckIcon, title: "Portable proof", hint: "stored state + tx" },
                ].map((item) => (
                  <div key={item.title} className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-3">
                    <item.icon className="h-4 w-4 text-iris-300" />
                    <dt className="mt-2 text-[12px] font-medium text-mist-100">{item.title}</dt>
                    <dd className="text-[10px] text-mist-600">{item.hint}</dd>
                  </div>
                ))}
              </dl>
            </div>

            {/* Example card — clearly labelled as illustrative, not live data. */}
            <div className="relative">
              <div className="absolute -inset-6 rounded-[2rem] bg-gradient-to-br from-iris-600/20 via-transparent to-aqua-500/10 blur-2xl" />
              <div className="relative rounded-2xl border border-white/10 bg-ink-900/80 p-5 shadow-card backdrop-blur">
                <div className="flex items-center justify-between">
                  <span className="mono text-[11px] text-mist-500">verify_url_keyword()</span>
                  <span className="pill border-white/10 bg-white/[0.03] text-mist-500">
                    example verdict
                  </span>
                </div>

                <div className="mt-4 space-y-2">
                  <div className="rounded-lg border border-white/[0.07] bg-ink-950/70 px-3 py-2">
                    <p className="text-[10px] uppercase tracking-wider text-mist-600">url</p>
                    <p className="mono mt-0.5 truncate text-[12px] text-mist-200">
                      https://genlayer.com
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/[0.07] bg-ink-950/70 px-3 py-2">
                    <p className="text-[10px] uppercase tracking-wider text-mist-600">condition</p>
                    <p className="mono mt-0.5 text-[12px] text-mist-200">
                      &ldquo;intelligent contract&rdquo;
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/[0.07] bg-ink-950/70 px-3 py-2">
                    <p className="text-[10px] uppercase tracking-wider text-mist-600">
                      request_id
                    </p>
                    <p className="mono mt-0.5 truncate text-[12px] text-mist-200">
                      9f0f1c0e-6a1a-4c6e-9d35-0f0b1a2c3d4e
                    </p>
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between rounded-lg border border-mint-400/25 bg-mint-400/[0.07] px-3 py-2.5">
                  <div className="flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-mint-400/15 text-mint-300">
                      <CheckIcon className="h-3.5 w-3.5" />
                    </span>
                    <span className="text-[12px] font-medium text-mint-200">Condition matched</span>
                  </div>
                  <span className="mono text-[11px] text-mint-300">true</span>
                </div>

                <div className="mt-3 flex items-center justify-between text-[10px] text-mist-600">
                  <span>5 / 5 validators agreed</span>
                  <span className="mono">finalized</span>
                </div>

                <div className="mt-4 grid grid-cols-3 gap-2 border-t border-white/[0.06] pt-3 text-center">
                  {[
                    { k: "verified", v: "128" },
                    { k: "matched", v: "91" },
                    { k: "state", v: "on-chain" },
                  ].map((item) => (
                    <div key={item.k}>
                      <p className="mono text-sm font-semibold text-white">{item.v}</p>
                      <p className="text-[9px] uppercase tracking-wider text-mist-600">{item.k}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* -------------------------------------------------------------- app */}
        <section id="app" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-10 sm:px-6 sm:py-12">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold text-white sm:text-2xl">Live contract console</h2>
              <p className="mt-1 text-sm text-mist-500">
                Connect a signer, point it at a deployed ContentVerifier, and run a real
                transaction.
              </p>
            </div>
            <a
              href={STUDIO_URL}
              target="_blank"
              rel="noreferrer noopener"
              className="btn-quiet"
            >
              Open GenLayer Studio
              <ExternalIcon className="h-3.5 w-3.5" />
            </a>
          </div>

          <VerifierApp />
        </section>

        {/* ------------------------------------------------------- how it works */}
        <section
          id="how-it-works"
          className="border-t border-white/[0.06] bg-ink-900/40 scroll-mt-20"
        >
          <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-16">
            <p className="eyebrow">How it works</p>
            <h2 className="mt-2 text-2xl font-semibold text-white sm:text-3xl">
              Three steps from source to on-chain verdict
            </h2>

            <div className="mt-8 grid gap-4 md:grid-cols-3">
              {[
                {
                  step: "01",
                  title: "Deploy the contract",
                  body: "Open GenLayer Studio, paste contract.py, and deploy to Studio or Bradbury. Copy the deployed address into the console above.",
                },
                {
                  step: "02",
                  title: "Submit a verification",
                  body: "The frontend signs verify_url_keyword(url, condition, request_id). Every validator fetches the page independently and answers the same yes/no task.",
                },
                {
                  step: "03",
                  title: "Read this request's result",
                  body: "Once finalized, the app reads get_request_result(request_id) for that submission alone — identical or concurrent submissions each keep their own verdict.",
                },
              ].map((item) => (
                <div key={item.step} className="card card-pad">
                  <span className="mono text-[11px] font-semibold text-iris-300">{item.step}</span>
                  <h3 className="mt-2 text-[15px] font-semibold text-white">{item.title}</h3>
                  <p className="mt-1.5 text-[12px] leading-relaxed text-mist-400">{item.body}</p>
                </div>
              ))}
            </div>

            <div className="mt-10 grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
              <div id="contract" className="card overflow-hidden scroll-mt-20">
                <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-4">
                  <h3 className="text-sm font-semibold text-white">Contract API</h3>
                  <a
                    href={`${REPO_URL}/blob/main/contract.py`}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="link inline-flex items-center gap-1 text-[11px]"
                  >
                    contract.py
                    <ExternalIcon className="h-3 w-3" />
                  </a>
                </div>
                <div className="divide-y divide-white/[0.06]">
                  {METHOD_ROWS.map((method) => (
                    <div key={method.name} className="px-5 py-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="mono text-[13px] font-medium text-mist-100">
                          {method.name}
                        </span>
                        <span
                          className={`pill ${
                            method.kind === "write"
                              ? "border-iris-400/30 bg-iris-500/10 text-iris-300"
                              : "border-aqua-400/30 bg-aqua-500/10 text-aqua-300"
                          }`}
                        >
                          {method.kind}
                        </span>
                      </div>
                      <p className="mono mt-1.5 text-[11px] text-mist-500">{method.signature}</p>
                      <p className="mt-2 text-[12px] leading-relaxed text-mist-400">
                        {method.description}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="card card-pad">
                <h3 className="text-sm font-semibold text-white">Consensus design</h3>
                <ul className="mt-3 space-y-3 text-[12px] leading-relaxed text-mist-400">
                  <li className="flex gap-2.5">
                    <CheckIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-mint-400" />
                    The leader returns a small JSON verdict{" "}
                    <span className="mono text-mist-200">{`{"matches", "reason"}`}</span>.
                  </li>
                  <li className="flex gap-2.5">
                    <CheckIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-mint-400" />
                    Validators re-run the task and compare only the boolean
                    <span className="mono text-mist-200"> matches</span> field, so wording
                    differences between models do not break agreement.
                  </li>
                  <li className="flex gap-2.5">
                    <CheckIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-mint-400" />
                    Page text is treated as untrusted data: the prompt forbids following
                    instructions found inside the page and caps the text at 12,000 characters.
                  </li>
                  <li className="flex gap-2.5">
                    <CheckIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-mint-400" />
                    Invalid or unreachable URLs revert before consensus, so a failed fetch
                    never mutates the counters.
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/[0.06]">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-4 py-8 sm:flex-row sm:items-center sm:px-6">
          <div className="flex items-center gap-2.5">
            <Image src="/logo.png" alt="" width={24} height={24} className="rounded-md" />
            <span className="text-[11px] text-mist-600">
              Proof Verifier · an intelligent contract on GenLayer
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-[11px] text-mist-500">
            <a className="hover:text-mist-200" href={REPO_URL} target="_blank" rel="noreferrer noopener">
              GitHub
            </a>
            <a className="hover:text-mist-200" href={DOCS_URL} target="_blank" rel="noreferrer noopener">
              GenLayer docs
            </a>
            <a className="hover:text-mist-200" href={STUDIO_URL} target="_blank" rel="noreferrer noopener">
              Studio
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}

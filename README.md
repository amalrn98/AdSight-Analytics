# AdSight

**Read your advertising data exports locally. See which topics, advertisers, and activity patterns appear in your files.**

AdSight is an open-source, browser-only web application. It reads personal data exports from Google (including YouTube), Meta (Facebook and Instagram), TikTok, and LinkedIn. All parsing, classification, report generation, and image rendering run in your browser tab.

AdSight reports only what is present in your files. It does not simulate results, and it does not claim that an export proves why a specific ad appeared.

---

## System architecture

AdSight has no application server and no database. The browser loads static files and runs all analysis inside an isolated Web Worker.

```mermaid
flowchart LR
  subgraph Tab["Browser Tab Boundary (Zero Outbound Network)"]
    direction LR
    UI["1. Upload & Consent UI<br/>Explicit consent gate<br/>Bounded folder drop"]
    Worker["2. Web Worker<br/>ZIP reader & byte budgets<br/>Depth-bounded JSON/CSV"]
    Parsers["3. Platform Parsers<br/>Meta · Google · TikTok · LinkedIn"]
    Engine["4. Analysis Engine<br/>Taxonomy matching<br/>Full & Safe profiles"]
    Outputs["5. Local Outputs<br/>Interactive results UI<br/>Redacted HTML / JSON report<br/>Safe PNG summary card<br/>GDPR / CCPA letters"]

    UI -->|"Selected files"| Worker
    Worker -->|"Validated text"| Parsers
    Parsers -->|"Normalised signals"| Engine
    Engine --> Outputs
  end

  Net["External Network"]
  Tab -. "Blocked by CSP<br/>connect-src 'self'" .-> Net
```

---

## Privacy and security controls

AdSight applies defense in depth across the browser runtime, the file parsers, the report generator, and the static build.

### Browser and network isolation

- **Static output only**: Next.js exports plain static files to `out/`. No backend receives, logs, or stores user files.
- **Strict Content Security Policy**: `vercel.json` and `scripts/serve.mjs` block outbound requests (`connect-src 'self'`), forbid framing (`frame-ancestors 'none'`, `frame-src 'none'`), and enforce HSTS (`max-age=63072000; includeSubDomains`).
- **Build-time script hashing**: `scripts/csp-hashes.mjs` calculates a SHA-256 hash for every inline script in `out/` and embeds a matching `<meta http-equiv="Content-Security-Policy">` tag in each HTML page.
- **Explicit user consent**: File inputs remain disabled until the user confirms that the files come from their own accounts.
- **Session-only memory**: Closing the tab or selecting **Erase and start over** clears all parsed data from memory.

### Sensitive-topic isolation and report redaction

Sensitive categories include health, politics, religion, sexuality, financial hardship, and gambling. AdSight builds a **safe profile** alongside the full profile and applies secondary redaction before report export.

```mermaid
flowchart TD
  Sig["Incoming signal<br/>(search, watch, ad, or label)"] --> Match["Match against taxonomy<br/>and sensitivity rules"]
  Match --> Check{"Does any matched topic<br/>or text mark as sensitive?"}

  Check -- "Yes" --> FullOnly["Keep in Full profile only<br/>Exclude entire signal from Safe profile"]
  Check -- "No" --> Both["Include in Full and Safe profiles"]

  FullOnly --> ReportGate{"User opted in to<br/>include sensitive data?"}
  Both --> Scrub["Scrub Meta account usernames<br/>from folder paths and .zip names"]

  ReportGate -- "No (default)" --> Drop["Remove sensitive nodes, evidence,<br/>off-platform items, profile fields,<br/>and mask sensitive advertiser names"]
  ReportGate -- "Yes" --> Scrub
  Drop --> Scrub

  Scrub --> Export["Generate escaped HTML / JSON report<br/>or counts-only PNG summary card"]
```

- **Cross-topic leak prevention**: If one search matches both a sensitive topic and a non-sensitive topic, AdSight drops the entire signal from the safe profile. Sensitive text cannot appear inside non-sensitive topics.
- **Account-name scrubbing**: Meta folder prefixes (`instagram-*`, `facebook-*`, `meta-*`) and matching `.zip` archive filenames are replaced with `[account]` in exported reports.
- **Safe HTML escaping**: Exported HTML reports escape all evidence text, file paths, origins, and labels. Reports contain no executable script tags.
- **Counts-only summary card**: The PNG summary card renders only counts and broad category areas from the safe profile. It never includes advertiser names, searches, places, or sensitive topics.

### Parser, archive, and input hardening

Untrusted or corrupted archives can exhaust browser memory or inject malformed strings. AdSight enforces fixed resource ceilings in `src/lib/limits.ts`:

| Guardrail | Limit | Purpose |
| --- | --- | --- |
| `maxFileBytes` | 400 MB | Caps each decompressed file during streaming reads, not only from ZIP headers. |
| `maxTotalBytes` | 1536 MB | Caps total decompressed text across all files in one analysis, including archives with understated headers. |
| `maxFiles` | 5,000 | Caps total recognised files accepted in the UI and Web Worker. |
| `maxZipEntries` | 50,000 | Caps ZIP central-directory entries scanned per archive to stop entry-flood freezes. |
| `maxJsonDepth` | 64 | Caps iterative traversal depth in JSON helpers to prevent call-stack overflows. |
| `maxFolderDepth` | 20 | Caps recursive folder traversal during drag-and-drop. |
| `maxUserAgentChars` | 1,024 | Caps user-agent string length before regular-expression parsing. |
| `maxLetterFieldChars` | 200 | Caps user and advertiser fields in generated data-request letters. |

Additional input and runtime protections:

- **Prototype safety**: Meta string-map extraction uses null-prototype objects (`Object.create(null)`) and `Object.hasOwn` checks.
- **Letter sanitization**: Data-request letters strip CR/LF newlines, control characters, and Unicode bidirectional override characters to prevent email header or subject-line injection.
- **Parser accuracy**: LinkedIn ad click parsing avoids date-column collisions, TikTok parsing deduplicates nested containers, Google age calculation validates realistic birth years (`0–125`), and non-Latin advertiser and topic keys use collision-safe identifiers.
- **UI resilience**: An application error boundary recovers safely with a reset control, modal dialogs handle React 19 Strict Mode lifecycles cleanly, and result tabs support full keyboard arrow navigation.
- **Hardened preview server**: `scripts/serve.mjs` rejects malformed URLs (`400 Bad Request`), blocks null bytes and path traversal, verifies `realpath()` confinement against symlink escapes, sends `Allow: GET, HEAD` and `Content-Length` headers, and applies request timeouts.

> These controls are engineering measures, not a legal certification. You can inspect the source code and verify zero network traffic in your browser developer tools.

---

## What AdSight shows

- **Targeting profile**: Stated and inferred topics grouped by taxonomy hierarchy, with confidence scores and signal counts.
- **Evidence trail**: Every topic shows the source file, timestamp, match reason, and evidence label.
- **Advertisers and off-platform sharing**: Lists advertisers holding custom lists, remarketing audiences, and off-platform activity events.
- **Cross-platform overlap**: Highlights topics and advertisers shared across Meta, Google, TikTok, and LinkedIn.
- **Timing, devices, and places**: Summarises activity hours, devices, and login locations when present in the export.
- **Export comparison**: Compares two exports from different dates to track changes after you adjust ad settings.
- **Action plan and letters**: Links to platform ad settings and generates local GDPR, UK GDPR, or CCPA data-request letters. AdSight does not send emails.
- **Downloadable outputs**: Exports redacted HTML or JSON reports and a shareable PNG summary card.

### Evidence labels

| Label | Meaning |
| --- | --- |
| **Stated** | The platform export names this interest or audience category directly. |
| **Observed** | The event appears in your export, such as an ad click, search, or advertiser audience entry. |
| **Inferred** | AdSight derives this topic from observed activity signals and shows the matching evidence. |

---

## Supported exports

| Platform | Accepted format | Export guide location |
| --- | --- | --- |
| **Meta (Facebook & Instagram)** | JSON archive (`.zip`, folder, or `.json`) | `src/lib/guides.ts` |
| **Google & YouTube** | Google Takeout JSON (`.zip`, folder, or `.json`) | `src/lib/guides.ts` |
| **TikTok** | In-app JSON data download (`.zip` or `.json`) | `src/lib/guides.ts` |
| **LinkedIn** | LinkedIn CSV data archive (`.zip`, folder, or `.csv`) | `src/lib/guides.ts` |

HTML exports cannot be parsed reliably. When AdSight detects HTML files, it warns you to request the JSON format (or CSV for LinkedIn). Amazon and other platforms are not currently supported.

---

## Build and verification pipeline

Every production build runs through static export, CSP script hashing, automated security/unit tests, and a browser smoke test against the built output.

```mermaid
flowchart LR
  Code["Source Code"] --> Type["npm run typecheck<br/>npm run lint"]
  Type --> Unit["npm test<br/>Unit, parser &<br/>security tests"]
  Unit --> Build["next build<br/>Static files in out/"]
  Build --> Hash["scripts/csp-hashes.mjs<br/>Inject SHA-256 CSP"]
  Hash --> Serve["scripts/serve.mjs<br/>Hardened static server"]
  Serve --> E2E["npm run e2e<br/>Zero-egress browser test"]
```

---

## Run locally

Requirements: Node.js 22 or newer, and npm.

1. Clone the repository and install exact dependencies:

   ```bash
   git clone https://github.com/amalrn98/AdSight-Analytics.git
   cd AdSight-Analytics
   npm ci
   ```

2. Start the development server:

   ```bash
   npm run dev
   ```

3. Open `http://localhost:3000` in your browser.

### Verification commands

Run these commands before committing or deploying:

```bash
npm run typecheck    # Check TypeScript types
npm run lint         # Run lint check
npm test             # Run unit, hardening, sensitivity, and security tests
npm run audit:prod   # Audit production dependencies
npm run build        # Build static export in out/ and inject CSP script hashes
npm run e2e          # Verify the built site in headless Chromium (zero network egress)
```

- `npm run e2e` requires a completed `npm run build` and a local Chrome or Chromium binary. Set `CHROME_PATH` if the browser is in a custom location.
- Run `npm start` to serve `out/` locally through `scripts/serve.mjs` with production security headers.
- To deploy on another static host, copy the HTTP response headers from `vercel.json`.

---

## Project structure

```text
src/
  app/            Next.js App Router layout, metadata, page entry, and global CSS
  components/     Upload flow, ErrorBoundary, Results, charts, Actions, Compare, Report & Card dialogs
  lib/            Limits, text safety, archive/ingest, parsers, taxonomy, engine, reports, letters, diff, card
    parsers/      Platform parsers for Google, Meta, TikTok, and LinkedIn
  workers/        Browser Web Worker for isolated archive analysis
scripts/
  csp-hashes.mjs  Post-build SHA-256 inline script hashing and meta CSP injection
  serve.mjs       Hardened static preview server for out/
tests/
  e2e/            Playwright smoke test verifying built pages and zero outbound network requests
  fixtures/       Synthetic multi-platform export builder
  *.test.ts       Engine, feature, report, sensitivity, hardening, and security audit tests
```

---

## Contributing and security

- **Contributing**: New platform parsers, anonymised fixtures, and tests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.
- **Code of Conduct**: Follow [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
- **Security disclosures**: Report vulnerabilities using the process in [SECURITY.md](SECURITY.md).

## Maintainer

AdSight is created and maintained by [Amal Nair](https://github.com/amalrn98).

## License

Apache License 2.0. See [LICENSE](LICENSE).

# AdSight

**Understand what your advertising data says about how advertisers can target you.**

AdSight is an open-source, local-first web app for analysing personal data exports from Google, Meta (Facebook and Instagram), TikTok, and LinkedIn. It processes files in your browser and shows the advertising interests, audience categories, advertisers, and activity patterns present in those exports.

AdSight works from the data you provide. It does not simulate findings or claim that an export proves why a specific ad was shown.

## Privacy by design

- The app is a static site with no application backend or database.
- Analysis runs locally in a browser Web Worker.
- The Content Security Policy in `vercel.json` blocks outbound network connections from the app. Each built page also carries a hash-based script policy, so only the scripts that shipped with the build can run.
- A browser test in CI loads the built site, analyses a sample export and fails if any request leaves the site's own origin.
- You choose which exports to upload through an explicit consent step.
- There is no background collection, scraping, or credential collection.
- Closing the session or using the erase control clears the session data.

These are implementation details, not a legal certification. You can inspect the source and verify network behaviour yourself.

## What AdSight shows

- Advertisers and ad topics found in your exports, with counts and dates.
- Interest and audience categories, including their taxonomy hierarchy.
- Devices, platforms, and timing patterns when the export contains them.
- Evidence behind findings, including where each signal came from.
- A downloadable HTML or JSON report.
- An action plan: where to find each platform's ad settings, and GDPR, UK GDPR or CCPA request letters for advertisers that hold your data. Letters are written in the browser; AdSight sends nothing.
- A cross-platform view of the topics and advertisers that more than one company (Meta, Google, TikTok, LinkedIn) knows about.
- A comparison of two exports from different dates, for example before and after you change your ad settings.
- A shareable PNG summary card with counts and broad categories only. Sensitive topics, advertiser names, searches and places are never on it.

### Evidence labels

| Label | Meaning |
| --- | --- |
| **Stated** | The platform export states this directly. |
| **Observed** | The information appears in your data, such as an advertiser that uploaded your details. |
| **Inferred** | AdSight derives this from observed signals. |

An export does not explain why one particular ad appeared. AdSight labels inferences and does not present them as platform-confirmed explanations.

## Supported exports

Parsers are available for Google (including YouTube), Meta (Facebook and Instagram), TikTok, and LinkedIn. Amazon and other platforms are not currently supported. Export instructions are maintained in `src/lib/guides.ts`.

## Run locally

Requirements: Node.js 22 or newer and npm.

```bash
git clone https://github.com/amalrn98/AdSight-Analytics.git
cd AdSight-Analytics
npm ci
npm run dev
```

Available checks:

```bash
npm run typecheck
npm test
npm run build
npm run e2e
```

`npm run e2e` needs a built site and a Chromium or Chrome binary. Set `CHROME_PATH` if it is not in a standard location.

The production build is a static Next.js export in `out/`. `npm start` serves it locally with the same security headers as production. To deploy elsewhere, copy the headers from `vercel.json`.

## Project structure

```text
src/
  app/          Next.js app shell and global styles
  components/   Upload flow, results, charts, actions, comparison, report and card dialogs
  lib/          Parsers, classification, taxonomy, analysis engine, reports, letters, diff and card
  workers/      Web Worker for browser-side analysis
scripts/        Post-build CSP hashing and a local static server
tests/          Unit tests, fixtures and the browser smoke test (tests/e2e)
```

## Contributing

Contributions are welcome, especially parsers for additional platform exports, representative fixtures, and tests. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

Please follow the [Code of Conduct](CODE_OF_CONDUCT.md). To report a security issue, see [SECURITY.md](SECURITY.md).

## Maintainer

AdSight is created and maintained by [Amal Nair](https://github.com/amalrn98).

## License

Apache License 2.0. See [LICENSE](LICENSE).

# Changelog

## Unreleased

Security and reliability hardening.

- Large exports no longer fail. Files with more than about 120,000 records (for example a long YouTube watch history) were dropped with "Maximum call stack size exceeded". Analysis of large exports is also about 20 times faster.
- ZIP entries are decompressed with an enforced size limit, so an archive whose headers understate its size cannot exhaust memory. A total size budget and a file count limit apply across all uploads. Password-protected entries are reported instead of failing.
- Replaced a user agent regular expression that could take minutes on long input.
- JSON keys named `__proto__` are kept as data and no longer change an object's prototype.
- Each built page now carries a hash-based script policy. The site headers add `frame-src 'none'`, COOP, CORP, HSTS and `X-Frame-Options`, block the Topics API, and no longer allow `blob:` workers.
- Downloaded HTML reports carry their own Content Security Policy that forbids scripts and network requests. Account names in Meta export folder names are removed from report paths.
- Added a site icon, which also stops a 404 on every visit.
- `npm start` serves the export locally with production headers instead of fetching an unpinned `serve` package.
- CI: actions pinned to commit SHAs, credentials not persisted, production dependency audit, install scripts disabled, and a browser smoke test that fails on CSP violations or any request to another origin. Added CodeQL and Dependabot.

## 2.0.0 (web app)

- AdSight is now a web app. The Android (Expo / React Native) app was removed.
- Static Next.js site with no backend; analysis runs in a browser web worker.
- Parsers for Google, Meta, TikTok and LinkedIn data exports.
- Evidence-labelled findings (stated, observed, inferred), dashboard and
  downloadable report.
- Strict Content Security Policy that blocks outside network connections.
- CI now runs typecheck, tests and a static build.

Earlier 1.x releases were the Android app and remain in the git history.

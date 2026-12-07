# Security Policy

AdSight processes personal advertising-data exports. Security reports involving data exposure, unintended network activity, unsafe file handling, or report-generation vulnerabilities are especially important.

## Security model

AdSight is a static site. There is no server-side code, account system or database, so the main risks are in how the browser handles untrusted files and what the app could send or save.

- **No outbound traffic.** The Content Security Policy in `vercel.json` limits connections, scripts, workers and fonts to the site's own origin and forbids framing. A post-build step (`scripts/csp-hashes.mjs`) adds a hash-based script policy to every page, so inline scripts that were not part of the build are blocked. CI runs a browser test that fails on any CSP violation or any request to another origin.
- **Untrusted files.** Exports are parsed in a dedicated Web Worker. Limits in `src/lib/limits.ts` cap the size of each file, the total read per analysis and the number of files. ZIP entries are decompressed through a writer that stops at the size limit, because ZIP headers can understate an entry's real size. Parsers avoid regular expressions that backtrack badly on long input, and JSON keys such as `__proto__` are kept as plain data.
- **Reports.** Every value in the HTML report is escaped, and the report carries its own policy (`default-src 'none'`) so it cannot run scripts or make requests when opened from disk. Account names in Meta export folder names are removed from report paths. Sensitive topics, places and evidence text are left out unless the user opts in.
- **Supply chain.** Dependencies are installed from the lockfile with install scripts disabled in CI, production dependencies are audited on every run, GitHub Actions are pinned to commit SHAs, and Dependabot proposes updates. CodeQL scans the code on every pull request.

## Supported versions

Security fixes are targeted at the latest version on the `main` branch. Older revisions may not receive security updates.

## Reporting a vulnerability

Please do not publish suspected vulnerabilities in public issues or discussions.

Use GitHub's **Private vulnerability reporting** feature in the repository's Security tab when it is available. If that feature is unavailable, contact the maintainer privately through the [maintainer's GitHub profile](https://github.com/amalrn98).

Include, where possible:

- A concise description of the vulnerability.
- The affected version, commit, or file.
- Reproduction steps or a proof of concept.
- The potential impact and any relevant environment details.

Please avoid including real personal data exports, credentials, or other sensitive information in the report.

The maintainer will review the report, work to reproduce the issue, and coordinate a fix and disclosure with the reporter. Please allow time for a response before making the issue public.

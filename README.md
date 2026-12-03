# VITRO Bid Check

A presales tool for qualifying government bids. It is built in phases:

| Phase | Scope | Status |
|---|---|---|
| 0. Foundation | Worker deployed from this repo, behind Cloudflare Access, with the Access token verified in code | Built |
| 1. Evidence library | Index of the presales OneDrive folders, full-text search, certificate register with expiry tracking | Built |
| 2. Bid check | Read a TOR (Terms of Reference) package, reconcile bid bulletins, match requirements to evidence, export the Statement of Compliance and import it back when completed. Rule-based, no AI model | Built |
| 3. Hardening | Bid history, reviewer sign-off, Microsoft Graph sync | Later |

## How it works

- **Access.** Cloudflare Access signs people in. `src/access.js` then checks the Access token on every request (signature, issuer, audience tag, lifetime) before anything is served, static files included. Without `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` set, the Worker refuses every request.
- **Roles.** Everyone who passes Access can search the library and read the certificate register. Only the emails in `EDITORS` (in `wrangler.jsonc`) can sync folders and confirm certificates.
- **Sync.** An editor opens the Sources tab on a laptop where the presales folders are synced by OneDrive, and picks the folder. The browser reads the files, extracts their text (PDF, Word, Excel, PowerPoint, text) and sends only the text and file details to the Worker. The files stay in OneDrive; search results link back to them. Later syncs read only new and changed files and drop deleted ones.
- **Scanned PDFs** have no text layer. In the library they are marked "Scanned, need OCR" and are searchable by name only. In a bid check, scanned pages are read with OCR (optical character recognition).
- **Certificates.** Files that look like certificates are read for standard, rating, issuer, certificate number, issue and expiry dates. These are detections, shown as "Detected, unconfirmed" until an editor checks them against the file. Dates that can be read two ways (05/06/2027) are left blank and listed for the editor.
- **Bid check.** Follows the presales qualification steps. Someone loads the bidding documents, the Terms of Reference or Technical Specifications, and the bid bulletins. The browser reads them, page by page. Scanned pages go through OCR with Tesseract.js, served from this app; page images never leave the laptop. `public/lib/analyze.js` then reads the package by rule, with no AI model:
  1. **Eligibility.** It reads the Bid Data Sheet terms: procuring entity, ABC (Approved Budget for the Contract), SLCC (Single Largest Completed Contract) window and minimum, similar-contract definition, subcontracting, pre-bid, deadline and validity. A reviewer enters VITRO's SLCC candidate and the tool checks it against those terms.
  2. **Delivery.** It reads the delivery period from the Schedule of Requirements. A reviewer enters off-the-shelf (about 30 calendar days) or a customised lead time, and the tool checks it.
  3. **Technical specifications.** It lists every numbered clause and tags the data center ones: facility and certification, space and DR (disaster recovery) seats, location, power, security, connectivity and ISO certifications. For each clause it links the bid bulletin items that cite it, checks named standards against the certificate register as of the bid deadline, and suggests evidence files from the library. Reviewers mark each clause Comply, Partial, Not comply, Clarify or N/A, with a note and evidence. If the Specifications folder holds a site specifications table (a workbook with a "Data Center name" header and one column per site), the reviewer picks the sites to offer and each clause shows those sites' values from the table. Where the clause states a figure (N+1 or 2N, UPS minutes, generator hours, raised-floor height, floor loading, availability %, Tier rating) and every chosen site's value states one too, Bid Check drafts Comply, Not comply or Clarify; otherwise it shows the values without a draft. Rows on capacity and the customer base are dropped when the workbook is read and never reach the database, the bid check or its export.
  
  Bulletins are set as two-column tables, so each column is read on its own to keep every query with its answer. Every fact shows the file and page it came from. The source files are not stored; only the analysis and the reviewers' entries are kept. **Workflow.** Presales runs the bid documents through Bid Check for a quick check: eligibility, delivery, a site score for each site in the specifications table, and draft answers with their reasons. **Export to Excel** writes the summary (with the Not comply and Clarify flags), the bid's Statement of Compliance form (Item, Specification, Statement of Compliance, performance parameters and supporting documents, prefilled from reviewed answers or drafts, with internal columns to delete before submission) and the bulletins, in VITRO house style. The team completes the form in Excel; **Import completed form** reads it back, matches rows by clause, shows what will change and saves the answers. Budget, projection, capacity and pricing files are never suggested as evidence.
- **Storage.** Cloudflare D1 database `bid-check`. `migrations/0001_init.sql` holds files, the full-text index, the certificate register and the audit log. `migrations/0002_bids.sql` holds bid checks and their review entries. `migrations/0003_site_specs.sql` holds the site specifications grid and each bid's chosen sites. Syncs, certificate confirmations and every bid change are audit-logged.

## Deploying

The D1 database exists and its tables are created (migrations 0001 to 0003). Remaining one-time steps in the Cloudflare dashboard:

1. **Access application.** Workers & Pages > bid-check > Settings > Domains & Routes > `workers.dev` > Enable Cloudflare Access. Then Manage Cloudflare Access and limit the policy to the presales team's emails.
2. **Access values.** In Zero Trust > Access > Applications > (the bid-check application), copy the Application Audience (AUD) tag. Put it and your team domain (`<team>.cloudflareaccess.com`) into `ACCESS_AUD` and `ACCESS_TEAM_DOMAIN` in `wrangler.jsonc`, or set them as variables on the Worker.
3. **Deploy from GitHub.** Workers & Pages > bid-check > Settings > Build > Connect to `vitrodc/bid-check`, production branch `main`. The default deploy command `npx wrangler deploy` is enough; the build step in `wrangler.jsonc` copies pdf.js into `public/vendor`. When a later change adds a migration, set the deploy command to `npm run deploy`, which applies migrations first.

Preview URLs are off in `wrangler.jsonc`, so branch builds are not reachable on their own hostnames.

## Developing

```bash
npm install
```

```bash
npm test
```

```bash
npx wrangler d1 migrations apply DB --local
```

```bash
echo "DEV_USER_EMAIL=you@vitrodc.com" > .dev.vars && npm run dev
```

`DEV_USER_EMAIL` stands in for Access only on `localhost`, so it cannot open the deployed app.

## Sources

The two folders are listed in `src/sources.js`. They currently live in a personal OneDrive; if they move to a SharePoint team site, update the `web` addresses there.

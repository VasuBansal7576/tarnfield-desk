# Tarnfield · Underwriting Desk

[Open the live desk](https://tarnfield-desk.zippy17.chatgpt.site/) · [Review the evidence tests](docs/evaluation.md) · [Read the implementation notes](docs/implementation.md)

An underwriting assistant opens a broker email. The application says **$9 million**. The workbook contains **$7 million and $5 million** across two locations. The discrepancy changes who can approve a quote. Tarnfield keeps the value unconfirmed, shows both sources and drafts the broker question. A person has to resolve it.

The product covers intake, assistant review, human underwriting, senior referral, a simulated policy system and a downloadable audit history. All companies, people, messages and decisions are fictional. No sign-in, installation or model key is needed for the hosted demo. Each browser gets an isolated, persistent practice desk.

![The assistant's inbox with a cross-document discrepancy](docs/desk.png)

## Try the complete case

1. Open **Maple Wharf Supply**. Click the amounts. The application opens at the highlighted field. The spreadsheet opens on the two rows that make up the total.
2. Choose **Draft request**. Review or edit the message, confirm it and send it to the simulated broker. Nothing leaves the product.
3. **Add broker reply** and choose the corrected **$12M application**. Compare both versions, select the replacement and describe why the broker's correction applies.
4. **Verify & hand off**. Enter the amount independently, select the broker's supporting line and confirm the corrected schedule. Try entering the old figure first.
5. Switch to **James Wilson**. He can record a reasoned referral to Priya Shah. His quote authority ends at $10M.
6. Switch to **Priya Shah**, record a decision and inspect **Policy records**. In **Audit trail**, verify the history and download the original emails, every revision and a machine-readable policy record.

To try the other branch, switch back to the assistant and open **New → Examples → Maple Wharf Supply**. This time choose the **$9M schedule**. The underwriter can consider a quote without a senior if the risk stays inside the guide. The desk never makes a quote, decline or referral decision.

## Try unfamiliar inputs

- **New → Create a case** generates an application PDF, a real XLSX schedule and a loss run in the browser. Change a location by $1, the report age to 91 days, or the building type to Timber. Only the resulting mail and files reach the reader. The entered numbers are never used as an answer key.
- **New → Compose** accepts fictional broker text with PDF and XLSX attachments. **Upload email** reads a complete .eml. The demo accepts synthetic senders ending in `.example`. Use the download icons beside the examples to get real sample files.
- **Meadow Line** shows why the exact property interest matters. A sale followed by a leaseback may remove the building and keep contents and income. The amounts are a conditional calculation, never a verified change.
- **Stave & Reed** has a $480,000 row outside a formula and a partial broker reply. **Ravenstone** has matching grand totals but different limits at two docks. **Hawthorn** has an open claim and a schedule expressed in thousands.
- **Silverline** requires a human guide referral below $10M. **Briarstone** is $1 over the senior limit. **Cobalt Harbor** sends unreadable scans. Ask a colleague for a manual check without unlocking decisions.

Use the name in the top bar to switch demo identities. The compliance identity is read-only for case actions. **Demo guide → Reset my demo** moves the browser to a fresh workspace. This is not a deletion request. Use fictional data only, including in notes.

## What we know and what we assumed

| Source | Design input |
| --- | --- |
| Client brief | A US commercial property and general liability insurer receives about 1,200 broker submissions per month. Nine assistants work with 14 underwriters. The average first response takes three working days. |
| Operations interview | Assistants spend about 45 minutes per submission on average and write requests for missing information. The three-day interval has no verified breakdown. The previous extraction tool lost trust because figures had no clear source. Insured value is the highest-consequence field. |
| Confirmed rules | Five years of claims history, issued within 90 days. Assistants ask the broker to resolve conflicts. Quote authority includes exactly $10M for an underwriter and $50M for a senior. The chief handles larger quotes. A person must refer any guide exception. |
| Illustrative appetite | Wholesale or retail trade, steel or masonry construction, and locations in OH, PA or IN. Any deviation is an exception. There are no automatic declines. The guide version is `TF-CP-2026.12`. |
| Completeness assumptions | One current application with named insured, term, industry and coverages, stated GL limit when requested, and a USD schedule with per-site values, addresses, states and construction. Require continuous claims history on every requested line, with a recent end date as well as a recent issue date. Whole-dollar USD only. |
| Workflow assumptions | Every verified property file goes first to an underwriter. A human chooses a referral and gives reasons. A senior can explicitly approve a guide exception within their limit. Cases above $50M go directly from underwriter to chief when referred. The stated limits govern quoting. Standalone GL authority is unknown and requires manual handling. |
| Time and queue | Claims checks use December 30, 2026 to keep sample outcomes stable. Actions use real timestamps shown in Eastern time. Recent activity is the default sort. Oldest received and effective date are alternatives. Broker wait time, service targets and priority weights remain unknown. |

## How much depends on a model?

Email parsing, document identification, PDF coordinates, spreadsheet formulas, history coverage, guide rules, authority limits and all state changes run in code. A language reader proposes what changed in the newest broker instruction and cites source lines.

The free public desk **does not call a live frontier API**. It can replay a previously recorded GPT-6.3 Astra reading when the complete synthetic email thread matches exactly. Edited and new messages use conservative local rules with human review. The evidence panel identifies the path used. The local reader can miss instructions and over-flag routine mail. A private deployment can plug in a bounded language gateway. See [scope, costs and measured failures](docs/evaluation.md).

## Run locally

Use Node.js 22.13 or newer and npm. The tested development environment used Node 26.13. The local preview needs the included SQL migration. Everything runs on loopback with Wrangler's local storage.

```sh
npm run install:ci
npm run build
npm run db:local
npm start -- --port 8791
```

Open [the local desk](http://127.0.0.1:8791/). For hot reload, stop the built server and run `npm run dev -- --hostname 127.0.0.1`. The development URL uses port 5173. The bundled seed snapshots and PDF worker are regenerated before development, builds and tests. The local database initializer checks existing tables before applying the first migration.

```sh
npm run check
# In another terminal while the built Worker is running
npm run smoke
npm run verify:audit -- work/smoke/sample-audit.zip
```

`npm run check` runs type checks, workflow tests, the original evaluation replay and the separate 30-message local-reader test. The smoke test uses two disposable local workspaces and checks isolation, stale requests, both authority and evidence controls, persistence, receipts and downloads. No paid test calls are made.

## Limits and a pilot

This is a working demonstration with simulated brokers, staff and policy records. No live mailbox, pricing, binding, OCR, automated outbound delivery or production identity provider is attached. The readers recognize defined document layouts. Uploaded material is stored in the demo database and object store. Do not use real records. The event chain is a consistency check. A production rollout would require authenticated staff permissions, independent retention, security and redaction review, and monitored integration with the existing policy system.

Start with a shadow pilot. Compare active assistant minutes and elapsed time to first response separately. Measure wrong or unsupported insured values, missed changes, unnecessary clarification requests, exception routing, unsupported layouts and audit completeness. At 1,200 files per month, **10 minutes saved per file would release 200 staff hours**. That is a capacity scenario. No live time saving, model budget, accuracy guarantee or improvement to the three-day wait has been established.

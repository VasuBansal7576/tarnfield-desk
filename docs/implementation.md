# How the desk works

The same server workflow handles imported files, examples, batch delivery and scripted evaluations. [Seed preparation](../tools/prepare.ts) builds the starting queue from original email and marks the simulated history as staged. Starting an example with **New** executes intake again. [The case builder](../domain/fiction.ts) sends PDF and XLSX attachments in email. Form values are never used as a scoring key.

## Tasks and authority

| Job | Reads and produces | Boundary |
| --- | --- | --- |
| [Inbox](../server/inbox.ts) | Message IDs, references, senders and received bytes → proposed new cases, replies, duplicates and unresolved mail | A person approves the batch. Preview leaves the desk unchanged. |
| [Document intake](../server/mail.ts) | MIME, text, form controls and spreadsheets → claims, GL terms and insured values with page or cell references | A file can be unsupported, ambiguous or superseded. Originals stay on file. |
| [Broker instructions](../server/language.ts) | Subject, message, prior thread and locations → proposed meaning and cited lines | Local reading by default. A private language service is optional. Neither can authorize an action. |
| [AI evidence review](reader.md) | Current email lines, PDF passages and workbook rows → live neural ranking, cross-file follow-up, draft excerpts, reviewer-selected source IDs | The model cannot supply an amount to the ledger, release a hold, send mail or make a decision. |
| [Evidence reconciliation](../server/analysis.ts) | Selected versions, site rows, history dates, broker assertions and guide → open questions, exceptions, conditional totals and checks | Confirmed values require supporting evidence. A forecast has no quote authority. |
| [Correspondence](../domain/requests.ts) | Open questions, written promises and earlier requests → editable draft and reminder eligibility | A person confirms the recipient and text. The destination is a local stand-in. |
| [Handoff and decisions](../server/workflow.ts) | Current evidence, staff approval, re-entered amount and rationale → verified brief, referral, quote approval or decline | The assistant can request help. Only the assigned human underwriter can choose a decision within the permitted path. |
| [Records](../domain/transfers.ts) | Accepted action and predecessor → versioned policy or mailbox payload and receipt | A new reply before outbound approval withdraws the earlier usable record. There is no external mail or policy endpoint. |

## Evidence a reviewer can challenge

- [PDF text and controls](../server/pdf.ts) preserve the field value and normalized page coordinates. [Form inspection](../server/pdfFields.ts) checks overlays, control contents, appearance disagreements, annotations and additional instructions. The document viewer renders the PDF itself. In FILL-23, a typed control disagrees with the printed value even though one agrees with the spreadsheet. The assistant asks the broker.
- [Location sheets](../server/workbook.ts) have explicit currency, scale and [known column meanings](../server/headers.ts). Hidden data, competing columns and unsupported totals require review. The code checks the location rows, permitted formulas and their displayed values. [Renewal comparison](../domain/renewal.ts) checks the proposed year, changes within a flat total and the selected source cell. The grid is a view of the workbook. Download it for original formatting.
- [Scans](../desk/readLocal.ts) use local PDF rendering and English Tesseract assets prepared from installed packages. [The supported pattern](../domain/scan.ts) covers a specific four-page application and schedule workflow. A second read can help with the currency label. The assistant compares the pages and verifies fields. The writer must independently re-enter the insured amount before a decision. The browser supplies OCR rows. A production service would need trusted extraction, attestation and controls for altered clients.
- [Valuation changes](../domain/values.ts) separate filed facts from a requested amount. A conditional single-site projection uses the filed total minus the old site plus the proposed site. A component removal uses only the corresponding documented interest. Multiple edits, disputed units and unresolved site-versus-portfolio statements cannot supply a confirmed estimate. GL per occurrence and aggregate limits are separate from property TIV.
- [Other material facts](../domain/brokerFacts.ts) include changes to claims, circumstances, location and liability limits. [A second reading](../domain/secondLook.ts) distinguishes lines an assistant must explain from items needing another reader. A person may flag overlooked wording using the original line. No general-purpose natural-language interpretation can be guaranteed.
- [Written permission](../domain/permission.ts) has a narrow accepted grammar. A conditional instruction, unrelated task, ambiguous quoted history or unsupported subject can keep the file paused. Both the direct release and scope-review paths consult the same check. A person must cite a later line. Remaining evidence checks are independent. A cautious false stop is possible, including Q13 in the lab.
- [Question tracking](../domain/requests.ts) preserves what the assistant actually asked for. Promised files remain outstanding. A reminder is a draft. A replacement is only effective after explicit selection. [Combined review](../server/review.ts) applies the same checks to a sequence of steps and records each revision. A stale file version or incorrect final amount rejects the sequence.

## Single file desk

The [builder](../standalone/build.mjs) packages the React interface, the same request handlers, [Worker logic](../standalone/worker.ts), two SQL migrations, sample mail, the pinned MiniLM checkpoint, ONNX runtime, fonts, PDF.js and the English Tesseract reader inside one HTML document. The local page allows blob and data resources. Web requests for model inference, mail and other external services are disabled. The private reader adapter is excluded at build time. The software notices are downloadable from **Demo guide**.

1. The [client](../standalone/client.tsx) starts a dedicated browser worker. Requests and downloads use messages between the page and that worker. The request URL inside the worker is a routing label. No HTTP server is started.
2. [SQLite](../standalone/sqlite.ts) runs the same journal, session and receipt queries as the installed desk. Imported email bytes occupy a local table. The emulator implements only the storage operations used by this app.
3. [Browser storage](../standalone/storage.ts) keeps the SQLite image in IndexedDB, scoped by browser origin and file path. A lock coordinates tabs when available. The final write also checks the persisted version in a single transaction. Use a regular window with local storage and workers enabled. An out-of-date tab needs a refresh.
4. The browser copy relies on local data and simulated identities. Anyone with control of the browser could change either. Moving the file or opening it in another profile can show a different workspace. A reset starts a fresh run and retains previous records. Browser storage can be cleared or evicted. Export the audit for any case you want to keep. The installed version has a separate database.

[Offline tests](../tests/standalone.test.ts) verify reloading a mixed inbox, altered originals, duplicate requests, obsolete roles and transaction rollback. To repeat the browser check, use a fresh copy of the HTML, follow TF-1040, close and reopen it at handoff, choose James and then Priya, and verify the exported archive with `npm run verify:audit -- path/to/audit.zip`. Use only synthetic data. This is a portable demonstration. It offers no independent authentication, long-term retention guarantee or shared server across computers.

## Daily workflow and storage

The local app runs a React interface and Worker with D1 and R2 emulated by Wrangler. [The desk endpoint](../app/api/desk/route.ts) validates typed inputs and [the store](../server/store.ts) resolves the cookie, workspace, stage, role and expected revision. A role link opens a separate view in the same browser session. A second browser gets a separate workspace. The role selector models a human handoff. It offers no real identity assurance.

Mailbox preview handles out-of-order chains. Branches, inconsistent senders, unlinked messages and closed cases require attention. Confirmation recreates the plan and checks byte hashes and current revisions. Eligible messages apply individually. A failed parent blocks its children and an uncertain write stops the remaining batch. The batch receipt lists exceptions. Keep unprocessed originals separately.

Every accepted change appends a revision. Conditional writes check the prior state. A transaction stores the journal entry and any receiver entry together. Raw uploaded email is stored separately under a workspace object key. Bundled examples come from the prepared library. [File retrieval](../app/api/file/route.ts) verifies membership and digests. Resetting rotates the workspace and preserves prior records.

The [queue](../domain/priority.ts) separates actionable files, colleagues’ work, broker waits and closed cases. Current cases take precedence over starting examples within a group. Withdrawn handoffs and decision messages awaiting approval come first. The oldest overdue work follows. For the same service date, prioritize guide fits over guide exceptions. The **In guide** shortcut includes only a writer’s own actionable work. The full queue keeps exceptions visible. Reminders use Eastern weekdays. Service uses Eastern calendar dates.

The [service logic](../domain/service.ts) keeps the first complete evidence timestamp across later changes and tags each underwriter assignment with its evidence and guide status. [Workflow](../server/workflow.ts) records these facts in the hashed journal and checks their derivation on replay. Historical packs without these facts remain readable. [Activity](../desk/Effort.tsx) stores numeric observations by case, role and revision in tab session storage. Review must be assigned, visible and focused. The estimate pauses after 30 seconds idle. It can miss work in other tools or include brief idle periods. Measurement JSON contains fictional case identifiers, names, dates and evidence digests. Read the [pilot protocol](pilot.md) before interpreting it.

## Decision records and audit

[The brief](../domain/brief.ts) captures the checked total, claims, location changes, unresolved concerns and source references. When a human makes a decision, [the citation selector](../domain/cited.ts) accepts IDs tied to the current evidence basis. The server rebuilds cited rows and rejects invented IDs and old versions. A rationale still requires human judgment. Free text can be wrong. Internal reasons and citations stay out of the broker-facing response.

A verified handoff writes a simulated policy draft. A referral changes its reviewer. A late reply before outbound approval invalidates the old record. A quote or decline writes a [policy record](../domain/policy.ts). Only the person who made that decision can approve the separate response. The two local receivers retain the distinct payloads. Already recorded outbound communications cannot be recalled. Later changes to a settled file need manual handling.

![A selected revision in the audit trail with the decision, its evidence and the receiving record](history.png)

Extract the ZIP completely. Open `case.html` for the script-free human copy with internal evidence links. The archive includes `case.txt`, `history.json`, `transfers.json` and original `evidence/M*.eml`. A verified brief or policy record is included when present.

```sh
npm run verify:audit -- /path/to/file-audit.zip
```

The [verifier](../tools/verify-pack.ts) accepts an independently retained final digest as a second argument. It checks the roster, guide, predecessor chain, complete snapshots, original messages, attachments, cited rows, delivery receipts and rendered records. It rejects unexpected and duplicate files. A consistent history cannot by itself establish identity, truthful human reasoning, independent time or protection against replacement of the entire chain.

## Optional private language reader

The [adapter](../server/frontier.ts) is off by default. The application does not import the historical Astra answers. A private operator can set one of two server-only configurations after authorizing data handling and spend. Keep credentials out of the browser and source tree.

- An approved HTTPS gateway takes `TF_SCOPE_GATEWAY` and `TF_SCOPE_TOKEN`. The optional provider name is `gateway`.
- A separate direct path takes `TF_SCOPE_PROVIDER=openai`, `TF_OPENAI_MODEL` and `TF_OPENAI_KEY`. Its request asks for schema-constrained output, no tools, no storage and at most 1,800 output tokens. This path was tested with stubs. No live API access or entitlement is bundled.

The reader can receive current and earlier message lines, site IDs, addresses and a short reference. That text may include sensitive content. It receives no attachment bytes or decision tools. The gateway output has this shape.

```json
{
  "ref": "input-ref",
  "status": "change",
  "edits": [{ "site": "S2", "component": "building", "action": "remove" }],
  "lines": ["M1.3"]
}
```

New proposals are checked for the message reference, cited lines, named sites, interests and supported actions. Local pauses and detected conflicts remain in force. An invalid response, unavailable provider or disagreement can require manual review. The call has a 12-second timeout and no retries. See [contract tests](../tests/frontier.test.ts). The service may misinterpret a message even with valid references. A separate budget and rate control would be required before enabling it at scale.

## Operating limits

The practice limits include 3 MB per email or batch, ten messages per batch, eight attachments per email, 1.9 MB per attachment, 12 pages per PDF, 80 locations per sheet, 14 messages, 35 unique documents and 100 revisions per case, and 40 cases per workspace. ZIP production has a 12 MB raw-mail limit. The demo uses fictional senders under `.example`.

This is a supported-layout demonstration. Real broker identity, legal authority, pricing, underwriting judgment, automated mail delivery and policy binding remain outside it. Before handling real data, use authenticated identities, verified mailbox provenance, private infrastructure, approved document screening, access logs and retention controls. Validate the insurer’s appetite rules, support the actual policy-system schema and test reconciliation, retries and recovery in a sandbox. Start with a supervised, read-only pilot.

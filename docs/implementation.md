# Implementation notes

## Following a file

1. [Intake](../server/mail.ts) opens a MIME message, bounds its size, links each reply to its exact parent and checks the original sender. Repeated content is identified by SHA-256. A changed message with an old ID is rejected. New attachments are indexed inside the unmodified original email.
2. The [PDF reader](../server/pdf.ts) locates text, page and normalized rectangles on supported forms. The [workbook reader](../server/workbook.ts) checks units, worksheet selection, locations, explicit component exclusions, formula ranges and cached totals. It never runs workbook code. It holds unknown formulas, missing values, unsafe extra sheets and unsupported formats. The web viewer renders the original PDF bytes and highlights a field. The schedule viewer shows source cells and formulas. Download the original for formatting and other tabs.
3. The [language reader](../server/language.ts) uses the message thread and known location names. The only permitted proposals are an intent, scoped changes and supporting text references. Untrusted email instructions have no access to workflow actions. A previously recorded interpretation can be wrong. The reviewer sees the original lines and must make an independent check.
4. The [review engine](../server/analysis.ts) recomputes location values and compares them to the signed application. It flags site-level mismatches even if totals agree. It checks the insured, requested lines, continuous loss periods, issue dates and demo appetite. It prepares a draft specific to the unresolved items.
5. [Workflow actions](../server/workflow.ts) validate the session role, stage, evidence and approval. A corrected attachment never silently supersedes a prior copy. The assistant selects replacements, explains them, cites the broker and enters the insured value. New mail withdraws verification. The assistant cannot quote, decline or refer. A manual help request is allowed on unsupported files and does not unlock underwriting decisions.
6. The assigned underwriter records a reasoned choice. The server checks the most recent evidence basis, guide, amount, allowed recipient and current role. Guide exceptions must be referred regardless of amount. Exception approval requires separate reasoning. A final outcome produces a [policy-system record](../domain/policy.ts) from that exact revision.
7. [Persistence](../server/store.ts) uses an opaque HttpOnly cookie and a workspace identifier. The database stores the digest of the cookie. Roles are simulated, so anyone with the same browser session can change personas. Fresh workspaces overlay their own revisions on top of the fictional starting queue. A first edit pins the original example history. Each append checks the role, workspace, expected revision and prior digest in the database. Original uploaded messages are stored under a workspace-scoped object key. Read requests check workspace membership and verify the original content hash.

The sample library and starting queue use the same parsing and review code. [Seed preparation](../tools/prepare.ts) parses original messages before the build. Staged actions for the sample inbox are identified in the event log. Starting an example from New reruns the server path on demand. [The browser case builder](../domain/fiction.ts) produces PDF and spreadsheet attachments without sending form values as ground truth.

## Data boundaries

- `GET /api/desk` opens a practice session. `POST /api/desk` accepts a typed action, the workspace generation, the observed role and, for an existing case, its revision. Case state, authority, computed value and actor identity are re-derived from server records. Requests require the application-specific header.
- `GET /api/file` returns an authorized attachment, original message, history JSON, ZIP, verification result or simulated policy payload. No public object-store URLs are issued.
- D1 stores the session and revision journal. R2 holds original uploaded email bytes. The shipped examples are compiled into the Worker. Resetting rotates the browser workspace. It does not delete stored history. No customer data belongs in this deployment.
- The demo bounds mail at 3 MB, eight attachments per message, 1.9 MB per attachment, 12 PDF pages, 80 locations, 14 messages and 100 revisions per case. A workspace is capped at 40 cases. ZIP export has a separate 12 MB raw-email limit. Download the JSON and individual messages for larger archives.
- There is no automatic outbound email, binding, pricing, premium calculation or external policy administration connection. An immutable receipt is projected into a simulated policy ledger. A real integration would require service authentication, idempotent delivery keyed by case and revision, failure monitoring, receipt reconciliation and controlled retries.

## Audit consistency

Every event retains the actor, stage, action, reasoning, recommendation, guide and source hashes. The digest covers the serialized case state and event, including its predecessor. The ZIP contains `history.json`, `case.txt`, original `evidence/M*.eml` files and, for a final outcome, `policy-record.json`.

```sh
npm run verify:audit -- /path/to/file-audit.zip
```

An optional second argument is an independently saved final digest. The verifier checks the event chain, raw messages, attachments and policy record. This guards against accidental inconsistency. It cannot prove who controlled the browser, rule out an administrator rewriting an entire chain, or replace an externally retained signed audit. A real rollout needs authenticated identities, access logging, key management, retention controls and tested recovery.

## Optional private language reader

The public deployment has no gateway settings. A private operator can configure `TF_SCOPE_GATEWAY` and `TF_SCOPE_TOKEN` in private Worker settings for a trusted HTTPS endpoint implementing [the adapter contract](../server/frontier.ts). Never configure a paid reader on a public sandbox. Before enabling any external reader, review the chosen service, authorization, data handling, rate limits and costs.

The server sends a single bounded JSON request containing the task, output schema description, current and prior numbered lines, a short reference and location codes with addresses. Message text may itself contain private data. File bytes, document totals as separate structured fields, action tools and authority rules are excluded. Configure the service with an approved model and version. The gateway returns one object, for example

```json
{
  "ref": "input-ref",
  "status": "change",
  "edits": [{ "site": "S2", "component": "building", "action": "remove" }],
  "lines": ["M1.3"]
}
```

The adapter sends no retries. An unavailable service, missing setting, oversized response, invalid line, unknown location, overlapping edit or unexpected field sends the message to manual review. An explicit local pause remains a pause. If a gateway reports no change where the local guard detects one, the file requires a person. The private adapter is tested with an in-process stub. No paid live gateway was tested.

## Operational limits

The deterministic readers support the synthetic layouts. They do not read arbitrary insurance forms or establish legal identity. The sender/thread checks do not authenticate a real broker. A misleading text layer, a new template, an ambiguous instruction or an unsupported calculation can still cause a wrong prefill. Review source images and cells. Use an independent review channel when evidence is missing. The product never guarantees a model will stop hallucinating.

For a private pilot, replace the role switcher with actual staff access, bind workspace ownership, use authenticated mailbox events, put documents through approved scanning and minimization, obtain a signed appetite configuration, and deploy against a separate read-only policy-system sandbox first.

# Can I trust this figure?

[Open the desk](https://tarnfield-desk.zippy17.chatgpt.site/?case=TF-1040) → **AI review** → ask **What is the amount for 42 Loom Way?** Select the result for **M2.1** and then **Locations!E7**. The file should still be held for corrected documents.

The client’s last extraction trial failed because an underwriter could not trace a value back to its source. This reader has one job. Find the evidence worth opening and keep conflicting accounts visible. A ranked snippet is never sufficient to change a price or an approval.

## A live run

1. [Ingestion](../server/mail.ts) parses the email and attachments. The [PDF reader](../server/pdf.ts) retains page coordinates, including short narrative text outside known fields. Workbook values carry cell references. Scans require a person to check the transcription.
2. The [evidence packet](../agent/evidence.ts) carries the latest evidence, document hashes, source locators and current open issues. Superseded attachments are excluded. A maximum of 22 email passages and a round-robin allocation across documents bound each packet to 104 passages. The trace reports omissions from this budget. Only recognized fields, schedule rows and selected text runs enter the index. Long passages are shortened for ranking. Use the linked originals for full context.
3. A [Web Worker](../agent/worker.ts) checks SHA-256 for the vocabulary, model and WebAssembly binary. The [ranker](../agent/ranker.ts) tokenizes real question–passage pairs and executes an INT8 BERT cross-encoder using ONNX Runtime Web. Only the weights and runtime are retained for reuse between requests. Model loading, timeouts and inference failures have visible manual paths.
4. The [investigation loop](../agent/investigate.ts) takes a new observation before choosing the next search. At Quarry, the selected broker line drives a location lookup. The chosen row then provides context for checking the application. A question can start with any indexed passage and search a different file for related evidence. Deterministic constraints route explicit field questions, check topic and location matches and suppress weak hits. Raw scores rank candidates. They have no interpretation as probabilities.
5. The [desk](../desk/AgentReview.tsx) renders an extractive brief. It can repeat a source, normalize a date or label a computed total. It cannot invent a new amount. Open **How the agent worked** for tool inputs, raw rankings, model identity and a downloadable run. Each new file or question makes a fresh inference. The public desk sends no model requests to a provider. Uploaded synthetic mail is still processed and stored by the demo server.
6. The reviewer keeps source IDs or explicitly includes excerpts when handing off a complete file. The [workflow](../server/workflow.ts) checks ownership, stage, revision, packet digest, model identity, step lengths and selected IDs. The server resolves the evidence from its own material. A changed packet removes saved excerpts from the current view. Earlier revisions retain them. The application can be used manually if the reader is unavailable.

The user controls the browser. Its scores and reported timing are observations, not attestations. Even a fabricated score can only surface evidence that exists in the packet. A malicious passage can still attract attention. Read the original. Only separate checks and recorded human approvals can change the case.

## What we measured

Run `npm ci` followed by `npm run study:reader`. The [harness](../tools/reader-study.ts) uses the same model bytes and CPU runtime as the public desk. It writes `work/evidence-agent/study.json` and twelve generated raw emails. Run `npm run check` to build the complete offline lab at `work/replay/index.html`. The **AI evidence** tab can filter misses and show the actual citation IDs.

| Group | Initial retrieval | Current retrieval | Passing condition |
|---|---:|---:|---|
| Six starting cases | 4/6 | 6/6 | Every required source appears in the draft |
| Targeted questions | 18/20 | 20/20 | The first passage matches one of the specified source IDs |
| Missing information | 7/8 | 8/8 | No passage is offered |
| Changed raw email | 12/12 | 12/12 | Locate the changed line, correct worksheet cell and application. Check both values |
| Additional prompts on three layouts | — | 24/24 | First source matches or the unsupported question returns no match |

These are synthetic regression checks. The first 46 guided development. The final 24 repeat eight new prompts across three layouts that had already exercised the document parser. They include the same business questions and similar documents. They are not independent customer submissions. Success on top citations does not establish that every secondary result is relevant or that the entire review is correct.

### What went wrong

The [first measured run](../tests/fixtures/reader-first.json) missed an open claim in a cover note, showed one site when the total mattered, confused a broker with a signatory and an industry with a company name, and offered a construction detail when the roof age was absent. We changed the search focus, aggregate selection, field descriptions and evidence requirements. A close address match alone is insufficient for a roof question. New wording can still defeat these checks.

The other [agent tests](../tests/evidence-agent.test.ts) include a changed checkpoint, interrupted inference, a stale run, invented source IDs, an altered audit chain, a missing topic and an approval withdrawn after a new broker message. See [the broader evaluation](evaluation.md) for unresolved workflow limitations and the separate historical language study.

## What the Activity counts mean

**Local AI runs** counts completed MiniLM briefs and searches shown in this tab and workspace. Cancelled runs are discarded, and failures are shown separately. Reloading a case can make another inference. The local counters keep no passage text or queries. The observation export includes aggregate local counts, comparisons and inference time. **External reader attempts** counts case messages that triggered the optional server reader. It does not measure tokens or the provider bill.

## Where the work happens

No model subscription, paid inference endpoint or browser extension is required. Model and runtime assets add roughly 21 MB compressed on a cold visit. Device performance, hosting, transfer, storage and review time still have a cost. Evaluate them in the [month-one pilot](pilot.md). A separate private server-side instruction reader is disabled in this release.

The raw checkpoint, hashes, licenses and origin are in [weights](../weights/README.md). The app never loads test answer files. The evaluation lab is a separate report. Authorizations, outbox delivery and the policy system are fictional. Never use real applications or personal data in this demo.

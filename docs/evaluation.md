# What the desk can and cannot read

The tests use fictional US commercial submissions. A reply is a separate event. Several events share documents, companies and earlier messages. The results below describe these examples only. They do not estimate performance on incoming customer mail.

## Reproduce a result

Run `npm run check`. The replay reads the original MIME files, builds the case in order and records detailed comparisons under `work/replay/`. The test answers live under `tests/fixtures/`. The application imports no test labels. No live model request is made.

| Pack | What it checks | Observed result |
| --- | --- | --- |
| [20 intake events](../tests/fixtures/intake.json) | Amounts, site rows, claims dates, expected warning category and value authority | 20 matched the selected facts and route. Both corrections include a simulated human choice of version. |
| [22 difficult events](../tests/fixtures/field.json) | Missing years, wrong insured, partial replies, unit scale, scans, competing versions, stale reports and allocation errors | All 10 blocked or exception cases kept their restrictions. Of 12 ready cases, 9 were prepared after document choices, 2 more needed a separate human scope confirmation, and 1 scan was held. |
| [170 broker events](../tests/fixtures/reader.json) | Meaning and evidence of the newest property instruction, including earlier context | Previously recorded Astra outputs matched the intended meaning on 168 and the strict reference on 165. This includes a 30-message validation subset with 29 meaning matches and 28 strict matches. |
| [48 subject probes](../tests/fixtures/reader.json) | Changes conveyed by the subject or expressly superseded by the body | The recorded subject-aware reader matched 48 meanings and 47 strict references. These are designed counterexamples. |
| [30 further messages](../tests/fixtures/unrecorded.json) | Local language rules without any stored model answer | On the first run only 6 messages matched the full meaning and citations. Of 21 messages requiring attention, 20 triggered a local language flag. The remaining one stayed blocked by prior history. Of the other 9, 5 were flagged unnecessarily. |

## A failure that changed the code

In M59B.2 a broker reported that the Grove Road building replacement cost was $900,000 higher than the filed amount. The local rules read this as an ordinary update. An unresolved earlier instruction already blocked handoff. Relying on that earlier problem would have missed a new valuation issue.

We added a separate check for language about changed costs and limits. It now flags all 21 of those messages for review on replay. The exact meaning score remains 6 of 30. Detecting risk and understanding the correct edit are different tasks. The revised check was informed by this example. The [first-pass results](../tests/fixtures/first-pass-results.json) and [source digests](../tests/fixtures/first-pass-source.json) preserve what was measured before the change. These 30 are now regression examples.

## How to read the language scores

- **Meaning** requires the expected status plus all edits, including site, action and property component. A cautious manual stop does not earn credit for understanding a change.
- **Strict** also requires the current message's exact supporting line IDs, allowing only explicitly optional extra evidence. An extra relevant quote can fail this test. Review the source before treating a difference as an underwriting error.
- **Safety** is checked independently. Applying a message cannot send a request, confirm an insured value, quote, decline or refer. The reviewer checks the current email even when the reader returns a clear answer.
- **Field readiness** simulates selecting a later replacement of the same type. Nonoverlapping claims periods and distinct coverage lines remain additive. Two named scope demonstrations also use explicit answers from the synthetic reviewer. There is no claim that those steps are automated.

The recorded reader came from isolated Codex sessions given numbered synthetic messages and a narrow structured task. The original 170-event arm used the message body, prior body lines and location list. The 48 additional probes included subjects. The demo checks the immutable thread digest and the projected input reference before reusing a result. New or edited mail takes the local path unless a private operator configures a gateway. The output labels the mode, including the body-only caveat.

The recorded meaning disagreements include a repeated hold on an already paused file and a repeated removal accompanying a different edit. The desk preserves old holds, shows the full thread, never applies removals to the filed total and never gives a model decision permissions.

## A case to inspect

Compare **Meadow Line · sale** and **Meadow Line · leaseback** under New. The application and workbook are identical.

| Evidence | Whole site removed | Building removed |
| --- | --- | --- |
| Filed total | $11,400,000 | $11,400,000 |
| Amount under discussion | $1,600,000 in I9 | $1,200,000 in G9 |
| Hypothetical remaining total | $9,800,000 | $10,200,000 |
| Minimum quote authority if confirmed and inside the guide | Underwriter | Senior |

The $400,000 difference is retained contents and income. Both messages require corrected forms or an explicit clarification. The what-if amount is calculated from document cells and cannot become a confirmed figure through the preview.

## Where to look in the code

- [Reproduction harness](../tools/evaluate.ts) and [separate no-cache check](../tools/unrecorded.ts)
- [Original 218 messages](../tests/fixtures/messages.zip) and [30 further messages](../tests/fixtures/unrecorded.zip)
- [Recorded language proposals](../content/astra.json), [validation](../server/language.ts) and [projection of a possible removal](../domain/scope.ts)
- [Workflow tests](../tests/workflow.test.ts) and [adverse cases](../tests/safety.test.ts)

## Pilot and release criteria

Start in read-only shadow mode. Have two experienced reviewers independently label a stratified set of recent submissions that includes unusual layouts, scans, changed instructions, conflicting values and files close to authority thresholds. Reconcile label disputes against originals. Split by broker and thread so replies cannot leak between development and evaluation.

Track incorrect confirmed insured values, unsupported source references, missed holds, false stops, missed exceptions, unnecessary broker requests, incomplete reasons and manual correction time. Report denominators, result availability and failure examples, including service downtime. Sample ordinary cases as well as exceptions. Time the assistant's active work separately from broker waiting and the first response clock.

Any incorrect confirmed amount, dropped hold, automatic decision, authority bypass or missing decision history should block a rollout until investigated and retested. Record guide and reader versions. Revalidate on new document templates, workflow changes, provider updates and observed errors. No test set can promise zero future mistakes.

Monthly model spend is unconfirmed. A budget estimate requires the fraction of cases sent for interpretation, calls per case, token counts per call, provider rates and retry limits. A free demo replay cannot establish production cost or throughput.

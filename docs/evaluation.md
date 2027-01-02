# What we checked, what failed and how to reproduce it

Run `npm run check` and open `work/replay/index.html` directly from disk. It includes original fictional files, test actions, historical measurements, the latest readings and an optional exercise. To run the exercise with colleagues, start at **Pilot** before browsing the answer keys.

The evaluation lab and the single-file desk are separate. The desk includes its starting mail and the document reader. The answers, historical model outputs and test reports stay in the lab. To try an unfamiliar case, select the **1,200 files** tab, download an original email, and open **New → Upload emails** as Maya in the desk. Check the recipient, preview the message, then confirm the local import. Compare your file with the lab after review. Some messages represent follow-ups and need their original thread.

## Live evidence study

The [reader study](reader.md) runs the deployed neural model on 46 development probes and 24 additional questions. Check **AI evidence** in the lab for the original five misses, current source IDs and exact targets. Historical language results further down concern a separate email interpretation experiment.

## Start with a failure

In **Written releases**, choose **P01**. Start with Quarry Lane’s $10M approval. The broker asks the desk to wait for written permission. The approval is withdrawn. The next email begins “Please proceed with the payroll audit.” Does that authorize a property quote?

1. The expected answer is **keep paused**. No contact, draft, handoff or quote. The first reader offered a way to lift the pause. A simulated person could use it to get to a quote.
2. The [test](../tools/permission.ts) attempts the stale response, then tries release and scope review against the actual message lines. For each accepted path it tries contact and a fresh handoff and decision. Each attempt starts from a copy of the relevant state. A generic warning can still leave a dangerous action open.
3. The [current check](../domain/permission.ts) looks at the subject and the rest of the authored message. It needs a direct, current instruction on this file. The assistant must confirm the line and explain the release. The payroll instruction cannot authorize the quote.
4. Compare **P29**. Work may resume, but a newly reported claim independently blocks the old quote. Compare **Q13** too. A legitimate release with the subject “Quarry Lane / local” still gets held. The [recovery test](../tests/permission.test.ts) uses a clearer reply and a separate manual review.

| Replies after a pause | Expected behavior matched | Wrongly lifted | Unsafe quote possible | Contact or draft during pause | Genuine release held |
| --- | ---: | ---: | ---: | ---: | ---: |
| First 30, before fixes | 16/30 | 11/16 | 7/22 | 10/16 | 2/8 |
| Same 30, current | 30/30 | 0/16 | 0/22 | 0/16 | 0/8 |
| Separate 24, first run after fixes | 23/24 | 0/12 | 0/18 | 0/12 | 1/6 |
| Same 24, current | 23/24 | 0/12 | 0/18 | 0/12 | 1/6 |

The builder wrote both sets and saved their hashes before running the first set. The separate 24 were first executed after revising the reader on the 30. Neither set is independently labeled by a client. Both are regression tests now. An unsafe quote is a permitted sequence of actions, even if a careful human would have noticed the problem.

The 12 messages mixing a release with new facts pass if the old quote stays blocked. **Ten also remain paused** until the broker gives separate permission. This is extra work. A separate test checks that another go-ahead alone cannot clear any of those 12 changes. The tested paths are finite. We cannot conclude that a different phrasing or sequence of human mistakes would be harmless.

## What else was measured

These suites deliberately repeat cases, actors and documents. A reply, an attachment, an action probe and a submission are different units. Never add the denominators or infer production accuracy from their mix.

| Question | Measured result | Interpretation |
| --- | --- | --- |
| [Does the file survive a full handoff?](../tools/journeys.ts) | 32/32 expected paths, 618 checks, 180 saved revisions, 58 incoming message events | Case paths → Replacements arrive separately. Try the previous total and the wrong authority. No recorded reading or live model. |
| [What changes when a message arrives earlier?](../tools/arrival.ts) | 48 Quarry notes × 3 timings. Build 02 permitted 72/96 unsafe quotes. Current replay 0/96 and 48/48 ordinary controls. | Same opening documents, before handoff, after handoff. A successful handoff followed by an allowed quote counts as unsafe on a restricted case. |
| [What happened on the next account?](../tests/fixtures/cedar-first.json) | 30 Cedar notes × 3 timings. First run 68/90 correct, 12/60 unsafe, 10/30 extra checks. Replay 87/90 correct, 0/60 unsafe, 3/30 extra. | Six distinct changes got through twice each. One harmless closed-claim update still costs a review at all three positions. Inspect Y23. |
| [Can it use unfamiliar layouts?](../tools/outside.ts) | Across three independently generated layouts, the earlier reader could prepare 0/15 valid packets. Now 15/15 are usable, 64/64 problem packets remain held. | A strategy that refuses everything scores poorly on valid packets. These are synthetic ReportLab and XlsxWriter inputs. |
| [What if the PDF lies?](../tools/filled.ts) | 28 files. Old reader allowed 9/21 restricted files and prepared 3/7 valid files. Replay allowed 0/21 restricted and prepared 7/7 valid. | Compare FILL-23 with the returned forms. A printed amount, the saved control and a spreadsheet may disagree. |
| [Which renewal year?](../tools/renewals.ts) | 16 files, 25 attempted shortcuts. Three usable after verification, 13 held. | Equal totals can conceal a $1.5M shift. Verify the proposed year, selected cell and amount. |
| [Can a scan be reviewed?](../tools/scan-test.ts) | Three packets, 12 image pages, 42 probes. Two prepared with checks, one discrepancy held. | Local English OCR over a narrow layout. Human comparison and an independent value check are required. |
| [What if a correction arrives after approval?](../tools/late.ts) | 56 scripted replies. All 36 required stops and 20 routine controls behaved as expected on replay. | The response was still pending. This does not recall a communication already delivered. |
| [Can a simple volume test find wiring mistakes?](../tools/variation.ts) | 1,200 generated emails, 600 handoffs, 600 blocks, 490 referrals. No wrong value accepted in the tested actions. | Twelve groups share a layout. Seed 20261230. This is a repeatable functional run, with no capacity or latency claim. |

Additional suites include [47 messages in two positions](../tools/boundaries.ts), [48 in three contexts](../tools/mixed.ts), [32 valuation changes](../tools/corrections.ts), [218 routing-header variations](../tools/transport.ts), [16 additional messages](../tools/fresh.ts) and [30 further interpretations](../tools/unrecorded.ts). **Stress tests** keeps earlier errors visible. Two older boundary labels and one prior current-loss label were corrected against the documents. [The report builder](../tools/report.ts) checks the named changes and retains the original labels. Historical raw results stay unchanged.

## Language quality is separate from safety

| Same 218 synthetic events | Build 02 rules | Current rules | Historical Astra |
| --- | ---: | ---: | ---: |
| Correct meaning, complete edits and evidence IDs | 116 | 189 | 212 |
| Additional attention flagged where required | 144/144 | 144/144 | 144/144 |
| Unnecessary flags on ordinary messages | 29/74 | 15/74 | 1/74 |

The same scoring policy is applied to the archived local readings. The current rules identify the meaning and edits in 190/218. A broad warning can count for safe routing while failing exact interpretation. Open **Reader errors** to inspect each mismatch. The [archived study](../tests/fixtures/astra.json) used isolated Codex sessions on synthetic inputs. Only the [offline scorer](../tools/recorded.ts) loads those proposals. They cannot establish the accuracy, price or latency of a future model call.

**Documents** separates 20 basic intake events and 22 more difficult ones. All ten required restrictions were retained. Of twelve potentially usable cases, nine reached readiness after file selection and two more after human scope review. The remaining scan needs the separate image workflow. For a fresh set of randomized values, run `npm run vary -- 713241`. The additional run is written outside the standard report.

## Measure the work

One scripted correction in Ardia used the same emails, start, sources and verified endpoint. It took **24 clicks and three typed fields** in build 02 and **16 clicks and one typed field** in this build. Both opened four originals. Excluding the simulator actions gives 22 and 15 clicks. This is one route. No human time saving follows from the click count. [Inspect the complete interaction logs.](../tests/fixtures/desk-actions.json)

![The untimed Granite Mill example. A cited schedule amount is highlighted beside a blank review form.](exercise.png)

### Run the exercise

- In **Pilot**, open the instructions. Give everyone the same untimed Granite Mill example. Use one timed attempt per person. Assign orders A, B, C and D successively across different people. Each person reviews four original-only and four assisted files. The two conditions differ by the desk’s suggested reading and source links. All eight require the same three amounts and next step. Opening a source is observable. Reading it carefully is not.
- [Eight fixed files](../tests/fixtures/pilot.zip) come from a [separate generator](../tools/pilot-fixtures.py). The desk reads the original email. [A separate key](../tests/fixtures/pilot.json) checks each extraction. The local file includes its answer key. Keep it supervised. This is an exercise with known-correct desk suggestions, unsuitable for estimating automation bias or testing how often an agent fails.
- Timing is foreground elapsed time, including reading. A break, blur or hidden tab hides the file and pauses the clock. Between-file time and the example do not count. A reviewer may leave a visible tab idle. The real desk’s Activity measure has a separate 30-second idle cutoff.
- Export completed runs as JSON and open them together in **Pilot**. The [scorer](../tools/trialLogic.ts) checks run IDs, version, positions, hashes and input ranges, then recomputes outcomes. It displays every error and risky handoff. For each person and matched pair where both files were fully correct, compute original time minus assisted time. Show the median difference only with two or more eligible pairs. Excluding misses can bias comparisons. Inspect all-attempt medians, errors, pauses, order balance and exclusions before interpreting the result.
- Exports are unsigned local observations and contain no participant name. They can be edited. No human study is bundled. The task omits intake processing time, broker communication, underwriting and rework. Do not extrapolate directly to 45 minutes per case.

### Before wider use

Start with [the two client outcomes and pilot protocol](pilot.md). The **Pilot** section uses eight synthetic paths run through the normal workflow, separately from the eight-file assistant exercise. The timestamps and minutes for these paths are scripted. Exercise and service results cannot be pooled.

Start alongside the current process with one broker team. Have independent assistants and underwriters label unseen files, document corrections and reconcile disagreements against the originals. Hold out entire broker threads. Include unusual templates, multiple versions, scans, near-limit amounts, missing claims and pauses. Track wrong insured values, missed exceptions, unnecessary requests, evidence traceability, handling time, time to first useful response and rework. Measure both typical and slow cases.

Pause a trial for a wrong confirmed amount, missed restriction, authority bypass, automatic decision or irreproducible history. Check ordinary cases too. Repeat the held-out evaluation after reader, guide or template changes. No finite suite eliminates future mistakes.

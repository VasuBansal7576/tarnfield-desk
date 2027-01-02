# What we would measure in month one

Dana asked for two outcomes. Brokers should hear back the same day on complete submissions. Underwriters should spend their time on business Tarnfield wants to write. The original average of three working days mixes case types and has no agreed stopping event. Establish a comparable baseline before claiming improvement.

## What counts as an answer?

Suppose the application, spreadsheet and recent five-year claims history arrive on Wednesday. At 3 pm James decides to prepare a quote. On Thursday morning he approves the message to the broker. **That file missed Wednesday.** A policy-system entry, a handoff, an internal referral or an automated receipt cannot tell the broker whether to expect terms.

For the demo, use a conservative definition. Count the first separately approved, broker-facing answer confirming quote preparation or declining. A quote-intent message promises no price and binds no coverage. In production use the outbound system's delivery acceptance timestamp and track later bounces. The demo records approval in a simulated outbox.

- **Same-day share** equals complete arrivals answered on the same Eastern calendar date divided by all complete arrivals in the period. Include declines, guide exceptions, open cases and later changes. Separate open today, overdue with no reply and replied late. Freeze each day after midnight. Report partial days separately in a month-end comparison.
- **Complete at intake** means the very first review of the received packet has no unresolved evidence or permission checks, a reconciled value and a known authority route. This is a software classification. Independently review a sample of arrivals the desk deemed incomplete, including scans and unreadable forms. Report false exclusions and recalculate the pilot against a human-labeled denominator. A team cannot improve the result by flagging more arrivals as incomplete.
- **Clear later** covers files initially held that become ready with later evidence or manual review. Start a separate clock at the arrival of the message on file when the checks first clear, including when the assistant only confirms it the next day. The demo assumes that message supplied the last required evidence. If a follow-up was incidental or several messages arrived before review, use the actual last required document in the field study.
- **Corrections and pauses** never restart the first clock. If authority or permission has changed, withdraw the handoff and block any unsafe answer. Show affected cases and examine why the deadline was missed. Keep legally required and broker-requested holds separate for analysis.
- **Incomplete** files have their own time to first specific request, outstanding items and time waiting for the broker. A reminder cannot create a second interval for the same outstanding request. Record the actual mailbox receipt time in production, including any intake backlog.
- We use Eastern dates even for late evenings and weekends. The client supplied no office calendar, holidays or cut-off. Test those slices separately before agreeing on a service standard. Two weekdays for reminders is a demonstration setting.

## Where does underwriting time go?

Start with active reviewer time on guide-fit, verified files divided by all observed underwriter, senior and chief review time. Keep exceptions, manual checks and unknown time visible. Attribute each visit to the version on screen then. A later change cannot relabel the work already done. A $30M retail risk can fit the guide and need senior authority. A $6.35M risk outside the guide still requires a human referral. A mandatory review is useful work even when it does not enter the numerator.

Use the guide as a provisional indicator. An assigned senior should label which risks Tarnfield wants based on the sources before seeing the recommendation or outcome. Keep both the original rating and a second adjudication of disagreements. A quote or decline alone cannot tell us whether the broker brought a target risk.

1. In the desk, open **Activity → Your intake → Export measurements** after processing new cases. Keep associated audit packs so the reviewer can read the evidence at the right revision. Starting examples are excluded from the two main outcomes. Activity on them remains in the handling-time table.
2. Open **Pilot** in the offline evaluation lab. Load the JSON. Use **Check whether the team actually wanted these risks**. One rating covers all reviews of the same evidence on a file. Rate new evidence separately. The current guide label stays hidden on that row until a rating is entered.
3. With partial labels, show a range. The lower bound counts only minutes confirmed as desired. The upper bound includes every unrated minute. Both divide by all recorded minutes. At full coverage the bounds coincide. Compare the guide and independent labels. Save the review and reopen it against the same observation.
4. The demo stores only activity in this browser tab, stops after 30 seconds idle and misses work done elsewhere. A second tab may inherit an initial copy of session storage. Never add exports from several tabs. Use independently observed time in a supervised rollout and reconcile it against actual schedules. The JSON is editable. Internal checks detect inconsistencies and cannot authenticate the sender.

## An eight-case check anyone can reproduce

**Activity → Worked example** uses [real workflow actions](../tools/service-example.ts) on synthetic files with invented times. The ledger is rebuilt from the emails during preparation. The timestamps here describe how the calculation works.

| Case | What the demonstration tests |
| --- | --- |
| Cedar & Finch | Complete and answered that day for an ordinary quote. |
| Hawthorn | Complete, referred for $30M and answered that day. The amount alone does not change guide fit. |
| Silverline | A guide exception still qualifies for service. The internal decline happened Wednesday and the answer went out Thursday. |
| Quarry Lane | The next message changes a value. A request alone leaves the original case overdue. |
| Lakeview | Missing information. A same-day request is first contact only. |
| Westbrook | The updated claims report starts a separate, later clock. |
| Meadow Line | Unresolved instructions require manual review. Include those minutes. |
| Mallow | The authorized decision still awaits a broker message today. |

Two of five complete arrivals have same-day replies as of the scripted snapshot. One is still due today. Forty-two of 56 scripted underwriting minutes fall within the demo guide. These are arithmetic checks. No human or production result is claimed.

## A supervised comparison

Use one broker team for a month. First run read-only alongside the current process to identify errors. After approval, assign comparable arrivals to a control and a supervised desk workflow, preserving one actual decision and one outbound path per case. Keep each entire broker thread in one group. Balance coverage, arrival time, guide status, authority and case complexity. Use the same timestamp rules and independent labels in both groups. Compare daily counts, shares, median and slow-case times. Break out exceptions and corrections. Review imbalances and missing observations before interpreting differences.

Track all guide-fit declines, approvals that never reached brokers, excessive information requests, missed exceptions, stale valuations, underwriter returns and the age of the oldest exception. Inspect quote opportunities and eventual binding separately. A faster decline desk could otherwise look successful. Pause for an incorrect insured value reaching a decision, a missing mandatory referral, unauthorized contact or a decision that cannot be reconstructed. Keep human control of all decisions and broker contact.

Measure assistant effort and expenses alongside the primary outcomes. The current volume and 45-minute average imply roughly 900 assistant hours each month. Ten minutes saved per file would release 200 hours if volume and quality held. This is an illustration of capacity. No customer budget was provided. Record actual hosting, operations, storage and any model invoice. Divide total running cost by volume. Compare equivalent monthly volumes before linking gains to money. The local desk uses no paid model calls.

## Reproduce

`npm run check` runs the [service tests](../tests/service.test.ts), [pilot checks](../tests/pilot-measures.test.ts) and the original document and workflow regressions. `work/replay/service.json` contains the eight case summaries and a per-revision record of scripted activity. In the [scorer](../tools/pilotMeasures.ts) the reported totals are recalculated from individual case rows. Older Build 03 observations can show handling time only.

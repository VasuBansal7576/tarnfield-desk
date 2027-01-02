# Tarnfield · Commercial underwriting desk

[Open the live desk](https://tarnfield-desk.zippy17.chatgpt.site/?case=TF-1040) · [Check the AI](docs/reader.md) · [Run locally](#run-locally) · [Test both client goals](#test-both-client-goals) · [Try a case](#the-first-case) · [What the agents do](docs/implementation.md) · [Evidence and known failures](docs/evaluation.md) · [Assumptions](#what-we-know-and-what-we-assumed)

A broker corrects a warehouse value by **$500,000** just as an underwriter is about to quote at their $10 million limit. The change puts the case outside that person’s authority.

Tarnfield withdraws the old handoff, puts the original spreadsheet cell beside the broker’s words, and drafts a request for both revised forms. An assistant verifies the evidence. The underwriter decides what to do. A separate approval controls what would reach the broker.

## Try the evidence agent

Open [Quarry Lane Goods](https://tarnfield-desk.zippy17.chatgpt.site/?case=TF-1040) and choose **AI review**. No account or key is needed. Use fictional material only. The demo starts in the assistant’s role.

1. Ask **What is the amount for 42 Loom Way?** Open the two citations. The broker asks for $6.75M in M2.1. The spreadsheet still carries $6.25M at Locations!E7. Neither figure is silently substituted.
2. Try **Which site is built in steel?** or ask an original question. **How the agent worked** shows the actual searches, ranked candidates and a downloadable trace. The trace includes case material.
3. Open **New → Create a case** to change the instructions or insured values. The desk creates actual PDF and XLSX attachments, reads the new email and scores the new passages. No answer files are consulted.
4. Save selected excerpts as the assigned reviewer. They travel with the file. Later changes to the evidence retire that selection. For a handoff, use **Cedar & Finch** to include the AI excerpts in the human-verified decision brief.

![Quarry Lane Goods in AI review. The broker email and workbook disagree, and the application is cited separately.](docs/ai-review.png)

**What runs live.** Opening a case starts a [MiniLM cross-encoder](weights/README.md) in a dedicated browser worker. It reads English text from email and parsed attachments, ranks candidate passages and follows selected evidence across files. It drafts an **extractive brief** using source text and labeled values. It does not generate prose. The first model and runtime download is about 21 MB. Reconciliation, draft broker requests and the authority limits use code. A human signs every decision. [See the model run, test cases, failures and limitations](docs/reader.md).

![Quarry Lane Goods. The original worksheet shows $6.25M, the email says $6.75M and the conditional total crosses $10M.](docs/review.png)

## Run locally

**Build 05 · fictional data only.** If you have the complete bundle, open `Tarnfield-v5-desk.html` directly in a desktop browser. It works without installation. The file contains the desk, neural reader and weights, sample mail, PDF viewer, English OCR and a local SQLite database engine. Use a regular window with browser storage enabled. Tabs for the same file share a workspace. Moving it to a different path opens another workspace.

**From source**, use Node.js 22.13+ with npm. Initial installation may need access to the package registry. No credentials, live mailbox or paid model are needed. For the local server, run

```sh
npm ci --no-audit --no-fund
npm run local
```

Open [the local desk](http://127.0.0.1:8835/) once the server is ready. Keep the terminal open. Stop with Control-C. On macOS [Start-Tarnfield.command](Start-Tarnfield.command) runs these steps and skips installation if dependencies are present. Use `npm run local -- 8845` to change the port. The local Worker uses its own SQLite-backed D1 and R2 storage in `.wrangler/v5`.

To build the single HTML file yourself, run `npm run standalone` after installation and open `work/standalone/Tarnfield-v5-desk.html`. [How the single file works](docs/implementation.md#single-file-desk) explains the storage boundary. Changes in the browser copy and local server stay separate. Download an audit pack before moving or clearing the file.

The inbox starts with **13 cases**. Choose the name in the upper right to switch roles. **Demo guide** has shortcuts and a fresh-workspace option. Resetting starts a new workspace and leaves prior data stored. Staff access, policy administration and outbound mail are simulations. Never enter actual insurance or personal information.

## Test both client goals

Tarnfield wants complete submissions answered the same day and underwriters working on business it wants to write. The desk measures both. It keeps requests for missing documents and assistant handling time separate.

1. Open **Activity → Start Cedar & Finch** as Maya. The $8.4M application and schedule reconcile. Check the evidence and hand off to James. A practice file opened here has its own receipt timestamp.
2. Choose **In guide** as James. Approve preparation of a quote after checking the file. Reopen **Activity**. The broker is still waiting. Go back and approve the broker message. Only this action can change the numerator.
3. In **Activity → Worked example**, open **Hawthorn Industrial**. A $30M application needs a senior for the amount yet fits the guide. Compare **Silverline Goods**. A $6.35M risk needs an exception. Its decline on Wednesday reached the simulated broker on Thursday.
4. Under **Your intake**, export measurements. Open the evaluation lab’s **Pilot** section and load the JSON. Enter a lead’s independent assessment of the same evidence. Unrated work stays visible. Use the separate cost calculator for hosting and optional reader assumptions.

![Worked example showing the response rate and distribution of underwriting time, using scripted times](docs/service.png)

The worked example uses [eight scripted workflows](tools/service-example.ts) with invented dates and minutes. It cannot demonstrate a field improvement. The [pilot protocol](docs/pilot.md) explains how to compare both processes and how to detect a misleading result.

## The first case

1. **Maya Chen · TF-1040.** Open the two cited amounts at Quarry Lane Goods. The workbook lists $6.25M for 42 Loom Way at E7. Message M2.1 says $6.75M. The other site is $3.75M. The new $10.5M total is conditional. The earlier handoff has been withdrawn.
2. **Request evidence.** Check the recipient and the two questions. Record the request in the simulated outbox. Choose **Both corrected forms arrive together**. Alternatively, take the schedule first and see what happens to the promised application and reminder.
3. **Verify.** Inspect the original and revised sources. Select both replacements, try `10000000` and then enter `10500000`. Confirm the evidence and hand off. The policy system receives a draft with the verified values.
4. **James Wilson.** Inspect the brief and try the quote option. James’s $10M limit prevents approval. Choose **Refer** and explain the change. Under **Cite evidence**, attach the Loom Way comparison to your reason. A human must initiate the referral.
5. **Priya Shah.** Check the claims and values. Record a reasoned quote approval or decline. A quote approval permits preparation of terms. No premium is calculated or coverage bound. Review the broker response separately. Until that point, a new broker message can still invalidate the decision.
6. **Oscar Reed · Compliance.** Check **Policy records** and **Audit trail**. Open the actual evidence behind the decision, compare the two versions and download the archive. Extract it fully and open `case.html` locally. All evidence links are internal to the file or its folder.

![James sees a source-linked brief with $10.5M verified, a $10M limit and the human referral option.](docs/decision.png)

## Try to prove the desk wrong

| Try | What to inspect |
| --- | --- |
| **New → Linden Home Markets · conflicting PDF** | The application displays $9.62M, matching the sheet. The saved PDF field contains $8.62M. Follow the broker reply confirming the lower figure. A majority vote would have picked the wrong answer. |
| **Juniper Row Markets · TF-1049** | The total stays at $9.8M. Inspect the GL increase from $1M to $3M and the switch to wood frame. After verification the guide still requires a human referral. |
| **New → Willow Bend Stores** | The expiring and renewal schedules have equal totals. Trace $1.5M moving between sites and verify the proposed year’s cell. |
| **New → Quarry Lane Goods** | Open the three-dot menu, add the written pause, then add “Please proceed” about payroll. Contact stays blocked. Add the release for the submission and verify M4.1. |
| **New → Cobalt Harbor Parts** | Check all four scans. Annual sales are $75M. The two locations total $30M. Read M1.1 and explain why the values still apply. The next reviewer must independently check the amount. |
| **New → Sumac Kitchen Supply** | Run local text recognition on the scans. Check the images, type the requested evidence and require the separate human check. |
| **New → Create a case** | Try a $1 difference, a report issued 91 days ago or a change of construction. Generate real PDF and XLSX attachments. The same reader receives the resulting email. |
| **New → Upload emails → Preview sample batch** | Five messages can be placed, one is a duplicate and one has no reliable parent. Confirm, save the receipt and preview again. Try the original emails in the offline lab. |

![A PDF with inconsistent displayed and saved insured values](docs/desk.png)

**Daily work.** Priorities reflect the current reviewer’s actionable cases, outstanding first responses, corrections, effective dates and follow-ups. N advances through the queue. The role switcher can also open a colleague’s view in a separate tab in the same browser. A stale edit requires a refresh. The Activity view separates active time, time awaiting a broker, first contact and a decision reply. New intake precedes the thirteen historical examples within each queue group.

![Preview of the simulated inbound mailbox with an unresolved reply and a duplicate](docs/batch.png)

## What we know and what we assumed

| Source | Interpretation |
| --- | --- |
| Client brief | A US insurer writes commercial property and GL via independent brokers. One inbox, about 1,200 submissions a month, nine assistants and 14 underwriters. Three working days to first response on average. |
| Operations interview | About 45 minutes of assistant work per submission, including drafting requests. We have no breakdown of the three days. A previous tool lost trust because readers could not trace figures. Wrong insured value is the most serious error. |
| Final operations interview | Success means a same-day first response on complete cases and underwriters spending time on the business Tarnfield wants. The first qualifying email is our assumption. Dana gave no price limit or target share. |
| Confirmed rules | Ask the broker to resolve inconsistent values. Five years of claims history, issued within 90 days. Underwriter quote authority through $10M, senior through $50M, chief above. Every guide exception requires referral regardless of amount. |
| Demo appetite | Retail or wholesale trade, steel or masonry, OH, IN or PA. Any deviation is an exception. Guide TF-CP-2026.12. No automatic decline criteria. |
| Demo completeness | One current application naming the insured, term, trade and coverages, GL limit when requested, and USD property values by site with address, state and construction. Require continuous loss history across the requested lines and a recent end date. Use whole USD. Standalone GL authority is unknown and stays manual. |
| Demo workflow | An assistant verifies property files before handoff to a regular underwriter. Senior or chief authority requires a human referral. A senior may explicitly accept a guide exception within their limit. Above $50M a regular underwriter can refer directly to the chief. Reasons are required. A decline has its own broker-facing explanation. |
| Corrections and pauses | Corrections require matching selected evidence. A pause blocks outbound contact and pricing until the assistant verifies later written permission. That permission cannot settle independent document conflicts. Unsupported issues may require action outside the demo. |
| Dates and service | Document checks use December 30, 2026. For the same-day goal use receipt through the end of the Eastern calendar date, including weekends. There is no assumed after-hours cut-off. Use two Eastern weekdays for reminders. |
| Response definition | Only a separately approved decision message to the simulated broker counts. Requests are contact. Internal actions leave the clock running. All complete arrivals remain in the denominator, including open files. Cases that clear later have their own clock. |
| Underwriter focus | Use the guide at the time of review as an initial proxy. Include senior and chief time. Separate guide exceptions, manual work and unknown time. A lead can rate the evidence independently in the lab. Estimates are tab-local and pause after 30 seconds idle. |

## Verify the evidence

```sh
npm run check
npm run lint
npm run build
```

Open `work/replay/index.html` from disk. **AI evidence** compares the first run with the tuned reader and lists fresh questions separately. Use `npm run study:reader` to run only that study. **Written releases** includes a genuine approval the reader still holds. **First pass** preserves the mistakes seen before tuning. **Pilot** contains eight matched files and one practice file for a timed comparison. The [evaluation notes](docs/evaluation.md) explain the scoring, original messages and first-run evidence.

With a local desk running in another terminal, run the following in a disposable practice workspace. The tests create only synthetic local records.

```sh
npm run smoke -- http://127.0.0.1:8835
npm run coordination -- http://127.0.0.1:8835
npm run verify:audit -- work/smoke/v5/quarry-audit.zip
```

**Model use.** The default live reader runs MiniLM locally. The separate [optional server reader](docs/implementation.md#optional-private-language-reader) interprets unfamiliar email instructions in a private deployment. It is off here. The 218 historical Astra readings live in test fixtures for offline comparisons. They are excluded from both applications. The [current study](tools/reader-study.ts) runs the shipped weights on actual messages and attachments.

**Commercial test.** The reported average implies about 900 assistant hours each month. Saving ten minutes per submission would release 200 hours at unchanged volume. This is a scenario. Compare same-day answers and underwriter time on independently assessed target business against a control, with quality, rework and cost visible. The offline version uses no paid model calls. Production costs and a budget remain unknown.

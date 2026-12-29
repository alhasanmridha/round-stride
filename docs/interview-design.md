# Interview design

[Candidate guide](user-guide.md) · [System design](architecture.md) · [Release checks](roadmap.md)

Candidates should get practice explaining and testing their own solutions under time pressure. The interviewer can offer progressively stronger clues while leaving the essential reasoning and implementation to the candidate.

## Session rules

| Decision | Expected experience |
| --- | --- |
| Access | Local practice has no weekly cap. Hosted registration with Google only. One weekly interview per account, shared across durations and devices. |
| Assignment | One problem from a fixed pool of ten. Five are for 30 minutes and five harder problems are for 45 minutes. |
| Interaction | Local text interviews use ChatGPT. Voice mode supports live two-way audio. Candidates can interrupt the AI and ask questions as they code. |
| Programming | Full programs in C++, Python, Java, or Kotlin using standard input and output. |
| Execution | Public examples and custom runs while coding. Hidden checks after the session. |
| Ending | Warn with five minutes left. If a candidate finishes early, ask a relevant spoken follow-up if time allows. Otherwise end early. |
| History | Store feedback, final code, problem details, language, and safe execution results. Do not offer audio or transcript playback. |

## Candidate workspace

Practice shows the current interview or setup above up to three recent interviews. The history list can load independently. A failed history request should leave setup and resume available.

On desktop, the candidate can resize the problem and test panels. On phones, the problem and editor share the same space through tabs. Changing layout or theme keeps the current editor, selected test, deadline, and audio session. The browser stores panel sizes and theme independently of the candidate’s identity.

Reports show individual coaching before technical checks. To select highlights, the frontend uses the highest assessed skill as a strength if it scores at least 7 out of 10. It suggests practicing the lowest assessed skill unless that score ties the highlighted strength. It leaves missing ratings out of both highlights. These choices only affect presentation.

## How the interviewer makes decisions

| Observation | Response |
| --- | --- |
| Candidate explains an idea and briefly pauses | Wait for them to finish. A pause can be thinking time. |
| Candidate is typing silently or waiting for a run | Let them continue. Avoid a prompt solely because no one is talking. |
| Speech and editing stop for a prolonged period | Check whether they want to talk through their approach. Cancel an unspoken check-in when work resumes. |
| Candidate asks about a change | Read the latest code snapshot. Identify the version that produced any test result. |
| Candidate struggles after a check-in | Ask a broad question, wait, then offer a more specific clue if necessary. Track clues already given. |
| Candidate finds another valid approach | Ask them to justify correctness and complexity against the constraints. Accept sound alternatives. |
| Five minutes remain | Give one spoken warning. Leave time to code, test, or explain unfinished work. |

**Example.** A candidate checks every pair of numbers and wants to improve the running time. First ask, “Where are you repeating work?” If the candidate still needs help, ask, “What could you remember about the numbers you’ve already seen?” Let the candidate decide how to store and use that information.

If the candidate finishes the original solution, a useful discussion prompt is “How would your approach change if the input were sorted?” Keep the original code intact. End the discussion when the useful questions or remaining time run out.

## Problem pool

The ten [problem definitions](../content/problems.json) and [synthetic grading cases](../content/development-cases.json) ship with the local preview. Trial interviews should confirm that difficulty comes from deeper reasoning and still leaves time to test.

| Topic | 30 minutes | 45 minutes |
| --- | --- | --- |
| Arrays | Find the indices of two values that sum to a target. | Count contiguous ranges that sum to a target. |
| Strings | Find the first character that appears once. | Find the longest substring without repeated characters. |
| Stacks | Check whether brackets are balanced. | Find the wait until a warmer day for each daily temperature. |
| Scheduling | Detect overlapping bookings. | Calculate the minimum number of rooms required. |
| Grids | Count reachable cells. | Find the shortest route when one wall can be removed. |

The service draws randomly from unseen problems for the chosen duration. Track the two pools separately. After five attempts at one duration, begin another cycle and avoid an immediate repeat. Count an assignment when the candidate sees it. Reopening a session keeps its problem.

### What a problem needs

- A stable identifier, version, duration, statement, constraints, and precise input and output rules.
- Public samples with expected results. Define whether whitespace and output order matter. If answers vary, define a checker or a deterministic tie-break.
- A reference solution with its complexity, progressive hints, common alternative approaches, a scoring guide, and optional discussion prompts.
- Private grading cases covering typical, boundary and misleading inputs. Keep production grading material outside this public repository. Supply synthetic fixtures for local work.

## Proposed feedback rubric

Use a 1–10 scale per category. For each score, identify an observation, explain its effect, and suggest one concrete practice step. Mark a category **Not assessed** if evidence is insufficient. Do not infer communication quality from one uncertain transcription.

| Category | Evidence to consider |
| --- | --- |
| Problem solving | Clarifying constraints, choosing an approach, and explaining why it works. |
| Communication | Explaining decisions, checking assumptions, and responding to questions. |
| Code quality | Organization, naming, correctness, and clarity of the final program. |
| Complexity analysis | Identifying the important operations and explaining time and space trade-offs. |
| Testing | Choosing cases deliberately, predicting output, and diagnosing failures. |

Anchor scores to the evidence. For example, a 3 can reflect a partial explanation after substantial help, a 6 a workable answer with gaps, and a 9 independent reasoning backed by examples. Calibrate these anchors on practice interviews before release.

**Automated checks and candidate behavior are separate.** Someone who finds a sound fix but runs out of time can still receive credit for their explanation. The report identifies which final program the service checked, whether the candidate ran that version, and any results that the service could not verify.

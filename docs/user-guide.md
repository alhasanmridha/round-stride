# Candidate guide

[Roundstride](../README.md) · [Interview rules](interview-design.md) · [Troubleshooting](#troubleshooting)

**Trying the local preview?** Follow the [setup guide](development.md). Choose **Open practice** on the landing page. The default preview uses a browser identity, real Docker runs and synthetic grading checks. It skips Google sign-in. Use **Prompts off** to turn on optional spoken practice prompts. Local interviews have no weekly cap. You can have one active interview at a time. Stay in the same browser profile and use the same address to keep your practice history.

## Local text interviews

1. In Practice choose **ChatGPT text** and **Continue with ChatGPT**. Allow plan usage and check the selected account. The browser remembers your last mode. Use **Independent** to practice without AI or **Live voice** if a separately billed API key is configured.
2. Select a duration and language and start. Type beside the editor. Enter sends your message and Shift+Enter adds a line. On a phone switch between **Problem & chat** and **Code & tests**.
3. The interviewer can ask a question after a quiet pause. It uses your submitted messages, current code and recent run context. OpenAI processes these requests and scores the final program. Unsent chat drafts stay in the browser. Use invented examples and avoid sensitive data.
4. If the plan or app limit is reached, keep coding and testing. Choose [Manage usage](https://chatgpt.com/settings/usage) to check limits and credit settings. Roundstride never switches to API billing on its own.
5. When a limit blocks scoring, open the report for local test results. Choose **Retry scoring** with the original account within seven days of the interview ending. Retries use the saved evidence and keep the same deadline. If disconnected, reconnect the original account in Practice.

## Before a hosted interview

For a hosted interview you will need a Google account, a browser with microphone access, headphones or speakers, and a reliable connection. A laptop or desktop gives you enough room for the problem, editor, and output. Hosted programs run on a remote service.

Choose a time when you can speak aloud. Use practice code and invented input. Keep employer code, passwords, API keys, and other personal information out of the editor and the conversation.

| Choose | What to expect | Spoken reminder |
| --- | --- | --- |
| **30 minutes** | One shorter coding problem | At minute 25 if still active |
| **45 minutes** | One harder coding problem | At minute 40 if still active |

In hosted mode both choices use **one weekly interview**. Signing in elsewhere with the same account keeps the same allowance and history. The reset is Monday at 00:00 UTC. Check the time shown on your homepage for your local reset.

## Start a hosted interview

1. Open the homepage and choose **Sign in with Google**. Use the same Google account each time to keep your reports together.
2. Check whether an interview is available. If you already have an active interview, choose **Resume interview**.
3. Select the duration and one of C++, Python, Java, or Kotlin.
4. Select **Check microphone** and speak for a few seconds. The meter shows input level and releases your microphone after the test. Live interviews request microphone access when you start. If the check fails, fix the issue before starting.
5. Select **Start interview** when you are ready. The timer and weekly attempt begin when the problem appears. Leaving voluntarily after that point uses the attempt.

## Arrange your workspace

Use the sun or moon in the header to change the theme. Roundstride opens in dark mode and remembers your choice in this browser.

Drag either divider or focus it and use the arrow keys. Double-click it or press Enter to restore the default size. Select **Test cases** to collapse the panel. **Run** opens it again. On phones, switch between **Problem** and **Code & tests**.

Select the Roundstride logo to save and return to Practice. Your timer keeps running while you are away. Use **Resume interview** to continue before the deadline.

## Work with the interviewer

Read the statement, input and output format, constraints, and examples. Ask about ambiguity before coding. Explain a possible solution, why it works, and what you expect it to cost in time and memory.

In voice mode the interviewer can hear you and receive snapshots of your program at relevant moments, such as a pause, question, or run. You can interrupt it. If you need quiet time, say so and keep working. If you get stuck, describe what you have tried. The interviewer can offer a progressively more specific hint.

## Run a complete program

Write the whole program, including input parsing and output. The input box supplies the text your program reads from standard input. Print only the requested answer to standard output. Extra prompts or debugging output can change the answer.

### Worked example

Suppose the task asks for two distinct indices whose values add up to a target. Indices start at zero. Print the smaller index first. This example has exactly one valid pair.

The first line supplies the number of values and the target. The second line supplies the values.

**Sample input**

```text
4 9
2 7 11 15
```

**Expected output**

```text
0 1
```

The values at indices 0 and 1 are 2 and 7. Their sum is 9. The answer is the pair of indices.

1. Select the example and click **Run**. Compare your program’s output with the expected answer. If compilation fails, read the first diagnostic and fix that issue before retrying.
2. Choose **Custom input**. Try the following case to test whether your program handles repeated values.

   ```text
   2 6
   3 3
   ```

3. Click **Run** again. You should see `0 1`. An output of `0 0` reuses one index. Custom runs show what your program printed, so you decide whether the answer is correct.
4. After changing code, run it again. A result belongs to the version you ran. The editor may already contain a newer version.

## Finish and review your work

Choose **Finish**. With more than 90 seconds left, you can select **Discuss a follow-up**. This freezes the original program. Explain the change in chat or aloud, then select **Finish** and **Finish and get report**. You can also go directly to the report.

With five minutes left, decide whether to finish an edit, test an edge case, or explain unfinished work. Check the editor’s save status before you choose **Finish**. At timeout, the service can grade only changes it has received.

Hidden tests run after the interview. While the report is being prepared, you can leave and return through **History**. Open an interview to see the problem, language, final source code, execution results, and scored feedback.

### Read a report

Start with your coaching and skill ratings. Scroll down to see the final checks, run history, and saved program. Open previous reports from the recent interviews on Practice or from History. Consider this illustrative entry.

> **Testing · 6/10**
>
> You caught the duplicate-value bug after a hint. Next time, try two equal values before coding and explain why the indices must differ.

The AI report covers problem solving, communication, code quality, complexity analysis, and testing. Hidden checks measure program behavior. The independent practice report uses only recorded run activity to estimate testing. Other categories remain unassessed without AI evaluation. “Not assessed” means there was too little evidence to assign a rating. An unavailable check does not mean your solution failed.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| Google sign-in returns to the homepage without your history | Check which Google account you selected. Sign in again with the account used for the interview. |
| The microphone check fails | Allow microphone access for the site, select the intended input device, and retry the check. Setup failures should leave the attempt available. |
| You cannot hear the interviewer | Check your audio output and connection. Reconnect to the active interview if prompted. |
| The tab closes or the connection drops | Sign in again and choose **Resume interview**. This restores the latest saved draft and keeps the original deadline. |
| A second tab finds an active session | Continue in one tab. Taking over in the new tab transfers control of the existing interview. |
| A sample fails despite the right algorithm | Check the specified input order, index convention, output formatting, and extra printed text. |
| A run times out or the runner is unavailable | Check loops and input handling for a timeout. A service outage is a separate result. Keep coding and retry when the service recovers. |
| The report is still pending | Reopen the same entry in **History** later. Starting another interview is unnecessary. |
| Your weekly interview is unavailable | Check for a resumable session and the next reset time. Automatic credits for service outages are pending. |

## Your data

Account history includes the final program and report. It excludes audio recordings and full conversation transcripts. Voice, code snapshots, and program input are processed during the interview by the app and its service providers. Live mode keeps short excerpts of recent turns for context and scoring. They are removed from the application database when scoring completes, with a one-day cleanup after the interview for stalled jobs. Local text mode clears recent messages when the interview ends. For plan-limited reports, temporary scoring notes are kept locally until scoring succeeds or the seven-day window closes. If the app was off at expiry, cleanup runs on restart. Provider retention terms must be confirmed before launch.

If you report a problem, use a small invented example. Remove personal details, private links, code you cannot share, and screenshots of real reports. See [how to contribute safely](../CONTRIBUTING.md).

# Roundstride

Practice a coding interview by talking through a problem, writing a complete program, and testing it while an AI interviewer follows your reasoning. Afterward, review the final code alongside a scored report.

![Roundstride interview in progress with the Balanced brackets problem, a Python stack solution and a passing sample run](docs/screenshots/interview.png)

In this local practice interview, the Python solution passed both samples. A custom test with a lone closing bracket returned `NO`, as expected.

<details>
<summary>View the interview report and final code</summary>

Local mode scores testing based on recorded runs. The final program passed all three synthetic checks.

![Balanced brackets report showing a testing score of 7 out of 10, three passing final checks, run history and the saved Python program](docs/screenshots/report.png)

</details>

**Runnable local preview.** A Rust service hosts the React app, stores interviews in PostgreSQL, and runs programs in disposable Docker containers. Local practice uses a browser identity, optional spoken prompts and synthetic checks. Live AI, Google sign-in and hosted execution need separate configuration and staging tests.

## Run locally

See [development setup](docs/development.md) for prerequisites, first-time installation and provider options. Once the dependencies and images are present, run these commands from the repository root.

```sh
docker compose up -d --pull never --wait db
npm --offline --prefix web run build
PREP_MODE=local LIVE_VOICE=false DATABASE_URL=postgres://prep:prep@127.0.0.1:55432/prep cargo run --locked --offline
```

Open [Roundstride on localhost](http://127.0.0.1:8080/). Use only trusted practice programs in local mode. Keep the development server and Docker daemon private.

## Start here

| If you want to… | Read |
| --- | --- |
| Start, resume and review an interview | [Candidate guide](docs/user-guide.md) |
| Understand the interview rules and feedback | [Interview design](docs/interview-design.md) |
| See how the browser, Rust service, and providers fit together | [System design](docs/architecture.md) |
| Review storage, privacy, and recovery | [Data model](docs/data-model.md) |
| Follow an interview through HTTP and live events | [API contracts](docs/api.md) |
| Find the next milestone and its acceptance checks | [Technical roadmap](docs/roadmap.md) |
| Propose an improvement | [Contributing](CONTRIBUTING.md) |

## The first release

1. Sign in with Google and choose **30 or 45 minutes**. Each account gets one interview per week. The longer interview draws from a harder set of problems.
2. Discuss one problem with the AI interviewer over live voice. You can interrupt, ask clarifying questions, or think quietly while coding.
3. Write a complete program in **C++, Python, Java, or Kotlin**. Run examples and custom input using standard input and output.
4. Explain your reasoning and discuss any follow-up aloud. The app runs hidden checks after the interview and saves a private report with your final program.

The backend uses **Rust, Axum, Tokio and SQLx**. The browser uses React, TypeScript and CodeMirror. See the [verification notes](docs/development.md#verification) for the differences between local checks and public release requirements.

## Working in public

Keep design decisions, public examples, and synthetic test fixtures in this repository. Keep production credentials, private grading cases, and real interview data outside it. Update the relevant guide in the same change as the behavior it describes.

## License

Roundstride is licensed under the [GNU General Public License, version 3 only](LICENSE) (`GPL-3.0-only`).

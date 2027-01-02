# Roundstride

Practice a coding interview by talking through a problem, writing a complete program, and testing it while an AI interviewer follows your reasoning. Afterward, review the final code alongside a scored report.

![Roundstride interview in progress with the Balanced brackets problem, a Python stack solution and a passing sample run](docs/screenshots/interview.png)

In this local practice interview, the Python solution passed both samples. A custom test with a lone closing bracket returned `NO`, as expected.

<details>
<summary>View the interview report and final code</summary>

Local mode scores testing based on recorded runs. The final program passed all three synthetic checks.

![Balanced brackets report showing a testing score of 7 out of 10, three passing final checks, run history and the saved Python program](docs/screenshots/report.png)

</details>

**Kotlin and Spring Boot** serve the React app, manage interviews in PostgreSQL and run grading jobs. The local preview uses the Python runner in disposable containers and synthetic checks. The private beta configuration adds Spring Authorization Server, email or Google login, OpenAI voice and evaluation, and a private Judge0 CE installation. See the [AWS deployment guide](infra/README.md) for the remaining staging checks.

## Run locally

Install OpenJDK 21, Node 22.20 with npm, Python 3, Make and Docker with Compose v2. From the repository root run

```sh
make setup
make run
```

Open [Roundstride on localhost](http://127.0.0.1:8080/) and select **Open practice**. Local practice uses a new database on port 55433. Keep the app and Docker private and use trusted programs only. See [development setup](docs/development.md) for testing and configuration.

## Start here

| If you want to… | Read |
| --- | --- |
| Start, resume and review an interview | [Candidate guide](docs/user-guide.md) |
| Understand the interview rules and feedback | [Interview design](docs/interview-design.md) |
| See how the browser, Kotlin service and providers fit together | [System design](docs/architecture.md) |
| Review storage, privacy, and recovery | [Data model](docs/data-model.md) |
| Follow an interview through HTTP and live events | [API contracts](docs/api.md) |
| Find the next milestone and its acceptance checks | [Technical roadmap](docs/roadmap.md) |
| Propose an improvement | [Contributing](CONTRIBUTING.md) |

## The first release

1. Use your approved email address with Google or a verified password and choose **30 or 45 minutes**. Each account gets one interview per week. The longer interview draws from a harder set of problems.
2. Discuss one problem with the AI interviewer over live voice. You can interrupt, ask clarifying questions, or think quietly while coding.
3. Write a complete program in **C++, Python, Java, or Kotlin**. Run examples and custom input using standard input and output.
4. Explain your reasoning and discuss any follow-up aloud. The app runs hidden checks after the interview and saves a private report with your final program.

The [Kotlin backend](backend/src/main/kotlin/roundstride) packages React, TypeScript and CodeMirror into one executable JAR. Run `make integration` to verify the complete local workflow. Legacy Rust sources remain available for comparison until the [staging checks](docs/roadmap.md) pass. They are outside the build and deployment.

## Working in public

Keep design decisions, public examples, and synthetic test fixtures in this repository. Keep production credentials, private grading cases, and real interview data outside it. Update the relevant guide in the same change as the behavior it describes.

## License

Roundstride is licensed under the [GNU General Public License, version 3 only](LICENSE) (`GPL-3.0-only`).

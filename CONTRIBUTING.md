# Contributing to Better Prep

Use the [development guide](docs/development.md) to run the local preview, exercise the API and test the microphone flow. Start with synthetic data. Include the relevant test results and note which providers you actually used.

## Suggest a change

1. Read the [interview rules](docs/interview-design.md) and find the milestone your change affects.
2. Explain what a candidate or contributor is trying to do. Give a small example with invented data, the expected result, and a way to check it.
3. Keep a proposed change focused. Update related guides, diagrams, and API or database notes together. Distinguish planned behavior from features released to users.
4. Review the rendered Markdown, including tables, code blocks, Mermaid diagrams, and relative links. Confirm that a new reader can navigate from the [README](README.md) without access to a private workspace.

## Documentation ownership

| When this changes | Update |
| --- | --- |
| A candidate action, error message, timing rule or history behavior | [Candidate guide](docs/user-guide.md) and [interview design](docs/interview-design.md) |
| A service boundary, provider, or safety assumption | [System design](docs/architecture.md) |
| A record, retention rule, permission or session transition | [Data model](docs/data-model.md) |
| A route, event, authentication requirement or error response | [API contracts](docs/api.md) |
| A dependency, test requirement or launch condition | [Roadmap](docs/roadmap.md) |

## Licensing contributions

Better Prep uses the [GNU General Public License, version 3 only](LICENSE) (`GPL-3.0-only`). Submit only material you have permission to contribute under these terms. Preserve existing copyright notices and identify the source and license of any third-party material.

## Keep examples safe to publish

- Use synthetic source code, program input, scores, identifiers, and conversation excerpts. Remove credentials, OAuth tokens, report links, private logs, and real candidate data.
- Keep hosted grading cases, reference answers used for private evaluation, and secret configuration out of the repository. A public fixture should demonstrate the same behavior with different values.
- Use original examples whenever possible.
- Keep security reports and private reproduction details out of public discussions. A private reporting channel must be designated before launch.

## Development setup

The [repository layout](docs/architecture.md#repository-layout) maps features to files. Run the [verification commands](docs/development.md#verification) before submitting a change. Keep local identity and synthetic grading fixtures separate from private deployments.

# Contributing to API Pulse

Contributions should improve health-check clarity, resilience, or automation without turning the project into a full monitoring platform.

Run `npm test` and `npm run check` before opening a pull request. Network behaviour must be tested with an injected fake `fetch` implementation; automated tests should not depend on a public service. Document changes to exit codes and configuration fields.

Keep runtime dependencies at zero and never log response bodies or authorization headers.

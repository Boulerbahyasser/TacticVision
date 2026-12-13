# TactiVision AI | Claude - Astra handoff

The student began development with Claude and later switched to Astra. This handoff was written retrospectively. It records the reported tool sequence without attributing individual commits to either assistant.

## Starting a session in Astra

Provide this file and [AGENTS.md](AGENTS.md) as context. If using ChatGPT without repository access, attach the relevant source files and test output too. Do not assume the previous conversation or local files are available.

### Reusable opening prompt

> Continue work on TactiVision AI. Read the shared instructions and inspect the current implementation. Summarize what already works, what remains uncertain and how you will verify the requested change. Preserve existing edits. Explain the result in terms I can demonstrate to my professor.

## Context to carry across tools

- **Demo** - The bundled synthetic match demonstrates the interface. Real analysis requires the backend and suitable model weights.
- **Tracker** - The documented Barcelona vs Madrid run used ByteTrack. Check the pipeline configuration before comparing it with the default BoT-SORT path.
- **Evidence** - A ball marker can be observed or estimated. Report coverage separately from accuracy. See the [validation example](backend/docs/VALIDATION.md).
- **Open problems** - Similar kits, occlusion and camera cuts can still cause ID switches or missing positions. Reproduce the issue on the same interval before changing thresholds.

## Copy this block at the next switch

```text
From / to assistant:
Human owner and date:
Goal and acceptance check:
Git revision and uncommitted changes:
Files inspected or changed:
Reproduction steps and clip time, if applicable:
Tests run and results:
Decisions accepted or rejected by the student:
Remaining uncertainty and next action:
```

Record only verified work. Leave unknown fields marked unknown. Never include credentials or private media in a handoff.

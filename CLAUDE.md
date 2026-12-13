# TactiVision AI | Claude Code

@AGENTS.md

## Working on a feature

Read the shared [project instructions](AGENTS.md) before editing. For a continuation of earlier work, read the [Claude to Astra handoff](ASTRA.md) and verify the current state in Git.

1. Restate the requested behaviour in one sentence. Identify the smallest example that would reveal a regression.
2. Trace the relevant code before proposing a change. For a missing player, follow the detection, track ID, pitch projection and browser rendering in that order. Identify the first stage where the player disappears.
3. Keep the patch focused. Explain any change to a threshold, API field or model default and how it affects existing analyses.
4. Run the relevant checks from the shared instructions. Leave a handoff with the reproduction steps, evidence and unresolved questions.

## Example acceptance check

If a coach requests more analysed frames, test a ten-second clip at strides 1 and 2. Compare sample counts, timestamps and exported duration. Both versions should still play for ten seconds at 1x. Report any timing checks you could not run.

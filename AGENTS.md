# TactiVision AI | Shared instructions for coding assistants

Use this file as the project brief for Codex or attach it to a ChatGPT conversation. For work in the frontend, also follow [frontend/AGENTS.md](frontend/AGENTS.md).

## Start a session

- Read the [README](README.md) and [architecture](backend/docs/ARCHITECTURE.md). Check Git status and inspect the relevant diff. Preserve work already in progress.
- Identify the user's goal and a way to verify it. Ask for clarification when different interpretations would change the result.
- Keep secrets, accounts, uploaded clips and model weights out of commits. Use synthetic fixtures when possible. Obtain permission before sending private data to an external service or publishing changes.

## Protect these behaviours

| Area | Rule |
|---|---|
| Vision | Keep real detections, estimated positions and synthetic demo data distinguishable. Never substitute demo trajectories for failed inference. |
| Tracking | Treat IDs as track labels. Check crossings, goalkeeper visibility and sideline staff before claiming improved identity tracking. |
| Timing | Sample by video timestamp. Changing analysis stride must preserve playback speed and clip duration. |
| What If | Keep hypothetical edits separate from recorded data. Hold the suggested target steady during a drag. Reset must restore the original positions. |
| Access | Preserve video ownership checks across media, results and saved boards. |
| User interface | Keep upload copy concise and the pitch setup automatic. Preserve presentation and export workflows. |

## Verify and hand off

Run commands in the indicated directory with dependencies installed.

- Backend in `backend/` with the virtual environment active - `python -m pytest`.
- Frontend in `frontend/` - `npm test` and `npm run typecheck`.
- For changes to both sides, run both sets. For vision changes, use the [real-clip protocol](backend/docs/VALIDATION.md) when permitted footage is available. Label untested claims explicitly.

Finish with changed files, checks run, results and remaining risks. Include a short explanation the student can defend to the professor. Follow the [AI review agreement](backend/docs/AI_WORKFLOW.md) and use the [handoff template](ASTRA.md) when switching tools.

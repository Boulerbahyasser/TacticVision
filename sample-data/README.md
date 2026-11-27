# Sample data

No broadcast footage is bundled with this repository (it is almost always copyrighted).

## What is here

| File | Purpose |
| --- | --- |
| `pitch-keypoints.example.json` | Format template for the optional automatic-calibration model (`TACTIVISION_PITCH_KEYPOINT_CONFIG`). |

The **simulated demo** clip and its tactical data live in `frontend/public/demo/` and are produced by
`backend/scripts/generate_demo.py` (fully synthetic, freely redistributable). The same renderer is used by
`backend/tests/test_pipeline_synthetic.py` to test the real pipeline against exact ground truth.

## Getting a real clip to analyse

Use footage you have the rights to — e.g. your own recordings, or clips published under an open licence
(search Wikimedia Commons for "football match" and filter by CC licences). Good test clips:

- 15–60 seconds, a single continuous camera shot (no replays or cuts),
- the standard wide "main camera" broadcast angle,
- pitch markings clearly visible in at least one frame (for calibration).

Place clips anywhere on disk and upload them through the web UI (`/upload`).

Model weights (not committed). Mounted read-only into the backend container at /models.

Custom detector: put weights here (e.g. best.pt) and set TACTIVISION_DETECTOR_MODEL=/models/best.pt in .env.

Automatic pitch calibration (optional):
  pitch-keypoints.pt  — 29-point pitch-keypoint model (YOLO11-pose, "Soccana_Keypoint", trained on SoccerNet calibration)
  Download: https://huggingface.co/cdqqqqqq/Soccana_Keypoint/resolve/main/Model/weights/best.pt
  Save it as models/pitch-keypoints.pt. Its keypoint → pitch map is backend/app/vision/calibration/keypoint_maps/soccana29.json.
  Third-party weights with no stated licence: for private/academic use, do not redistribute.
  Manual calibration anchors always take priority; the model only fills frames they do not reach.

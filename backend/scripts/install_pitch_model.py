"""Install the exact Soccana weights used for the local match test."""

import hashlib
import shutil
import sys
import tempfile
import time
from pathlib import Path
from urllib.request import urlopen

URL = (
    "https://huggingface.co/cdqqqqqq/Soccana_Keypoint/resolve/"
    "05ad274a8014361363aa6f1b5b630716639927c9/Model/weights/best.pt"
)
SHA256 = "0f6c6038430871b8c0ad6cfbeb33bd6747647cd787ab711510c70d991995c1db"


def install(target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=target.parent) as tmp:
        candidate = Path(tmp) / "pitch-keypoints.pt"
        for attempt in range(3):
            try:
                with urlopen(URL, timeout=90) as response, candidate.open("wb") as out:
                    shutil.copyfileobj(response, out)
                with candidate.open("rb") as f:
                    if hashlib.file_digest(f, "sha256").hexdigest() != SHA256:
                        raise OSError("Pitch model checksum mismatch")
                break
            except OSError:
                if attempt == 2:
                    raise
                time.sleep(2 ** attempt)

        # Only deserialize after verification. Fail the build on incompatible weights.
        import numpy as np
        from ultralytics import YOLO

        model = YOLO(str(candidate))
        if model.task != "pose" or model.model.model[-1].kpt_shape[0] != 29:
            raise ValueError("Expected the Soccana 29-point pitch model")
        model.predict(np.zeros((640, 640, 3), dtype=np.uint8), device="cpu", verbose=False)
        candidate.replace(target)
        print("Verified pitch model and CPU inference:", target)


if __name__ == "__main__":
    install(Path(sys.argv[1]))

import numpy as np

from app.vision.classification.team_classifier import TeamClassifier, jersey_feature


def test_two_kits_are_separated_and_outlier_is_unknown():
    rng = np.random.default_rng(0)
    clf = TeamClassifier()
    red, blue, yellow = np.array([130, 190, 170]), np.array([90, 140, 80]), np.array([220, 120, 200])
    for tid in range(1, 11):
        base = red if tid <= 5 else blue
        for _ in range(8):
            clf.add_feature(tid, base + rng.normal(0, 3, 3))
    for _ in range(8):
        clf.add_feature(99, yellow + rng.normal(0, 3, 3))
    res = clf.fit()
    teams_red = {res[t].team for t in range(1, 6)}
    teams_blue = {res[t].team for t in range(6, 11)}
    assert len(teams_red) == 1 and len(teams_blue) == 1 and teams_red != teams_blue
    assert teams_red | teams_blue == {"A", "B"}
    assert res[99].team == "unknown"
    assert all(res[t].confidence > 0.9 for t in range(1, 11))


def test_detector_referee_class_wins():
    clf = TeamClassifier()
    for _ in range(5):
        clf.add_feature(1, np.array([10, 10, 10]), det_cls="referee")
    assert clf.fit()[1].team == "referee"


def test_jersey_feature_ignores_grass():
    img = np.zeros((100, 60, 3), np.uint8)
    img[:] = (40, 140, 40)  # grass (BGR)
    img[15:50, 15:45] = (40, 40, 220)  # red shirt
    f = jersey_feature(img, (0, 0, 60, 100))
    assert f is not None
    # Lab "a" channel (red-green) clearly on the red side
    assert f[1] > 150

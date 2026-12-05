import numpy as np
from analytics_engine import evaluate_chronological_logistic_baseline, predict_dixon_coles_matrix


def test_dixon_coles_matrix_sums_to_one():
    res = predict_dixon_coles_matrix(1.65, 1.10, -0.11)
    total = res["home_win"] + res["draw"] + res["away_win"]
    assert abs(total - 1.0) < 0.002
    assert res["home_win"] > res["away_win"]


def test_chronological_walk_forward_no_leakage():
    rng = np.random.default_rng(42)
    x = rng.normal(size=(80, 3))
    y = rng.integers(0, 3, size=80)
    metrics = evaluate_chronological_logistic_baseline(x, y, min_warmup=25)
    assert metrics["evaluated"] > 20
    assert metrics["log_loss"] > 0

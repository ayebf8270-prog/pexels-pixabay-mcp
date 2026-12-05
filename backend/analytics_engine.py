from __future__ import annotations
import math
from typing import Dict, List, Tuple
import numpy as np
from scipy.stats import poisson
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, log_loss


def dixon_coles_tau(i: int, j: int, lam: float, mu: float, rho: float) -> float:
    if i == 0 and j == 0:
        return max(0.01, 1.0 - lam * mu * rho)
    if i == 0 and j == 1:
        return max(0.01, 1.0 + lam * rho)
    if i == 1 and j == 0:
        return max(0.01, 1.0 + mu * rho)
    if i == 1 and j == 1:
        return max(0.01, 1.0 - rho)
    return 1.0


def predict_dixon_coles_matrix(
    lambda_home: float,
    lambda_away: float,
    rho: float = -0.11,
    max_goals: int = 7,
) -> Dict[str, float]:
    grid = np.zeros((max_goals + 1, max_goals + 1), dtype=float)
    for i in range(max_goals + 1):
        for j in range(max_goals + 1):
            p = (
                poisson.pmf(i, lambda_home)
                * poisson.pmf(j, lambda_away)
                * dixon_coles_tau(i, j, lambda_home, lambda_away, rho)
            )
            grid[i, j] = p
    grid /= max(grid.sum(), 1e-12)

    p_home = float(np.tril(grid, k=-1).sum())
    p_draw = float(np.trace(grid))
    p_away = float(np.triu(grid, k=1).sum())
    btts = float(grid[1:, 1:].sum())
    over25 = float(
        sum(grid[i, j] for i in range(max_goals + 1) for j in range(max_goals + 1) if i + j > 2)
    )
    return {
        "home_win": round(p_home, 4),
        "draw": round(p_draw, 4),
        "away_win": round(p_away, 4),
        "btts": round(btts, 4),
        "over_2_5": round(over25, 4),
    }


def evaluate_chronological_logistic_baseline(
    features: np.ndarray,
    outcomes: np.ndarray,
    min_warmup: int = 20,
) -> Dict[str, float]:
    """
    Strictly chronological walk-forward validation using Scikit-learn LogisticRegression.
    Prevents future data leakage by training only on indices < t for every test match t.
    """
    probs_list: List[np.ndarray] = []
    y_true: List[int] = []

    for t in range(min_warmup, len(outcomes)):
        x_train, y_train = features[:t], outcomes[:t]
        if len(np.unique(y_train)) < 3:
            continue
        clf = LogisticRegression(max_iter=500)
        clf.fit(x_train, y_train)
        p = clf.predict_proba(features[t : t + 1])[0]
        probs_list.append(p)
        y_true.append(int(outcomes[t]))

    if not y_true:
        return {"evaluated": 0, "log_loss": 0.0, "brier_multi": 0.0, "accuracy": 0.0}

    p_arr = np.vstack(probs_list)
    y_arr = np.array(y_true)
    ll = float(log_loss(y_arr, p_arr, labels=[0, 1, 2]))
    acc = float((np.argmax(p_arr, axis=1) == y_arr).mean())
    brier = float(
        sum(brier_score_loss((y_arr == c).astype(int), p_arr[:, c]) for c in range(3))
    )
    return {
        "evaluated": len(y_true),
        "log_loss": round(ll, 4),
        "brier_multi": round(brier, 4),
        "accuracy": round(acc, 4),
    }

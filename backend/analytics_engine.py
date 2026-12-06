from __future__ import annotations
from typing import Any, Dict, List
import numpy as np
from scipy.stats import poisson
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    brier_score_loss,
    classification_report,
    confusion_matrix,
    f1_score,
    log_loss,
)
from sklearn.preprocessing import StandardScaler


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
    train_ratio: float = 0.5,
    val_ratio: float = 0.2,
) -> Dict[str, Any]:
    """
    Strictly chronological Train -> Validation -> Holdout Test evaluation.
    Trains StandardScaler + L2 LogisticRegression on Train split only, selects
    temperature calibration T strictly on Validation split, and evaluates
    out-of-sample on unseen Holdout Test matches.
    """
    n = len(outcomes)
    train_end = int(n * train_ratio)
    val_end = int(n * (train_ratio + val_ratio))

    if train_end < 15 or (val_end - train_end) < 5 or (n - val_end) < 5:
        return {
            "evaluated": 0,
            "train_count": train_end,
            "val_count": max(0, val_end - train_end),
            "test_count": max(0, n - val_end),
            "log_loss": 0.0,
            "brier_multi": 0.0,
            "accuracy": 0.0,
            "macro_f1": 0.0,
            "confusion_matrix": [[0, 0, 0], [0, 0, 0], [0, 0, 0]],
        }

    x_train, y_train = features[:train_end], outcomes[:train_end]
    x_val, y_val = features[train_end:val_end], outcomes[train_end:val_end]
    x_test, y_test = features[val_end:], outcomes[val_end:]

    scaler = StandardScaler()
    x_train_s = scaler.fit_transform(x_train)
    x_val_s = scaler.transform(x_val)
    x_test_s = scaler.transform(x_test)

    clf = LogisticRegression(C=0.5, max_iter=1000)
    clf.fit(x_train_s, y_train)

    # Temperature scaling fit on Validation decision logits only
    val_logits = clf.decision_function(x_val_s)
    best_temp = 1.0
    best_val_ll = float("inf")
    for temp in [0.75, 0.9, 1.0, 1.15, 1.3, 1.5, 1.75]:
        scaled = val_logits / temp
        scaled -= scaled.max(axis=1, keepdims=True)
        exp_v = np.exp(scaled)
        probs_v = exp_v / exp_v.sum(axis=1, keepdims=True)
        ll_v = float(log_loss(y_val, probs_v, labels=[0, 1, 2]))
        if ll_v < best_val_ll:
            best_val_ll = ll_v
            best_temp = temp

    test_logits = clf.decision_function(x_test_s) / best_temp
    test_logits -= test_logits.max(axis=1, keepdims=True)
    exp_t = np.exp(test_logits)
    p_test = exp_t / exp_t.sum(axis=1, keepdims=True)

    y_pred = np.argmax(p_test, axis=1)
    ll = float(log_loss(y_test, p_test, labels=[0, 1, 2]))
    acc = float((y_pred == y_test).mean())
    brier = float(
        sum(brier_score_loss((y_test == c).astype(int), p_test[:, c]) for c in range(3))
    )
    macro_f1 = float(f1_score(y_test, y_pred, labels=[0, 1, 2], average="macro", zero_division=0))
    cm: List[List[int]] = confusion_matrix(y_test, y_pred, labels=[0, 1, 2]).tolist()
    report = classification_report(y_test, y_pred, labels=[0, 1, 2], output_dict=True, zero_division=0)

    return {
        "evaluated": int(len(y_test)),
        "train_count": int(len(y_train)),
        "val_count": int(len(y_val)),
        "test_count": int(len(y_test)),
        "temperature": best_temp,
        "log_loss": round(ll, 4),
        "brier_multi": round(brier, 4),
        "accuracy": round(acc, 4),
        "macro_f1": round(macro_f1, 4),
        "confusion_matrix": cm,
        "per_outcome": report,
    }

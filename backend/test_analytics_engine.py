import unittest
import numpy as np
from analytics_engine import (
    evaluate_chronological_logistic_baseline,
    predict_dixon_coles_matrix,
)


class AnalyticsEngineTests(unittest.TestCase):
    def test_dixon_coles_matrix_normalized(self):
        out = predict_dixon_coles_matrix(1.65, 1.05, rho=-0.11)
        total = out["home_win"] + out["draw"] + out["away_win"]
        self.assertAlmostEqual(total, 1.0, places=2)
        self.assertGreater(out["home_win"], out["away_win"])

    def test_chronological_logistic_baseline_outputs_holdout_metrics(self):
        rng = np.random.default_rng(42)
        n = 120
        x = rng.normal(size=(n, 5))
        scores = x[:, 0] - 0.5 * x[:, 1]
        y = np.where(scores > 0.4, 0, np.where(scores < -0.4, 2, 1))
        res = evaluate_chronological_logistic_baseline(x, y, train_ratio=0.5, val_ratio=0.2)
        self.assertEqual(res["train_count"], 60)
        self.assertEqual(res["val_count"], 24)
        self.assertEqual(res["test_count"], 36)
        self.assertGreater(res["log_loss"], 0.0)
        self.assertGreaterEqual(res["macro_f1"], 0.0)
        self.assertEqual(sum(sum(row) for row in res["confusion_matrix"]), 36)


if __name__ == "__main__":
    unittest.main()

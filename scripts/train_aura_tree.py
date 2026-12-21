import argparse
import csv
import json
import os
import random
import tempfile
from datetime import datetime, timezone
from pathlib import Path

import joblib


def load_iris_rows():
    # Self-contained Fisher/Anderson Iris sample (60 rows: 20/class, 4 features, 3 classes)
    # Keeps Termux /api/models/train working without sklearn wheels.
    feature_names = [
        "sepal length (cm)",
        "sepal width (cm)",
        "petal length (cm)",
        "petal width (cm)",
    ]
    class_names = ["setosa", "versicolor", "virginica"]
    rows = [
        (5.1, 3.5, 1.4, 0.2, 0), (4.9, 3.0, 1.4, 0.2, 0), (4.7, 3.2, 1.3, 0.2, 0),
        (4.6, 3.1, 1.5, 0.2, 0), (5.0, 3.6, 1.4, 0.2, 0), (5.4, 3.9, 1.7, 0.4, 0),
        (4.6, 3.4, 1.4, 0.3, 0), (5.0, 3.4, 1.5, 0.2, 0), (4.4, 2.9, 1.4, 0.2, 0),
        (4.9, 3.1, 1.5, 0.1, 0), (5.4, 3.7, 1.5, 0.2, 0), (4.8, 3.4, 1.6, 0.2, 0),
        (4.8, 3.0, 1.4, 0.1, 0), (4.3, 3.0, 1.1, 0.1, 0), (5.8, 4.0, 1.2, 0.2, 0),
        (5.7, 4.4, 1.5, 0.4, 0), (5.4, 3.9, 1.3, 0.4, 0), (5.1, 3.5, 1.4, 0.3, 0),
        (5.7, 3.8, 1.7, 0.3, 0), (5.1, 3.8, 1.5, 0.3, 0),
        (7.0, 3.2, 4.7, 1.4, 1), (6.4, 3.2, 4.5, 1.5, 1), (6.9, 3.1, 4.9, 1.5, 1),
        (5.5, 2.3, 4.0, 1.3, 1), (6.5, 2.8, 4.6, 1.5, 1), (5.7, 2.8, 4.5, 1.3, 1),
        (6.3, 3.3, 4.7, 1.6, 1), (4.9, 2.4, 3.3, 1.0, 1), (6.6, 2.9, 4.6, 1.3, 1),
        (5.2, 2.7, 3.9, 1.4, 1), (5.0, 2.0, 3.5, 1.0, 1), (5.9, 3.0, 4.2, 1.5, 1),
        (6.0, 2.2, 4.0, 1.0, 1), (6.1, 2.9, 4.7, 1.4, 1), (5.6, 2.9, 3.6, 1.3, 1),
        (6.7, 3.1, 4.4, 1.4, 1), (5.6, 3.0, 4.5, 1.5, 1), (5.8, 2.7, 4.1, 1.0, 1),
        (6.2, 2.2, 4.5, 1.5, 1), (5.6, 2.5, 3.9, 1.1, 1),
        (6.3, 3.3, 6.0, 2.5, 2), (5.8, 2.7, 5.1, 1.9, 2), (7.1, 3.0, 5.9, 2.1, 2),
        (6.3, 2.9, 5.6, 1.8, 2), (6.5, 3.0, 5.8, 2.2, 2), (7.6, 3.0, 6.6, 2.1, 2),
        (4.9, 2.5, 4.5, 1.7, 2), (7.3, 2.9, 6.3, 1.8, 2), (6.7, 2.5, 5.8, 1.8, 2),
        (7.2, 3.6, 6.1, 2.5, 2), (6.5, 3.2, 5.1, 2.0, 2), (6.4, 2.7, 5.3, 1.9, 2),
        (6.8, 3.0, 5.5, 2.1, 2), (5.7, 2.5, 5.0, 2.0, 2), (5.8, 2.8, 5.1, 2.4, 2),
        (6.4, 3.2, 5.3, 2.3, 2), (6.5, 3.0, 5.5, 1.8, 2), (7.7, 3.8, 6.7, 2.2, 2),
        (7.7, 2.6, 6.9, 2.3, 2), (6.0, 2.2, 5.0, 1.5, 2),
    ]
    X = [[r[0], r[1], r[2], r[3]] for r in rows]
    y = [r[4] for r in rows]
    return X, y, feature_names, class_names, "builtin:iris-60"


def load_dataset(csv_path: str | None, target_col: str):
    if not csv_path:
        try:
            return load_iris_rows()
        except Exception:
            raise RuntimeError(
                "Iris dataset requires --csv on this Python build (scikit-learn not installed)."
            )

    path = Path(csv_path)
    with path.open("r", encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f)
        if not reader.fieldnames or target_col not in reader.fieldnames:
            raise ValueError(f"Target column '{target_col}' not found in {csv_path}")
        feature_names = [c for c in reader.fieldnames if c != target_col]
        rows_X = []
        raw_y = []
        for row in reader:
            rows_X.append([float(row[c]) for c in feature_names])
            raw_y.append(str(row[target_col]))

    class_names = sorted(set(raw_y))
    label_to_idx = {name: i for i, name in enumerate(class_names)}
    y = [label_to_idx[v] for v in raw_y]
    return rows_X, y, feature_names, class_names, path.name


def gini(labels: list[int]) -> float:
    n = len(labels)
    if n == 0:
        return 0.0
    counts: dict[int, int] = {}
    for v in labels:
        counts[v] = counts.get(v, 0) + 1
    imp = 1.0
    for c in counts.values():
        p = c / n
        imp -= p * p
    return imp


class SimpleDecisionTree:
    def __init__(self, max_depth: int = 3, min_samples_split: int = 2):
        self.max_depth = max_depth
        self.min_samples_split = min_samples_split
        self.tree = None

    def fit(self, X: list[list[float]], y: list[int]):
        self.tree = self._build(X, y, depth=0)
        return self

    def _majority(self, y: list[int]) -> int:
        counts: dict[int, int] = {}
        for v in y:
            counts[v] = counts.get(v, 0) + 1
        return max(counts.items(), key=lambda kv: kv[1])[0]

    def _build(self, X: list[list[float]], y: list[int], depth: int):
        majority = self._majority(y)
        if depth >= self.max_depth or len(y) < self.min_samples_split or gini(y) == 0.0:
            return {"leaf": majority}

        n_features = len(X[0]) if X else 0
        best_gain = 0.0
        best_split = None
        parent_gini = gini(y)

        for feat in range(n_features):
            vals = sorted({row[feat] for row in X})
            if len(vals) <= 1:
                continue
            thresholds = [(vals[i] + vals[i + 1]) / 2.0 for i in range(len(vals) - 1)]
            for thresh in thresholds:
                left_X, left_y, right_X, right_y = [], [], [], []
                for row, label in zip(X, y):
                    if row[feat] <= thresh:
                        left_X.append(row)
                        left_y.append(label)
                    else:
                        right_X.append(row)
                        right_y.append(label)
                if not left_y or not right_y:
                    continue
                n = len(y)
                gain = parent_gini - (
                    (len(left_y) / n) * gini(left_y) + (len(right_y) / n) * gini(right_y)
                )
                if gain > best_gain:
                    best_gain = gain
                    best_split = (feat, thresh, left_X, left_y, right_X, right_y)

        if best_split is None or best_gain <= 0.0:
            return {"leaf": majority}

        feat, thresh, left_X, left_y, right_X, right_y = best_split
        return {
            "feature": feat,
            "threshold": thresh,
            "left": self._build(left_X, left_y, depth + 1),
            "right": self._build(right_X, right_y, depth + 1),
        }

    def _predict_one(self, row: list[float]) -> int:
        node = self.tree
        while "leaf" not in node:
            if row[node["feature"]] <= node["threshold"]:
                node = node["left"]
            else:
                node = node["right"]
        return int(node["leaf"])

    def predict(self, X: list[list[float]]) -> list[int]:
        return [self._predict_one(row) for row in X]


def stratified_split(X, y, test_size: float, seed: int = 42):
    rng = random.Random(seed)
    by_class: dict[int, list[int]] = {}
    for idx, label in enumerate(y):
        by_class.setdefault(label, []).append(idx)

    test_idx = []
    train_idx = []
    for idxs in by_class.values():
        shuffled = idxs[:]
        rng.shuffle(shuffled)
        n_test = max(1, int(round(len(shuffled) * test_size))) if len(shuffled) > 1 else 0
        n_test = min(n_test, len(shuffled) - 1) if len(shuffled) > 1 else 0
        test_idx.extend(shuffled[:n_test])
        train_idx.extend(shuffled[n_test:])

    if not test_idx:
        all_idx = list(range(len(y)))
        rng.shuffle(all_idx)
        cut = max(1, int(len(all_idx) * test_size))
        test_idx, train_idx = all_idx[:cut], all_idx[cut:]

    X_train = [X[i] for i in train_idx]
    y_train = [y[i] for i in train_idx]
    X_test = [X[i] for i in test_idx]
    y_test = [y[i] for i in test_idx]
    return X_train, X_test, y_train, y_test


def atomic_joblib_dump(bundle: dict, target_path: Path) -> None:
    target_path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=".tmp_", suffix=".joblib", dir=target_path.parent)
    os.close(fd)
    tmp_path = Path(tmp_name)
    try:
        joblib.dump(bundle, tmp_path)
        os.replace(tmp_path, target_path)
    finally:
        if tmp_path.exists():
            tmp_path.unlink(missing_ok=True)


def atomic_json_dump(payload: dict, target_path: Path) -> None:
    target_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = target_path.with_suffix(".json.tmp")
    tmp_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    os.replace(tmp_path, target_path)


def main():
    parser = argparse.ArgumentParser(description="Train an AURA-compatible Decision Tree bundle.")
    parser.add_argument("--model-id", type=str, default="aura-tree-iris")
    parser.add_argument("--csv", type=str, default=None)
    parser.add_argument("--target", type=str, default="target")
    parser.add_argument("--max-depth", type=int, default=3)
    parser.add_argument("--test-size", type=float, default=0.2)
    parser.add_argument("--out-dir", type=Path, default=Path("artifacts/models"))
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()

    X, y, feature_names, class_names, dataset_name = load_dataset(args.csv, args.target)
    X_train, X_test, y_train, y_test = stratified_split(X, y, args.test_size)

    model = SimpleDecisionTree(max_depth=args.max_depth).fit(X_train, y_train)
    preds = model.predict(X_test)
    correct = sum(1 for a, b in zip(preds, y_test) if a == b)
    accuracy = correct / max(1, len(y_test))

    run_dir = args.out_dir / args.model_id
    model_path = run_dir / "model.joblib"
    manifest_path = run_dir / "manifest.json"

    atomic_joblib_dump(
        {
            "model_id": args.model_id,
            "model": model,
            "feature_names": feature_names,
            "class_names": class_names,
        },
        model_path,
    )

    loaded = joblib.load(model_path)
    sample_X = X_test[:2] if len(X_test) >= 2 else X[:2]
    sample_preds = [int(p) for p in loaded["model"].predict(sample_X)]
    sample_labels = [
        class_names[i] if 0 <= i < len(class_names) else str(i) for i in sample_preds
    ]

    manifest = {
        "model_id": args.model_id,
        "architecture": "SimpleDecisionTree",
        "max_depth": args.max_depth,
        "dataset": dataset_name,
        "accuracy": round(accuracy, 4),
        "feature_names": feature_names,
        "class_names": class_names,
        "sample_predictions": sample_labels,
        "artifact": str(model_path),
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    atomic_json_dump(manifest, manifest_path)

    if args.json:
        print(json.dumps(manifest))
    else:
        print(f"[{args.model_id}] accuracy={accuracy:.4f} model={model_path} manifest={manifest_path}")


if __name__ == "__main__":
    main()

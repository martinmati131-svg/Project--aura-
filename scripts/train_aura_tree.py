import argparse
import json
import os
import tempfile
from datetime import datetime, timezone
from pathlib import Path

import joblib
import pandas as pd
from sklearn.datasets import load_iris
from sklearn.metrics import accuracy_score
from sklearn.model_selection import train_test_split
from sklearn.tree import DecisionTreeClassifier


def load_dataset(csv_path: str | None, target_col: str):
    if csv_path:
        df = pd.read_csv(csv_path)
        if target_col not in df.columns:
            raise ValueError(f"Target column '{target_col}' not found in {csv_path}")

        X = df.drop(columns=[target_col])
        y_raw = df[target_col]
        feature_names = list(X.columns)

        classes = sorted(y_raw.astype(str).unique().tolist())
        label_to_idx = {name: i for i, name in enumerate(classes)}
        y_encoded = [label_to_idx[str(v)] for v in y_raw]
        return X, y_encoded, feature_names, classes, Path(csv_path).name

    data = load_iris()
    return (
        data.data,
        data.target.tolist(),
        list(data.feature_names),
        list(data.target_names),
        "sklearn:iris",
    )


def can_stratify(y, test_size: float) -> bool:
    counts = pd.Series(y).value_counts()
    if len(counts) < 2 or counts.min() < 2:
        return False
    n_test = int(len(y) * test_size)
    return n_test >= len(counts)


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
    stratify = y if can_stratify(y, args.test_size) else None
    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=args.test_size, random_state=42, stratify=stratify
    )

    model = DecisionTreeClassifier(max_depth=args.max_depth, random_state=42)
    model.fit(X_train, y_train)
    accuracy = float(accuracy_score(y_test, model.predict(X_test)))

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
    sample_X = (
        [[5.1, 3.5, 1.4, 0.2], [6.7, 3.0, 5.2, 2.3]]
        if args.csv is None
        else (X_test.iloc[:2] if hasattr(X_test, "iloc") else X_test[:2])
    )
    sample_preds = [int(p) for p in loaded["model"].predict(sample_X)]
    sample_labels = [
        class_names[i] if 0 <= i < len(class_names) else str(i) for i in sample_preds
    ]

    manifest = {
        "model_id": args.model_id,
        "architecture": "DecisionTreeClassifier",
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

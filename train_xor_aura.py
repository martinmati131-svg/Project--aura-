import argparse
import json
import os
from datetime import datetime, timezone
from pathlib import Path
from urllib import error, request
import numpy as np

DEFAULT_ARTIFACTS_DIR = Path.home() / "AURA" / "aura-frontend" / "artifacts"


def sigmoid(x: np.ndarray) -> np.ndarray:
    x = np.clip(x, -500.0, 500.0)
    return 1.0 / (1.0 + np.exp(-x))


def train_xor(
    epochs: int = 10000,
    lr: float = 1.0,
    seed: int = 42,
    checkpoints: tuple[int, ...] = (0, 82, 500, 2000, 10000),
) -> dict:
    X = np.array(
        [
            [0.0, 0.0],
            [0.0, 1.0],
            [1.0, 0.0],
            [1.0, 1.0],
        ],
        dtype=np.float64,
    )
    y = np.array([[0.0], [1.0], [1.0], [0.0]], dtype=np.float64)

    rng = np.random.default_rng(seed)
    W1 = rng.normal(0.0, 1.0, size=(2, 2))
    b1 = np.zeros((1, 2), dtype=np.float64)
    W2 = rng.normal(0.0, 1.0, size=(2, 1))
    b2 = np.zeros((1, 1), dtype=np.float64)

    history = {}
    checkpoint_set = set(checkpoints) | {epochs}
    n = len(X)

    for step in range(epochs + 1):
        z1 = X @ W1 + b1
        h = sigmoid(z1)
        z2 = h @ W2 + b2
        p = sigmoid(z2)

        if step in checkpoint_set:
            mse = float(np.mean((p - y) ** 2))
            history[str(step)] = {
                "mse": round(mse, 6),
                "preds": [round(float(v), 4) for v in p.ravel()],
            }

        if step == epochs:
            break

        # Backprop for MSE + sigmoid output: dL/dz2 = (p - y) * p * (1 - p)
        d_out = (p - y) * p * (1.0 - p)
        d_hid = (d_out @ W2.T) * h * (1.0 - h)

        W2 -= lr * (h.T @ d_out) / n
        b2 -= lr * np.sum(d_out, axis=0, keepdims=True) / n
        W1 -= lr * (X.T @ d_hid) / n
        b1 -= lr * np.sum(d_hid, axis=0, keepdims=True) / n

    return {
        "seed": seed,
        "epochs": epochs,
        "lr": lr,
        "history": history,
        "weights": {
            "W1": W1,
            "b1": b1,
            "W2": W2,
            "b2": b2,
        },
    }


def push_bridge_summary(bridge_url: str, token: str | None, payload: dict) -> None:
    if not token:
        print("[AURA] Skipping bridge push: AURA_API_TOKEN is not set.")
        return

    url = f"{bridge_url.rstrip('/')}/telemetry"
    body = json.dumps(payload).encode("utf-8")
    req = request.Request(
        url,
        data=body,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {token}",
        },
    )
    try:
        with request.urlopen(req, timeout=3) as resp:
            print(f"[AURA] Bridge notify -> {resp.status} ({url})")
    except error.URLError as exc:
        print(f"[AURA] Bridge notify skipped/failed ({url}): {exc}")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Train an Aura-compatible NumPy XOR network and export weights."
    )
    parser.add_argument("--epochs", type=int, default=10000, help="Training iterations")
    parser.add_argument("--lr", type=float, default=1.0, help="Learning rate")
    parser.add_argument("--seed", type=int, default=42, help="RNG seed")
    parser.add_argument(
        "--json-out",
        type=Path,
        default=DEFAULT_ARTIFACTS_DIR / "xor_checkpoint.json",
    )
    parser.add_argument(
        "--npz-out",
        type=Path,
        default=DEFAULT_ARTIFACTS_DIR / "xor_weights.npz",
    )
    parser.add_argument(
        "--bridge-url",
        type=str,
        default=os.environ.get("AURA_BRIDGE_URL", "http://127.0.0.1:8000"),
    )
    parser.add_argument(
        "--push-bridge",
        action="store_true",
        help="Optionally notify the local Aura bridge using AURA_API_TOKEN.",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    checkpoints = tuple(sorted({c for c in (0, 82, 500, 2000, args.epochs) if c <= args.epochs}))
    result = train_xor(
        epochs=args.epochs,
        lr=args.lr,
        seed=args.seed,
        checkpoints=checkpoints,
    )

    X = np.array([[0.0, 0.0], [0.0, 1.0], [1.0, 0.0], [1.0, 1.0]])
    y = np.array([0, 1, 1, 0])

    W1 = result["weights"]["W1"]
    b1 = result["weights"]["b1"]
    W2 = result["weights"]["W2"]
    b2 = result["weights"]["b2"]

    h = sigmoid(X @ W1 + b1)
    p = sigmoid(h @ W2 + b2).ravel()

    print("Inputs -> Target | Pred   | Rounded")
    for inputs, target, pred in zip(X.astype(int), y, p):
        print(f"{inputs.tolist()} ->   {target}    | {pred:.4f} |   {int(round(pred))}")

    args.json_out.parent.mkdir(parents=True, exist_ok=True)
    args.npz_out.parent.mkdir(parents=True, exist_ok=True)

    final_mse = float(np.mean((p - y) ** 2))
    accuracy = float(np.mean((p >= 0.5).astype(int) == y))

    json_payload = {
        "schema": "aura.xor.v1",
        "project": "AURA",
        "runtime": "numpy",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "seed": result["seed"],
        "epochs": result["epochs"],
        "lr": result["lr"],
        "metrics": {
            "final_mse": round(final_mse, 6),
            "accuracy": accuracy,
        },
        "history": result["history"],
        "weights": {k: v.tolist() for k, v in result["weights"].items()},
    }

    args.json_out.write_text(json.dumps(json_payload, indent=2))
    np.savez(
        args.npz_out,
        W1=W1,
        b1=b1,
        W2=W2,
        b2=b2,
        meta=np.array([json.dumps({"schema": "aura.xor.v1", "seed": args.seed, "epochs": args.epochs})]),
    )

    print(f"\nSaved JSON checkpoint to {args.json_out.resolve()}")
    print(f"Saved NumPy weights to   {args.npz_out.resolve()}")

    if args.push_bridge:
        push_bridge_summary(
            bridge_url=args.bridge_url,
            token=os.environ.get("AURA_API_TOKEN"),
            payload={
                "source": "xor_trainer",
                "schema": "aura.xor.v1",
                "metrics": json_payload["metrics"],
                "artifact_json": str(args.json_out.resolve()),
                "artifact_npz": str(args.npz_out.resolve()),
            },
        )


if __name__ == "__main__":
    main()

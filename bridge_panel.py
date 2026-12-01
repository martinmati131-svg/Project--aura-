import json
import os
import tkinter as tk
from tkinter import scrolledtext
import urllib.error
import urllib.request


def send_command(cmd: str, extra: dict | None = None) -> str:
    base_url = os.environ.get("ROS2_BRIDGE_URL", "http://127.0.0.1:8000").rstrip("/")
    token = os.environ.get("ROS2_BRIDGE_TOKEN", "")
    url = f"{base_url}/command"

    payload = {"command": cmd}
    if extra:
        payload.update(extra)

    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"

    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers=headers,
        method="POST",
    )

    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            body = resp.read().decode("utf-8")
            return f"[{resp.status}] {body}"
    except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8", errors="replace")
        return f"[HTTP {e.code}] {err_body}"
    except Exception as e:
        return f"[ERROR] {e}"


def main() -> None:
    root = tk.Tk()
    root.title("AURA Bridge Control Panel")
    root.geometry("460x320")

    log = scrolledtext.ScrolledText(root, height=12, state="disabled")
    log.pack(fill="both", expand=True, padx=10, pady=(10, 6))

    def append_log(text: str) -> None:
        log.configure(state="normal")
        log.insert("end", text + "\n")
        log.see("end")
        log.configure(state="disabled")

    def trigger(cmd: str, extra: dict | None = None) -> None:
        append_log(f"> Sending '{cmd}'...")
        append_log(send_command(cmd, extra))

    btn_row = tk.Frame(root)
    btn_row.pack(fill="x", padx=10, pady=(0, 10))

    tk.Button(btn_row, text="Status", command=lambda: trigger("status")).pack(side="left", padx=4)
    tk.Button(btn_row, text="Calibrate", command=lambda: trigger("calibrate")).pack(side="left", padx=4)
    tk.Button(btn_row, text="Jog +1", command=lambda: trigger("jog", {"steps": 1})).pack(side="left", padx=4)
    tk.Button(
        btn_row,
        text="E-Stop",
        bg="#b91c1c",
        fg="white",
        command=lambda: trigger("estop"),
    ).pack(side="right", padx=4)

    root.mainloop()


if __name__ == "__main__":
    main()

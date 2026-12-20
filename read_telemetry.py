import hmac
import json
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

try:
    import serial  # type: ignore
except ImportError:
    serial = None

HOST = os.environ.get("AURA_BRIDGE_HOST", "127.0.0.1")
PORT = int(os.environ.get("AURA_BRIDGE_PORT", "8000"))
SERIAL_PORT = os.environ.get("AURA_SERIAL_PORT", "/dev/ttyUSB0")
BAUD_RATE = int(os.environ.get("AURA_BAUD_RATE", "115200"))
API_TOKEN = os.environ.get("AURA_API_TOKEN", "")
ALLOWED_COMMANDS = {"calibrate", "jog", "estop"}

STATE_LOCK = threading.Lock()
LATEST_TELEMETRY = {
    "temp": 44.2,
    "v": 5.08,
    "cpu": 38,
    "inf_ms": 14.2,
    "dist": 112.5,
    "estop": False,
    "pos_steps": 0,
}


def update_telemetry_from_line(line: str) -> None:
    line = line.strip()
    if not line.startswith("{"):
        return
    try:
        parsed = json.loads(line)
    except json.JSONDecodeError:
        return
    if not isinstance(parsed, dict):
        return

    with STATE_LOCK:
        for key in ("temp", "v", "cpu", "inf_ms", "dist", "estop", "pos_steps"):
            if key in parsed:
                LATEST_TELEMETRY[key] = parsed[key]


def sensor_worker() -> None:
    if serial is None:
        return

    logged_missing = False
    while True:
        try:
            with serial.Serial(SERIAL_PORT, BAUD_RATE, timeout=1) as ser:
                logged_missing = False
                while True:
                    raw = ser.readline()
                    if raw:
                        update_telemetry_from_line(raw.decode("utf-8", errors="ignore"))
        except Exception as exc:
            if not logged_missing:
                print(f"[SERIAL] Waiting for {SERIAL_PORT}: {exc}", flush=True)
                logged_missing = True
            time.sleep(3.0)


class AuraBridgeHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args) -> None:
        return

    def _is_authorized(self) -> bool:
        if not API_TOKEN:
            return False
        auth = self.headers.get("Authorization", "")
        parts = auth.split(" ", 1)
        if len(parts) != 2 or parts[0].lower() != "bearer":
            return False
        return hmac.compare_digest(parts[1].strip(), API_TOKEN)

    def _send_json(self, status: int, payload: dict, extra_headers: dict | None = None) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if extra_headers:
            for k, v in extra_headers.items():
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        path = self.path.split("?", 1)[0]

        if path == "/health":
            self._send_json(200, {"ok": True, "service": "aura-bridge"})
            return

        if path == "/telemetry":
            with STATE_LOCK:
                snapshot = dict(LATEST_TELEMETRY)
            self._send_json(200, snapshot)
            return

        if path == "/stream":
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Connection", "keep-alive")
            self.end_headers()
            try:
                while True:
                    with STATE_LOCK:
                        snapshot = dict(LATEST_TELEMETRY)
                    frame = f"data: {json.dumps(snapshot)}\n\n".encode("utf-8")
                    self.wfile.write(frame)
                    self.wfile.flush()
                    time.sleep(1.0)
            except (BrokenPipeError, ConnectionResetError):
                return

        self._send_json(404, {"error": "Not found"})

    def do_POST(self) -> None:
        path = self.path.split("?", 1)[0]
        if path != "/command":
            self._send_json(404, {"error": "Not found"})
            return

        if not API_TOKEN:
            self._send_json(500, {"error": "AURA_API_TOKEN is not configured"})
            return

        if not self._is_authorized():
            self._send_json(
                401,
                {"error": "Unauthorized"},
                {"WWW-Authenticate": 'Bearer realm="aura-bridge"'},
            )
            return

        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0 or length > 65536:
            self._send_json(400, {"error": "Invalid payload size"})
            return

        raw = self.rfile.read(length)
        try:
            data = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self._send_json(400, {"error": "Invalid JSON"})
            return

        cmd = data.get("cmd")
        if cmd not in ALLOWED_COMMANDS:
            self._send_json(400, {"error": "Unsupported command"})
            return

        with STATE_LOCK:
            if cmd == "calibrate":
                LATEST_TELEMETRY["pos_steps"] = 0
                LATEST_TELEMETRY["estop"] = False
                ack = "ACK: CAL_ZEROED"
            elif cmd == "jog":
                direction = data.get("dir")
                steps = data.get("steps")
                if direction not in {"fwd", "rev"} or not isinstance(steps, int) or steps <= 0 or steps > 10000:
                    self._send_json(400, {"error": "Invalid jog parameters"})
                    return
                delta = steps if direction == "fwd" else -steps
                LATEST_TELEMETRY["pos_steps"] = int(LATEST_TELEMETRY["pos_steps"]) + delta
                ack = f"ACK: JOG {direction} {steps} -> pos={LATEST_TELEMETRY['pos_steps']}"
            else:  # "estop"
                LATEST_TELEMETRY["estop"] = True
                ack = "ACK: ESTOP_LOCKED"

            snapshot = dict(LATEST_TELEMETRY)

        self._send_json(200, {"ok": True, "ack": ack, "telemetry": snapshot})


if __name__ == "__main__":
    worker = threading.Thread(target=sensor_worker, name="sensor_worker", daemon=True)
    worker.start()
    server = ThreadingHTTPServer((HOST, PORT), AuraBridgeHandler)
    print(f"[HTTP] AURA bridge listening on http://{HOST}:{PORT}", flush=True)
    server.serve_forever()

#!/usr/bin/env python3
# Aura Core // Robotics & Edge-AI Subsystem
# Component: ROS 2 Serial Bridge Node for Breadboard Telemetry
# Target: ROS 2 Humble / Jazzy (Raspberry Pi 5 / Edge Workstation)

import rclpy
from rclpy.node import Node
from std_msgs.msg import String
import serial
import json
<<<<<<< HEAD

class BreadboardSerialBridge(Node):
    def __init__(self):
        super().__init__('breadboard_serial_bridge')
        
        # Declare parameters for serial port and baud rate
        self.declare_parameter('port', '/dev/ttyUSB0')
        self.declare_parameter('baudrate', 115200)
        
        port = self.get_parameter('port').get_parameter_value().string_value
        baudrate = self.get_parameter('baudrate').get_parameter_value().integer_value
        
        # Initialize Serial Connection
        try:
            self.serial_conn = serial.Serial(port, baudrate, timeout=1.0)
            self.get_logger().info(f"Connected to microcontroller on {port} at {baudrate} baud.")
        except Exception as e:
            self.get_logger().error(f"Failed to open serial port {port}: {e}")
            raise e
=======
import os
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

VALID_COMMANDS = {"estop", "calibrate", "jog", "status"}

STATE_LOCK = threading.Lock()
ROS_LOCK = threading.Lock()

ACTUATOR_STATE = {
    "estop": False,
    "calibrated": False,
    "last_command": None,
    "last_axis": None,
    "last_steps": None,
}

_ROS_NODE = None
_ROS_PUB = None


def _env_flag(name: str, default: bool = False) -> bool:
    val = os.environ.get(name)
    if val is None:
        return default
    return val.strip().lower() in {"1", "true", "yes", "on"}


def publish_ros2_command(cmd: str, axis, steps, state: dict) -> dict:
    """
    Publish validated actuator commands to a ROS 2 topic when enabled and
    rclpy is available (e.g., on Raspberry Pi 5). Falls back cleanly in
    environments without rclpy such as Termux.
    """
    topic = os.environ.get("ROS2_COMMAND_TOPIC", "/aura/actuator_command").strip()
    if not _env_flag("ROS2_PUBLISH_ENABLED", default=False):
        return {
            "dispatched": False,
            "mode": "state_only",
            "topic": topic,
            "reason": "ROS2_PUBLISH_ENABLED not set",
        }

    try:
        import rclpy
        from std_msgs.msg import String
    except ImportError as exc:
        return {
            "dispatched": False,
            "mode": "state_only",
            "topic": topic,
            "reason": f"rclpy unavailable: {exc}",
        }

    global _ROS_NODE, _ROS_PUB
    message_obj = {
        "command": cmd,
        "axis": axis,
        "steps": steps,
        "state": state,
    }

    try:
        with ROS_LOCK:
            if not rclpy.ok():
                rclpy.init(args=None)
            if _ROS_NODE is None or _ROS_PUB is None:
                _ROS_NODE = rclpy.create_node("aura_breadboard_bridge")
                _ROS_PUB = _ROS_NODE.create_publisher(String, topic, 10)

            msg = String()
            msg.data = json.dumps(message_obj)
            _ROS_PUB.publish(msg)
            rclpy.spin_once(_ROS_NODE, timeout_sec=0.0)

        return {
            "dispatched": True,
            "mode": "rclpy",
            "topic": topic,
        }
    except Exception as exc:
        return {
            "dispatched": False,
            "mode": "rclpy_error",
            "topic": topic,
            "reason": str(exc),
        }


def dispatch_to_ros2(payload: dict) -> dict:
    """
    Dispatch validated actuator commands to your ROS 2 node / hardware layer.
    """
    cmd = payload["command"]
    axis = payload.get("axis")
    steps = payload.get("steps")

    with STATE_LOCK:
        if cmd == "estop":
            ACTUATOR_STATE["estop"] = True
        elif cmd == "calibrate":
            ACTUATOR_STATE["estop"] = False
            ACTUATOR_STATE["calibrated"] = True
        elif cmd == "jog":
            if ACTUATOR_STATE["estop"]:
                return {
                    "ok": False,
                    "error": "E-stop is active; run calibrate or clear e-stop before jogging",
                    "state": dict(ACTUATOR_STATE),
                }

        ACTUATOR_STATE["last_command"] = cmd
        ACTUATOR_STATE["last_axis"] = axis
        ACTUATOR_STATE["last_steps"] = steps
        snapshot = dict(ACTUATOR_STATE)

    ros2_result = publish_ros2_command(cmd, axis, steps, snapshot)
    return {
        "ok": True,
        "command": cmd,
        "axis": axis,
        "steps": steps,
        "state": snapshot,
        "ros2": ros2_result,
    }


class BridgeHandler(BaseHTTPRequestHandler):
    expected_token = os.environ.get("ROS2_BRIDGE_TOKEN", "").strip()

    def _send_json(self, status_code: int, body: dict) -> None:
        raw = json.dumps(body).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _is_authorized(self) -> bool:
        if not self.expected_token:
            return True
        auth_header = self.headers.get("Authorization", "")
        return auth_header == f"Bearer {self.expected_token}"

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path == "/health":
            with STATE_LOCK:
                self._send_json(200, {"status": "ok", "state": dict(ACTUATOR_STATE)})
            return
        self._send_json(404, {"error": "Not found"})

    def do_POST(self) -> None:
        if not self._is_authorized():
            self._send_json(401, {"error": "Unauthorized"})
            return

        parsed = urlparse(self.path)
        if parsed.path != "/command":
            self._send_json(404, {"error": "Not found"})
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
            raw_body = self.rfile.read(length) if length > 0 else b"{}"
            data = json.loads(raw_body.decode("utf-8"))
        except Exception as exc:
            self._send_json(400, {"error": f"Invalid JSON body: {exc}"})
            return

        if not isinstance(data, dict):
            self._send_json(400, {"error": "Request body must be a JSON object"})
            return
>>>>>>> a245d2a (feat(bridge): wire optional rclpy topic hook and add tkinter control panel)

        # ROS 2 Publisher
        self.publisher_ = self.create_publisher(String, 'breadboard/telemetry', 10)
        
        # Timer to poll serial buffer (e.g., 50Hz / 20ms)
        self.timer = self.create_timer(0.02, self.poll_serial_cb)

    def poll_serial_cb(self):
        if self.serial_conn.in_waiting > 0:
            try:
                line = self.serial_conn.readline().decode('utf-8').strip()
                if line.startswith("{") and line.endswith("}"):
                    # Validate JSON structure
                    data = json.loads(line)
                    
                    # Publish as a ROS 2 String message
                    msg = String()
                    msg.data = json.dumps(data)
                    self.publisher_.publish(msg)
                    
                    self.get_logger().debug(f"Published Telemetry: {msg.data}")
            except json.JSONDecodeError:
                self.get_logger().warn(f"Malformed JSON received: {line}")
            except Exception as e:
                self.get_logger().error(f"Serial read error: {e}")

def main(args=None):
    rclpy.init(args=args)
    node = BreadboardSerialBridge()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        rclpy.shutdown()

if __name__ == '__main__':
    main()


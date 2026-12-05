#!/usr/bin/env python3
"""Run the Synapse worker with the existing Hermes service credentials in memory."""
import json
import os
import shlex
import subprocess
import sys
from pathlib import Path


def main():
    config_path = os.environ.get("SYNAPSE_DRIVE_MONITOR_CONFIG")
    if not config_path:
        raise RuntimeError("SYNAPSE_DRIVE_MONITOR_CONFIG_REQUIRED")
    config = json.loads(Path(config_path).read_text(encoding="utf-8"))
    env = dict(os.environ)
    for raw in Path(config["hermes_env_file"]).read_text(encoding="utf-8").splitlines():
        if raw.startswith(("SYNAPSE_MCP_TOKEN=", "SYNAPSE_MCP_WRITE_TOKEN=")):
            key, value = raw.split("=", 1)
            parts = shlex.split(value)
            if parts:
                env[key] = parts[0]
    active = subprocess.check_output(
        ["systemctl", "--user", "show", "hermes-gateway", "-p", "ActiveState", "--value"], text=True
    ).strip()
    if active != "active":
        raise RuntimeError("HERMES_GATEWAY_NOT_ACTIVE")
    needed = {"DMENTE_CONTROL_HERMES_ADMIN_TOKEN", "DMENTE_CONTROL_PUBLICATION_SECRET"}
    configured = subprocess.check_output(
        ["systemctl", "--user", "show", "hermes-gateway", "-p", "Environment", "--value"], text=True
    )
    for entry in shlex.split(configured):
        key, separator, value = entry.partition("=")
        if separator and key in needed:
            env[key] = value
    if not all(env.get(key) for key in needed):
        raise RuntimeError("DMENTE_CONTROL_CONNECTION_REQUIRED")
    env["GOOGLE_APPLICATION_CREDENTIALS"] = config["drive_credentials_file"]
    worker = Path(__file__).with_name("monitor-drive-states.mjs")
    os.execve(config["node_binary"], [config["node_binary"], "--disable-warning=ExperimentalWarning", str(worker), *sys.argv[1:]], env)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        print("MONITOR_RUNTIME_CONNECTION_FAILED", file=sys.stderr)
        sys.exit(1)

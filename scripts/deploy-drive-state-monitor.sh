#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
config="${SYNAPSE_DRIVE_MONITOR_CONFIG:?Set the protected monitor configuration path}"
test -f "$config"
test -f "$root/scripts/monitor-drive-states.mjs"
mkdir -p "$HOME/.config/systemd/user"
cat > "$HOME/.config/systemd/user/synapse-drive-state-monitor.service" <<EOF
[Unit]
Description=Synapse verified Drive project state monitor

[Service]
Type=oneshot
WorkingDirectory=$root
Environment=SYNAPSE_DRIVE_MONITOR_CONFIG=$config
ExecStart=/usr/bin/python3 $root/scripts/run-drive-monitor.py
TimeoutStartSec=240
UMask=0077
NoNewPrivileges=true
PrivateTmp=true
EOF
cat > "$HOME/.config/systemd/user/synapse-drive-state-monitor.timer" <<'EOF'
[Unit]
Description=Check project states in Drive every five minutes

[Timer]
OnCalendar=*:0/5
Persistent=true
AccuracySec=1s
Unit=synapse-drive-state-monitor.service

[Install]
WantedBy=timers.target
EOF
systemctl --user daemon-reload
systemctl --user enable --now synapse-drive-state-monitor.timer
systemctl --user start synapse-drive-state-monitor.service
systemctl --user show synapse-drive-state-monitor.timer -p ActiveState -p NextElapseUSecRealtime

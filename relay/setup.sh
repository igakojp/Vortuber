#!/bin/bash
# Installs or updates the server for groups on Debian or Ubuntu. Run it next to server.js: sudo bash setup.sh
set -euo pipefail
cd "$(dirname "$0")"
PORT=8080
[ "$(id -u)" = 0 ] || { echo "Run it with sudo: sudo bash setup.sh"; exit 1; }
[ -f server.js ] || { echo "server.js has to be in the same folder."; exit 1; }
export DEBIAN_FRONTEND=noninteractive

echo "1/4 Installing Node.js and the firewall..."
apt-get -qq -o DPkg::Lock::Timeout=300 update
apt-get -qq -y -o DPkg::Lock::Timeout=300 install --no-install-recommends nodejs ufw unattended-upgrades > /dev/null
printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' > /etc/apt/apt.conf.d/20auto-upgrades

echo "2/4 Installing the server..."
node --check server.js
install -D -m 644 server.js /opt/vortuber-groups/server.js
cat > /etc/systemd/system/vortuber-groups.service <<UNIT
[Unit]
Description=VorTuber groups
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=0

[Service]
Environment=PORT=$PORT
ExecStart=$(command -v node) /opt/vortuber-groups/server.js
Restart=always
RestartSec=3
DynamicUser=yes
StateDirectory=vortuber-groups
MemoryMax=200M
TasksMax=50
LimitNOFILE=4096
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
CapabilityBoundingSet=

[Install]
WantedBy=multi-user.target
UNIT

echo "3/4 Firewall: only SSH and port $PORT..."
SSH_PORTS=$(sshd -T 2>/dev/null | awk '$1 == "port" { print $2 }' || true)
for p in ${SSH_PORTS:-22}; do ufw allow "$p/tcp" > /dev/null; done
ufw allow "$PORT/tcp" > /dev/null
ufw default deny incoming > /dev/null
ufw default allow outgoing > /dev/null
ufw logging off > /dev/null
ufw --force enable > /dev/null

echo "4/4 Starting it..."
systemctl daemon-reload
systemctl enable --quiet vortuber-groups
systemctl restart vortuber-groups
for i in 1 2 3 4 5 6 7 8 9 10; do
  sleep 1
  if node -e "require('http').get('http://127.0.0.1:$PORT/', (r) => process.exit(r.statusCode === 200 ? 0 : 1)).on('error', () => process.exit(1))"; then
    echo "Done. The server for groups is running on port $PORT."
    exit 0
  fi
done
echo "It didn't start. This is why:"
journalctl -u vortuber-groups -n 20 --no-pager
exit 1

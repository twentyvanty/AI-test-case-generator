#!/bin/bash
# One-time preparation of a fresh Ubuntu server: Docker, and 2 GB of swap so
# Keycloak + MySQL + the backend fit on a small (2 GB) machine.
# Run on the server:  sudo bash deploy/server-setup.sh
set -euo pipefail

if ! command -v docker >/dev/null; then
  curl -fsSL https://get.docker.com | sh
fi
# Let the login user run docker without sudo (takes effect at the next login)
if [ -n "${SUDO_USER:-}" ]; then
  usermod -aG docker "$SUDO_USER"
fi

if ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

systemctl enable --now docker
echo "Server ready. Log out and back in, then run: bash deploy/start.sh"

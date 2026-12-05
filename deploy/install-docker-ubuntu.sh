#!/usr/bin/env bash
set -eu

if docker compose version >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  echo "Docker and Compose are ready."
  exit 0
fi

. /etc/os-release
case "$ID/$VERSION_ID" in
  ubuntu/22.04|ubuntu/24.04|ubuntu/26.04|ubuntu/26.10) ;;
  *) echo "This installer supports Ubuntu Server 22.04, 24.04, and 26.x. Detected $PRETTY_NAME." >&2; exit 1 ;;
esac
if [ "$(id -u)" != 0 ]; then
  echo "Run this installer with sudo." >&2
  exit 1
fi
for package in docker.io docker-compose docker-compose-v2 podman-docker containerd runc; do
  if [ "$(dpkg-query -W -f='${db:Status-Status}' "$package" 2>/dev/null || true)" = installed ]; then
    echo "Existing package $package detected. Check the existing Docker installation before continuing." >&2
    exit 1
  fi
done

apt-get update
apt-get install -y ca-certificates curl
install -d -m 0755 /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod 0644 /etc/apt/keyrings/docker.asc
cat > /etc/apt/sources.list.d/docker.sources <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: $VERSION_CODENAME
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF
apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
systemctl enable --now docker
docker compose version
docker info --format 'Docker Engine {{.ServerVersion}} is ready.'

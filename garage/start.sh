#!/usr/bin/env bash
# Start a local Garage (S3-compatible) server for avatar storage.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
container="lodestone-garage"
image="dxflrs/garage:v2.6.0"

# Keep the dev task idempotent — a previous run may have left a container.
podman rm -f "$container" >/dev/null 2>&1 || true

echo "Starting Garage on ports 3900 (S3), 3901 (RPC), 3902 (web), 3903 (admin)…"

# Foreground so moon's persistent task stays alive and streams logs.
exec podman run --rm \
  --name "$container" \
  -p 3900:3900 -p 3901:3901 -p 3902:3902 -p 3903:3903 \
  -v "$here/garage.toml:/etc/garage.toml:ro,Z" \
  -v lodestone-garage-meta:/var/lib/garage/meta \
  -v lodestone-garage-data:/var/lib/garage/data \
  -e GARAGE_DEFAULT_ACCESS_KEY="GK1096a77bb59fdc6a1b7c4e0f4c30d1a1" \
  -e GARAGE_DEFAULT_SECRET_KEY="e8b0a4f5c0d76b3a92e1f5c8d4a70b6e3f19c2d5a8b07e4c6d1f3a9b2e8c5d70" \
  -e GARAGE_DEFAULT_BUCKET="lodestone-avatars" \
  "$image" /garage server --single-node --default-bucket

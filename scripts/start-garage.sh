#!/usr/bin/env bash
# Start the local Garage S3 service and wait until its S3 API answers.
# Uses the container runtime directly so it works with Podman without the
# compose plugin; deploy/garage/compose.yaml documents the same service.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
runtime="${CONTAINER_RUNTIME:-podman}"
name="lodestone-garage"
dir="$root/deploy/garage"
env_file="$dir/generated.env"
config="$dir/generated.toml"

if [ ! -f "$env_file" ]; then
  if "$runtime" container exists "$name" >/dev/null 2>&1; then
    echo "Garage is running but $env_file is missing. Recover the key with" >&2
    echo "  $runtime exec $name /garage key info" >&2
    echo "or remove the Garage volumes and start again." >&2
    exit 1
  fi
  umask 077
  {
    echo "GARAGE_DEFAULT_ACCESS_KEY=GK$(openssl rand -hex 16)"
    echo "GARAGE_DEFAULT_SECRET_KEY=$(openssl rand -hex 32)"
    echo "GARAGE_DEFAULT_BUCKET=lodestone"
    echo "GARAGE_RPC_SECRET=$(openssl rand -hex 32)"
    echo "GARAGE_ADMIN_TOKEN=$(openssl rand -hex 32)"
    echo "GARAGE_METRICS_TOKEN=$(openssl rand -hex 32)"
  } > "$env_file"
  echo "Generated local Garage credentials in $env_file"
fi

set -a
# shellcheck source=/dev/null
source "$env_file"
set +a

sed -e "s|\${GARAGE_RPC_SECRET}|$GARAGE_RPC_SECRET|g" \
    -e "s|\${GARAGE_ADMIN_TOKEN}|$GARAGE_ADMIN_TOKEN|g" \
    -e "s|\${GARAGE_METRICS_TOKEN}|$GARAGE_METRICS_TOKEN|g" \
    "$dir/garage.toml" > "$config"
chmod 600 "$config"

if "$runtime" container exists "$name" >/dev/null 2>&1 && "$runtime" start "$name" >/dev/null 2>&1; then
  echo "Restarted existing Garage container"
else
  "$runtime" rm --force "$name" >/dev/null 2>&1 || true
  "$runtime" run --detach --name "$name" --restart unless-stopped \
    --publish 3900:3900 --publish 3903:3903 \
    --volume lodestone-garage-meta:/var/lib/garage/meta \
    --volume lodestone-garage-data:/var/lib/garage/data \
    --volume "$config:/etc/garage.toml:ro" \
    --env GARAGE_DEFAULT_ACCESS_KEY \
    --env GARAGE_DEFAULT_SECRET_KEY \
    --env GARAGE_DEFAULT_BUCKET \
    docker.io/dxflrs/garage:v2.6.0 \
    /garage server --single-node --default-bucket >/dev/null
fi

for _ in $(seq 1 60); do
  status="$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3900/ || true)"
  if [ "$status" = "200" ] || [ "$status" = "403" ]; then
    echo "Garage S3 ready on http://127.0.0.1:3900 (bucket: lodestone)"
    exit 0
  fi
  sleep 1
done

echo "Garage did not become ready in time. Check: $runtime logs $name" >&2
exit 1

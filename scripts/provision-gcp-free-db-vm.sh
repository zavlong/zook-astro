#!/usr/bin/env bash
set -euo pipefail

# Provision an Always-Free Google Cloud Compute Engine e2-micro VM running
# PostgreSQL 16 (tuned for 1 GB RAM) inside the default VPC.
# No Cloud SQL, no Traefik, and no persistent public IP after bootstrap.

PROJECT_ID=""
ENV_NAME="stage"
ZONE="us-east1-b"
SUBNET_CIDR="10.142.0.0/20"
DRY_RUN="false"

usage() {
  cat <<'EOF'
Usage:
  ./scripts/provision-gcp-free-db-vm.sh --project <PROJECT_ID> [options]

Options:
  --project <ID>        GCP project ID (required)
  --env <stage|prod>    Environment suffix (default: stage)
  --zone <ZONE>         GCE zone (default: us-east1-b; Always-Free: us-east1/us-central1/us-west1)
  --subnet-cidr <CIDR>  VPC subnet CIDR allowed on TCP 5432 (default: 10.142.0.0/20)
  --dry-run             Print gcloud commands without executing them
  -h, --help            Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --project)
      PROJECT_ID="${2:-}"
      shift 2
      ;;
    --env)
      ENV_NAME="${2:-}"
      shift 2
      ;;
    --zone)
      ZONE="${2:-}"
      shift 2
      ;;
    --subnet-cidr)
      SUBNET_CIDR="${2:-}"
      shift 2
      ;;
    --dry-run)
      DRY_RUN="true"
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

if [[ -z "$PROJECT_ID" ]]; then
  echo "Error: --project <PROJECT_ID> is required." >&2
  usage >&2
  exit 1
fi

if [[ "$ENV_NAME" != "stage" && "$ENV_NAME" != "prod" ]]; then
  echo "Error: --env must be 'stage' or 'prod' (got '$ENV_NAME')." >&2
  exit 1
fi

if [[ ! "$ZONE" =~ ^(us-east1|us-central1|us-west1)- ]]; then
  echo "WARNING: Zone '$ZONE' is outside GCP Always-Free US regions (us-east1, us-central1, us-west1)." >&2
  echo "         Use us-east1-b, us-central1-a, or us-west1-b to stay on the Always-Free e2-micro tier." >&2
fi

VM_NAME="zookastro-${ENV_NAME}-db"
FW_INTERNAL="allow-zookastro-db-internal"
FW_IAP="allow-zookastro-db-iap-ssh"
REGION="${ZONE%-*}"

STARTUP_SCRIPT_TMP="$(mktemp -t zookastro-db-startup.XXXXXX)"
cleanup() {
  rm -f "$STARTUP_SCRIPT_TMP"
}
trap cleanup EXIT

cat > "$STARTUP_SCRIPT_TMP" <<EOF
#!/usr/bin/env bash
set -euo pipefail

# 1. Add 1 GB swapfile for OOM protection on 1 GB RAM e2-micro.
if [[ ! -f /swapfile ]]; then
  fallocate -l 1G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# 2. Install PostgreSQL 16 (Debian 12 / PGDG fallback).
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
if ! apt-get install -y postgresql-16 postgresql-client-16 openssl; then
  apt-get install -y ca-certificates curl gnupg lsb-release openssl
  install -d -m 0755 /etc/apt/keyrings
  curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc | gpg --dearmor -o /etc/apt/keyrings/pgdg.gpg
  echo "deb [signed-by=/etc/apt/keyrings/pgdg.gpg] https://apt.postgresql.org/pub/repos/apt \$(lsb_release -cs)-pgdg main" > /etc/apt/sources.list.d/pgdg.list
  apt-get update -y
  apt-get install -y postgresql-16 postgresql-client-16
fi

# 3. Tune PostgreSQL 16 for 1 GB RAM Always-Free e2-micro.
install -d -m 0755 /etc/postgresql/16/main/conf.d
cat > /etc/postgresql/16/main/conf.d/99-zookastro-e2micro.conf <<'PGCONF'
listen_addresses = '*'
max_connections = 50
shared_buffers = 256MB
effective_cache_size = 512MB
work_mem = 4MB
maintenance_work_mem = 64MB
wal_buffers = 8MB
max_wal_size = 512MB
ssl = on
PGCONF

# 4. Enforce TLS (hostssl) and scram-sha-256 on VPC subnet; reject plaintext remote TCP.
PG_HBA="/etc/postgresql/16/main/pg_hba.conf"
if ! grep -q "zookastro-vpc-ssl" "\$PG_HBA"; then
  cat >> "\$PG_HBA" <<HBA

# zookastro-vpc-ssl
hostssl zookastro all ${SUBNET_CIDR} scram-sha-256
hostnossl all all 0.0.0.0/0 reject
HBA
fi

systemctl enable postgresql
systemctl restart postgresql

# 5. Create migration owner, least-privilege NOBYPASSRLS runtime role, and database.
OWNER_PW="\$(openssl rand -hex 24)"
APP_PW="\$(openssl rand -hex 24)"
INTERNAL_IP="\$(hostname -I | awk '{print \$1}')"

if [[ ! -f /root/.zookastro-db-creds ]]; then
  su - postgres -c "psql -v ON_ERROR_STOP=1" <<SQL
DO \\\$\\\$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'zookastro') THEN
    EXECUTE format('CREATE ROLE zookastro LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS', '\${OWNER_PW}');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'zook_app') THEN
    EXECUTE format('CREATE ROLE zook_app LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION', '\${APP_PW}');
  END IF;
END \\\$\\\$;
SQL

  if ! su - postgres -c "psql -tAc \"SELECT 1 FROM pg_database WHERE datname='zookastro'\"" | grep -q 1; then
    su - postgres -c "createdb -O zookastro zookastro"
  fi

  su - postgres -c "psql -d zookastro -v ON_ERROR_STOP=1" <<'SQL'
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO zookastro;
GRANT USAGE ON SCHEMA public TO zook_app;
GRANT CONNECT ON DATABASE zookastro TO zookastro, zook_app;
SQL

  umask 077
  cat > /root/.zookastro-db-creds <<CREDS
INTERNAL_IP=\${INTERNAL_IP}
MIGRATION_DATABASE_URL=postgres://zookastro:\${OWNER_PW}@\${INTERNAL_IP}:5432/zookastro?sslmode=require
DATABASE_URL=postgres://zook_app:\${APP_PW}@\${INTERNAL_IP}:5432/zookastro?sslmode=require
CREDS
  chmod 600 /root/.zookastro-db-creds
fi
EOF

run_or_print() {
  if [[ "$DRY_RUN" == "true" ]]; then
    printf '[dry-run]'
    printf ' %q' "$@"
    printf '\n'
  else
    "$@"
  fi
}

echo "==> Project: $PROJECT_ID | Env: $ENV_NAME | Zone: $ZONE | VM: $VM_NAME"
echo "==> Firewall rules (VPC internal PG + IAP SSH only)"

run_or_print gcloud compute firewall-rules create "$FW_INTERNAL" \
  --project="$PROJECT_ID" \
  --network=default \
  --direction=INGRESS \
  --allow=tcp:5432 \
  --source-ranges="$SUBNET_CIDR" \
  --target-tags=zookastro-db \
  --description="Allow internal VPC traffic to Zook Astro PostgreSQL 16 VM" \
  --quiet

run_or_print gcloud compute firewall-rules create "$FW_IAP" \
  --project="$PROJECT_ID" \
  --network=default \
  --direction=INGRESS \
  --allow=tcp:22 \
  --source-ranges=35.235.240.0/20 \
  --target-tags=zookastro-db \
  --description="Allow SSH to Zook Astro DB VM strictly via Cloud IAP" \
  --quiet

echo "==> Creating Always-Free e2-micro PostgreSQL 16 VM ($VM_NAME)"

run_or_print gcloud compute instances create "$VM_NAME" \
  --project="$PROJECT_ID" \
  --zone="$ZONE" \
  --machine-type=e2-micro \
  --boot-disk-size=30GB \
  --boot-disk-type=pd-standard \
  --image-family=debian-12 \
  --image-project=debian-cloud \
  --network=default \
  --subnet=default \
  --tags=zookastro-db \
  --metadata-from-file="startup-script=${STARTUP_SCRIPT_TMP}" \
  --quiet

cat <<EOF

==> Post-install hardening & Secret Manager wiring (run after VM finishes booting ~2 min):

1. Inspect generated DSNs over IAP SSH (replace creds immediately into Secret Manager):
   gcloud compute ssh ${VM_NAME} --project=${PROJECT_ID} --zone=${ZONE} --tunnel-through-iap --command="sudo cat /root/.zookastro-db-creds"

2. Remove the temporary public IPv4 address so the VM is private-VPC-only (\$0 external IP charge):
   gcloud compute instances delete-access-config ${VM_NAME} --project=${PROJECT_ID} --zone=${ZONE} --access-config-name="external-nat" --quiet

3. Store DSNs & runtime secrets in Secret Manager (repeat with 'versions add' when rotating):
   printf '%s' "<DATABASE_URL>" | gcloud secrets create zookastro-${ENV_NAME}-database-url --project=${PROJECT_ID} --replication-policy=automatic --data-file=- --quiet
   printf '%s' "<MIGRATION_DATABASE_URL>" | gcloud secrets create zookastro-${ENV_NAME}-migration-database-url --project=${PROJECT_ID} --replication-policy=automatic --data-file=- --quiet
   # For existing secrets, use:
   # printf '%s' "<VALUE>" | gcloud secrets versions add <SECRET_NAME> --project=${PROJECT_ID} --data-file=- --quiet

4. Cloud Run (${REGION}) connects privately via Direct VPC Egress (--network=default --subnet=default --vpc-egress=private-ranges-only)
   with DB_MAX_CONNS=8 and DB_MIN_CONNS=1 (3 instances * 8 = 24 conns, well under max_connections=50).
EOF

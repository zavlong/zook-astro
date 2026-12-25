#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CERT_DIR="${ROOT_DIR}/infra/traefik/certs"
OPENSSL_BIN="$(command -v openssl || true)"
if [[ -x "/opt/homebrew/bin/openssl" ]]; then
  OPENSSL_BIN="/opt/homebrew/bin/openssl"
fi
if [[ -z "${OPENSSL_BIN}" ]]; then
  echo "error: openssl not found" >&2
  exit 1
fi

mkdir -p "${CERT_DIR}"

LAN_IP="$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true)"
LOCAL_HOST="$(scutil --get LocalHostName 2>/dev/null || hostname -s 2>/dev/null || true)"

CA_KEY="${CERT_DIR}/zook-local-ca.key"
CA_CRT="${CERT_DIR}/zook-local-ca.crt"
SRV_KEY="${CERT_DIR}/zook-lan.key"
SRV_CSR="${CERT_DIR}/zook-lan.csr"
SRV_CRT="${CERT_DIR}/zook-lan.crt"
EXT_CFG="${CERT_DIR}/zook-lan.ext"

if [[ ! -f "${CA_KEY}" || ! -f "${CA_CRT}" ]]; then
  "${OPENSSL_BIN}" genrsa -out "${CA_KEY}" 4096
  "${OPENSSL_BIN}" req -x509 -new -nodes -key "${CA_KEY}" -sha256 -days 3650 \
    -subj "/CN=Zook Astro Local CA" \
    -out "${CA_CRT}"
fi

"${OPENSSL_BIN}" genrsa -out "${SRV_KEY}" 2048
"${OPENSSL_BIN}" req -new -key "${SRV_KEY}" \
  -subj "/CN=zook.localhost" \
  -out "${SRV_CSR}"

{
  echo "authorityKeyIdentifier=keyid,issuer"
  echo "basicConstraints=CA:FALSE"
  echo "keyUsage = digitalSignature, keyEncipherment"
  echo "extendedKeyUsage = serverAuth"
  echo "subjectAltName = @alt_names"
  echo ""
  echo "[alt_names]"
  echo "DNS.1 = zook.localhost"
  echo "DNS.2 = admin.zook.localhost"
  echo "DNS.3 = api.zook.localhost"
  echo "DNS.4 = traefik.zook.localhost"
  echo "DNS.5 = boa.local"
  echo "DNS.6 = localhost"
  dns_idx=7
  if [[ -n "${LOCAL_HOST}" && "${LOCAL_HOST}.local" != "boa.local" ]]; then
    echo "DNS.${dns_idx} = ${LOCAL_HOST}.local"
  fi
  echo "IP.1 = 127.0.0.1"
  echo "IP.2 = 192.168.4.255"
  if [[ -n "${LAN_IP}" && "${LAN_IP}" != "192.168.4.255" ]]; then
    echo "IP.3 = ${LAN_IP}"
  fi
} > "${EXT_CFG}"

"${OPENSSL_BIN}" x509 -req -in "${SRV_CSR}" -CA "${CA_CRT}" -CAkey "${CA_KEY}" \
  -CAcreateserial -out "${SRV_CRT}" -days 825 -sha256 -extfile "${EXT_CFG}"

chmod 600 "${CA_KEY}" "${SRV_KEY}"
chmod 644 "${CA_CRT}" "${SRV_CRT}"
rm -f "${SRV_CSR}" "${EXT_CFG}"

echo "Generated local TLS certificates in ${CERT_DIR}"
"${OPENSSL_BIN}" x509 -in "${SRV_CRT}" -noout -subject -dates -ext subjectAltName

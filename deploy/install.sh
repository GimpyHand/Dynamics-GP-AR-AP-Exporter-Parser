#!/usr/bin/env bash
# First-time install for GP Converter on devops.
#   sudo ./deploy/install.sh
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
# shellcheck source=lib/permissions.sh
source "${SCRIPT_DIR}/lib/permissions.sh"
# shellcheck source=lib/paths.sh
source "${SCRIPT_DIR}/lib/paths.sh"
# shellcheck source=lib/deploy-code.sh
source "${SCRIPT_DIR}/lib/deploy-code.sh"

INSTALL_ROOT="${INSTALL_ROOT:-${CANONICAL_INSTALL_ROOT}}"
APP_USER="${APP_USER:-gp-convert}"
APP_GROUP="${APP_GROUP:-gp-convert}"
PORT="${PORT:-${PORT_DEFAULT}}"
ORIGIN="${ORIGIN:-http://192.168.2.136}"
LOCAL_SOURCE="${LOCAL_SOURCE:-}"

usage() {
	cat <<EOF
Usage: sudo ./deploy/install.sh

Creates service user, runtime dirs, .env, deploys code, enables systemd.

Defaults:
  INSTALL_ROOT=${CANONICAL_INSTALL_ROOT}
  SOURCE=this checkout (${REPO_ROOT})
EOF
}

while [[ $# -gt 0 ]]; do
	case "$1" in
		-h | --help) usage; exit 0 ;;
		*)
			echo "Unknown option: $1" >&2
			usage
			exit 1
			;;
	esac
done

if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
	echo "Run as root: sudo $0" >&2
	exit 1
fi

if [[ -z "${LOCAL_SOURCE}" && -f "${REPO_ROOT}/package.json" ]]; then
	LOCAL_SOURCE="${REPO_ROOT}"
fi

echo "==> INSTALL_ROOT=${INSTALL_ROOT}"
echo "==> SOURCE=${LOCAL_SOURCE}"

APT_PACKAGES=(curl ca-certificates git)
missing_apt=()
for pkg in "${APT_PACKAGES[@]}"; do
	if ! dpkg -s "${pkg}" >/dev/null 2>&1; then
		missing_apt+=("${pkg}")
	fi
done

if [[ "${SKIP_APT:-0}" == "1" ]]; then
	echo "==> Skipping apt (SKIP_APT=1)"
elif ((${#missing_apt[@]} == 0)); then
	echo "==> Packages already installed"
else
	echo "==> Installing packages: ${missing_apt[*]}"
	export DEBIAN_FRONTEND=noninteractive
	apt-get update -qq
	apt-get install -y -qq "${missing_apt[@]}"
fi

echo "==> Service user ${APP_USER}"
if ! getent group "${APP_GROUP}" >/dev/null; then
	groupadd --system "${APP_GROUP}"
fi
if ! id "${APP_USER}" >/dev/null 2>&1; then
	useradd --system \
		--gid "${APP_GROUP}" \
		--home-dir "${INSTALL_ROOT}" \
		--shell /usr/sbin/nologin \
		--comment "GP Converter" \
		"${APP_USER}"
fi
install -d -m 755 -o "${APP_USER}" -g "${APP_GROUP}" "${INSTALL_ROOT}"

gp_convert_fix_permissions "${INSTALL_ROOT}" "${APP_USER}" "${APP_GROUP}"

if [[ ! -f "${INSTALL_ROOT}/.env" ]]; then
	echo "==> Writing ${INSTALL_ROOT}/.env"
	tmp="$(mktemp)"
	cat > "${tmp}" <<EOF
PORT=${PORT}
HOST=127.0.0.1
ORIGIN=${ORIGIN}
BODY_SIZE_LIMIT=52428800
DATA_DIR=${INSTALL_ROOT}/data
EOF
	install -m 640 -o "${APP_USER}" -g "${APP_GROUP}" "${tmp}" "${INSTALL_ROOT}/.env"
	rm -f "${tmp}"
fi

gp_convert_deploy_code "${LOCAL_SOURCE}" "${INSTALL_ROOT}" "${APP_USER}" "${APP_GROUP}"
gp_convert_verify_deploy "${INSTALL_ROOT}" "${PORT}"

echo ""
echo "Install complete."
echo "Wire nginx /gp-convert/ → 127.0.0.1:${PORT} (see deploy/SERVER-DEPLOY.md / AppsLanding template)."
echo "Health: curl -sf http://127.0.0.1:${PORT}/gp-convert/api/health"

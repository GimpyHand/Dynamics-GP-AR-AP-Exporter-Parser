#!/usr/bin/env bash
# Fast code deploy: optional git pull → rsync → bun install → build → restart.
#   cd /home/alex/code/gp-convert
#   git pull origin migration
#   sudo ./deploy/update.sh
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=lib/paths.sh
source "${SCRIPT_DIR}/lib/paths.sh"
# shellcheck source=lib/permissions.sh
source "${SCRIPT_DIR}/lib/permissions.sh"
# shellcheck source=lib/deploy-code.sh
source "${SCRIPT_DIR}/lib/deploy-code.sh"

INSTALL_ROOT="${CANONICAL_INSTALL_ROOT}"
SOURCE_DIR="$(gp_convert_resolve_source_dir)"
GIT_BRANCH="${GIT_BRANCH:-migration}"
APP_USER="${APP_USER:-gp-convert}"
APP_GROUP="${APP_GROUP:-gp-convert}"
PORT="${PORT:-${PORT_DEFAULT}}"
PULL=1

usage() {
	cat <<EOF
Usage: sudo ./deploy/update.sh [options]

Pull (optional) + deploy checkout → ${CANONICAL_INSTALL_ROOT}, rewrite systemd, restart.

Options:
  --no-pull     Skip git pull in SOURCE_DIR
  --source DIR  Git checkout to deploy from
  --target DIR  Runtime directory (default ${CANONICAL_INSTALL_ROOT})
  -h, --help
EOF
}

while [[ $# -gt 0 ]]; do
	case "$1" in
		--no-pull) PULL=0; shift ;;
		--source) SOURCE_DIR="$2"; shift 2 ;;
		--target) INSTALL_ROOT="$2"; shift 2 ;;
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

if [[ -z "${SOURCE_DIR}" || ! -f "${SOURCE_DIR}/package.json" ]]; then
	SOURCE_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
fi

if [[ ! -f "${SOURCE_DIR}/package.json" ]]; then
	echo "SOURCE_DIR must point at a gp-convert checkout: ${SOURCE_DIR}" >&2
	exit 1
fi

echo "==> SOURCE_DIR=${SOURCE_DIR}"
echo "==> INSTALL_ROOT=${INSTALL_ROOT}"

if [[ "${PULL}" == "1" && -d "${SOURCE_DIR}/.git" ]]; then
	echo "==> git pull (${GIT_BRANCH}) in ${SOURCE_DIR}"
	sudo -u "${SUDO_USER:-${USER}}" git -C "${SOURCE_DIR}" fetch origin "${GIT_BRANCH}"
	sudo -u "${SUDO_USER:-${USER}}" git -C "${SOURCE_DIR}" checkout "${GIT_BRANCH}"
	sudo -u "${SUDO_USER:-${USER}}" git -C "${SOURCE_DIR}" pull --ff-only origin "${GIT_BRANCH}"
fi

gp_convert_deploy_code "${SOURCE_DIR}" "${INSTALL_ROOT}" "${APP_USER}" "${APP_GROUP}"
gp_convert_verify_deploy "${INSTALL_ROOT}" "${PORT}"

echo "Done. Runtime: ${INSTALL_ROOT}"

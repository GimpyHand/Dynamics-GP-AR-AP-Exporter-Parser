# Shared install paths for gp-convert deploy scripts.
# Canonical runtime: /var/www/apps/gp-convert
# Checkout on devops: /home/alex/code/gp-convert

CANONICAL_INSTALL_ROOT="/var/www/apps/gp-convert"
DEFAULT_SOURCE_DIR="/home/alex/code/gp-convert"
PORT_DEFAULT=4280

gp_convert_runtime_from_systemd() {
	if ! systemctl cat gp-convert.service >/dev/null 2>&1; then
		return 1
	fi
	systemctl show gp-convert.service -p WorkingDirectory --value 2>/dev/null || return 1
}

gp_convert_resolve_source_dir() {
	if [[ -n "${SOURCE_DIR:-}" ]]; then
		echo "${SOURCE_DIR}"
		return
	fi
	local script_dir="${SCRIPT_DIR:-}"
	if [[ -n "${script_dir}" ]]; then
		local repo_root
		repo_root="$(cd "${script_dir}/.." && pwd)"
		if [[ -f "${repo_root}/package.json" ]] && grep -q '"name": "gp-convert"' "${repo_root}/package.json" 2>/dev/null; then
			echo "${repo_root}"
			return
		fi
	fi
	if [[ -f /etc/gp-convert/source-dir ]]; then
		local persisted
		persisted="$(cat /etc/gp-convert/source-dir)"
		if [[ -f "${persisted}/package.json" ]]; then
			echo "${persisted}"
			return
		fi
	fi
	if [[ -f "${DEFAULT_SOURCE_DIR}/package.json" ]]; then
		echo "${DEFAULT_SOURCE_DIR}"
		return
	fi
	echo ""
}

gp_convert_persist_paths() {
	local install_root="${1%/}"
	local source_dir="${2:-}"
	install -d -m 755 -o root -g root /etc/gp-convert
	echo "${install_root}" > /etc/gp-convert/install-root
	chmod 644 /etc/gp-convert/install-root
	if [[ -n "${source_dir}" ]]; then
		echo "${source_dir}" > /etc/gp-convert/source-dir
		chmod 644 /etc/gp-convert/source-dir
	fi
}

gp_convert_install_systemd_units() {
	local install_root="${1%/}"
	local bun_bin="${install_root}/.bun/bin/bun"
	local port="${PORT:-${PORT_DEFAULT}}"
	local tmp
	tmp="$(mktemp)"
	cat > "${tmp}" <<EOF
[Unit]
Description=GP Converter (SvelteKit)
After=network.target

[Service]
Type=simple
User=gp-convert
Group=gp-convert
WorkingDirectory=${install_root}
Environment=PATH=${install_root}/.bun/bin:/usr/bin
Environment=PORT=${port}
Environment=HOST=127.0.0.1
Environment=ORIGIN=http://192.168.2.136
Environment=BODY_SIZE_LIMIT=52428800
EnvironmentFile=-${install_root}/.env
ExecStart=${bun_bin} ${install_root}/build/index.js
Restart=on-failure
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
	install -m 644 "${tmp}" /etc/systemd/system/gp-convert.service
	rm -f "${tmp}"
}

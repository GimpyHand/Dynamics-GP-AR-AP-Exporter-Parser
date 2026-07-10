# rsync checkout → runtime, bun install, build, restart.

gp_convert_deploy_code() {
	local source_dir="$1"
	local install_root="${2%/}"
	local app_user="${3:-gp-convert}"
	local app_group="${4:-gp-convert}"
	local bun_bin

	if [[ ! -f "${source_dir}/package.json" ]]; then
		echo "SOURCE_DIR missing package.json: ${source_dir}" >&2
		return 1
	fi

	bun_bin="${install_root}/.bun/bin/bun"

	echo "==> INSTALL_ROOT=${install_root}"
	echo "==> Deploy code: ${source_dir} -> ${install_root}"
	install -d -m 755 -o "${app_user}" -g "${app_group}" "${install_root}"
	rsync -a --delete \
		--exclude node_modules \
		--exclude .git \
		--exclude data \
		--exclude uploads \
		--exclude logs \
		--exclude .env \
		--exclude .bun \
		--exclude build \
		--exclude .svelte-kit \
		"${source_dir}/" "${install_root}/"

	gp_convert_fix_permissions "${install_root}" "${app_user}" "${app_group}"
	chown -R "${app_user}:${app_group}" "${install_root}"

	if [[ ! -x "${bun_bin}" ]]; then
		echo "==> Installing Bun at ${install_root}/.bun"
		sudo -u "${app_user}" env BUN_INSTALL="${install_root}/.bun" HOME="${install_root}" \
			bash -c 'curl -fsSL https://bun.sh/install | bash'
	fi
	if [[ ! -x "${bun_bin}" ]]; then
		echo "Bun install failed; expected ${bun_bin}" >&2
		return 1
	fi

	echo "==> bun install"
	sudo -u "${app_user}" bash -c "cd '${install_root}' && '${bun_bin}' install"

	if [[ ! -f "${install_root}/.env" ]]; then
		echo "ERROR: ${install_root}/.env missing. Run install.sh first." >&2
		return 1
	fi

	echo "==> bun run build (BASE_PATH=/gp-convert)"
	sudo -u "${app_user}" bash -c "cd '${install_root}' && BASE_PATH=/gp-convert '${bun_bin}' run build"

	gp_convert_persist_paths "${install_root}" "${source_dir}"
	echo "==> Writing systemd unit for ${install_root}"
	gp_convert_install_systemd_units "${install_root}"
	systemctl daemon-reload
	systemctl enable gp-convert >/dev/null

	echo "==> restart gp-convert"
	systemctl restart gp-convert
}

gp_convert_verify_deploy() {
	local install_root="${1%/}"
	local port="${2:-4280}"

	if [[ ! -f "${install_root}/build/index.js" ]]; then
		echo "ERROR: build missing at ${install_root}/build/index.js" >&2
		return 1
	fi

	local systemd_root
	systemd_root="$(gp_convert_runtime_from_systemd 2>/dev/null || true)"
	if [[ -z "${systemd_root}" ]]; then
		echo "ERROR: gp-convert.service WorkingDirectory missing after deploy." >&2
		return 1
	fi
	if [[ "${systemd_root}" != "${install_root}" ]]; then
		echo "ERROR: systemd WorkingDirectory (${systemd_root}) != INSTALL_ROOT (${install_root})" >&2
		return 1
	fi

	sleep 2
	if ! curl -sf "http://127.0.0.1:${port}/gp-convert/api/health" >/dev/null \
		&& ! curl -sf "http://127.0.0.1:${port}/api/health" >/dev/null; then
		echo "ERROR: health failed on port ${port}" >&2
		systemctl --no-pager status gp-convert || true
		return 1
	fi
	echo "==> Health ok (WorkingDirectory=${systemd_root})"
	return 0
}

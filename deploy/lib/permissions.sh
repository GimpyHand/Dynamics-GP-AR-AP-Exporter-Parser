gp_convert_fix_permissions() {
	local install_root="${1%/}"
	local app_user="${2:-gp-convert}"
	local app_group="${3:-gp-convert}"

	install -d -m 755 -o "${app_user}" -g "${app_group}" "${install_root}"
	install -d -m 750 -o "${app_user}" -g "${app_group}" "${install_root}/data"
	install -d -m 750 -o "${app_user}" -g "${app_group}" "${install_root}/uploads"
	install -d -m 750 -o "${app_user}" -g "${app_group}" "${install_root}/logs"

	if [[ -f "${install_root}/.env" ]]; then
		chown "${app_user}:${app_group}" "${install_root}/.env"
		chmod 640 "${install_root}/.env"
	fi
}

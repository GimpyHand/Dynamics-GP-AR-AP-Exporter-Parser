# Production server deploy (devops)

Runtime: **`/var/www/apps/gp-convert`**

Git checkout: **`/home/alex/code/gp-convert`**

URL: **`http://192.168.2.136/gp-convert/`**

Port: **4280** · systemd: **`gp-convert.service`**

## Normal upgrade

```bash
cd /home/alex/code/gp-convert
git pull origin migration   # switch to master after merge
sudo ./deploy/update.sh
```

## First-time install

```bash
cd /home/alex/code/gp-convert
sudo ./deploy/install.sh
```

Then add nginx (AppsLanding `deploy/nginx-devops-default.conf`):

```nginx
location = /gp-convert {
    return 301 /gp-convert/;
}

location /gp-convert/ {
    proxy_pass http://127.0.0.1:4280;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    client_max_body_size 50m;
}
```

Reload nginx: `sudo nginx -t && sudo systemctl reload nginx`

Landing link should be `/gp-convert/` (trailing slash).

## Verify

```bash
systemctl show gp-convert -p WorkingDirectory --value   # /var/www/apps/gp-convert
curl -sf http://127.0.0.1:4280/gp-convert/api/health
curl -sf http://192.168.2.136/gp-convert/ | head
```

## Notes

- Build uses `BASE_PATH=/gp-convert`
- Corrections JSON: `/var/www/apps/gp-convert/data/ar_corrections.json`
- `.env` is not overwritten by `update.sh`

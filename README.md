# GP Converter

Cadorath internal web app — convert Dynamics GP Aged AR/AP PDF reports to formatted Excel.

Replaces the Windows Tkinter desktop utility (`legacy/`).

## Stack

| Layer | Tech |
|-------|------|
| Runtime | Bun |
| UI | SvelteKit 5 + Tailwind 4 + Lucide |
| PDF | pdfjs-dist |
| Excel | SheetJS |
| Brand | [Cadorath app style guide](https://github.com/Cadorath) |

## Local dev

```bash
cp .env.example .env
bun install
bun run dev    # http://127.0.0.1:4280
```

```bash
bun test
bun run build
BASE_PATH=/gp-convert bun run build   # prod behind nginx
```

## Usage

1. Choose **Detailed (AR)** or **Summary (AP)**
2. Upload a GP aged trial balance PDF
3. Convert → preview → download `{name}_Parsed.xlsx`
4. AR only: upload `*_Parsed_Reviewed.xlsx` to train corrections (`data/ar_corrections.json`)

## Production (devops)

| | |
|---|---|
| URL | `http://192.168.2.136/gp-convert/` |
| Runtime | `/var/www/apps/gp-convert` |
| Port | `4280` |

```bash
cd /home/alex/code/gp-convert
git pull origin migration   # or master once merged
sudo ./deploy/update.sh
```

See [deploy/SERVER-DEPLOY.md](deploy/SERVER-DEPLOY.md).

## Legacy

Python desktop sources live in [`legacy/`](legacy/) for reference.

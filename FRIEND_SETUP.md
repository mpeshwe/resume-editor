# Resume Editor Setup (For Friends)

Use this guide to run the app in Docker with minimal setup.

## 1) Prerequisites

- Install Docker Desktop (Mac/Windows) or Docker Engine + Docker Compose plugin (Linux).
- Verify Docker works:

```bash
docker --version
docker compose version
```

## 2) Clone the Repo

```bash
git clone <your-repo-url>
cd resume-editor
```

## 3) Optional Config (OpenAI / Google Sheets Features)

If you only need resume editing + PDF compile, you can skip this section.

```bash
cp .env.example .env
```

Set the OpenAI key (interactive, safer for shell history):

```bash
read -s -p "Enter OPENAI_API_KEY: " OPENAI_API_KEY && printf "\nOPENAI_API_KEY=%s\n" "$OPENAI_API_KEY" >> .env && unset OPENAI_API_KEY && echo
```

Then edit `.env` if needed:

- `OPENAI_API_KEY=...` (required for bullet rephrase and JD skill summary)
- `OPENAI_MODEL=gpt-4o-mini` (default already set)
- Google Sheets variables if you want export-to-sheet features

Temporary key (do not save to `.env`):

```bash
export OPENAI_API_KEY="your_key_here"
./scripts/docker_setup.sh
unset OPENAI_API_KEY
```

Or for a single command only:

```bash
OPENAI_API_KEY="your_key_here" ./scripts/docker_setup.sh
```

## 4) Start Everything (One Command)

```bash
./scripts/docker_setup.sh
```

This starts:
- Frontend at `http://localhost:5173`
- Backend at `http://localhost:5000`

## 5) Verify It Is Running

- Open `http://localhost:5173` in your browser.
- In the Prompt view, use **Backend Settings** to configure paths, OpenAI model/API URL, Google Sheets settings, and set/rotate/clear the OpenAI API key from UI.
- Optional backend health check:

```bash
curl http://localhost:5000/health
```

Expected response:

```json
{"status":"ok"}
```

## 6) Stop the App

```bash
./scripts/docker_stop.sh
```

## Useful Commands

- View logs:

```bash
docker compose logs -f
```

- Rebuild after code changes:

```bash
docker compose up --build -d
```

- Remove containers + network (keep local data in `./data/Tailored`):

```bash
docker compose down
```

- Remove containers + network, and delete local stored data:

```bash
docker compose down
rm -rf ./data/Tailored
```

## Troubleshooting

- Port already in use (`5173` or `5000`):
  - Stop the conflicting process or change port mapping in `docker-compose.yml`.
- Docker permission issue on Linux:
  - Add your user to `docker` group or run Docker with proper permissions.
- PDF compile errors:
  - Backend image includes TeX; check backend logs with `docker compose logs -f backend`.
- OpenAI features fail:
  - Ensure `.env` has a valid `OPENAI_API_KEY`, then restart containers.

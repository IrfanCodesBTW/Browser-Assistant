# Deploy the backend to Render

The extension needs an HTTP API, not a terminal on your Mac. This puts the FastAPI
backend on [Render](https://render.com) and points the extension at it, so nothing
has to run locally.

## What gets deployed

| Item | Value |
|---|---|
| Blueprint | [`render.yaml`](../render.yaml) at the repository root |
| Image | [`server/Dockerfile`](../server/Dockerfile), Python 3.11 with hashed requirements |
| Start | `python main.py`, which binds `0.0.0.0:$PORT` when Render provides `PORT` |
| Health | `GET /health` (public, so Render can probe it) |
| Storage | `/tmp/scan_history.db`, recreated on every restart |

Render injects `RENDER_EXTERNAL_HOSTNAME`, which the request guard accepts
automatically. Any other hostname must be listed in `SERVER_ALLOWED_HOSTS`.

## Environment variables

| Key | Required | Notes |
|---|---|---|
| `GROQ_API_KEY`, `GROQ_API_KEY_2`, `GROQ_API_KEY_3` | Yes for text/vision | Same keys as `server/.env`. Rotated automatically on rate limits. |
| `ASSISTANT_API_TOKEN` | Yes for a public deployment | Long random string. Every route except `/health`, `/practice` and `/favicon.ico` requires it in `X-Assistant-Token`. |
| `OLLAMA_TIMEOUT_SECONDS` | Recommended | `20` on a host without Ollama, so a missing fallback fails fast. |
| `HISTORY_DB_PATH` | Optional | `/tmp/scan_history.db` keeps SQLite on writable storage. |
| `SERVER_ALLOWED_HOSTS` | Optional | Extra comma-separated hostnames, for a custom domain. |

Generate the token once and keep it somewhere safe:

```bash
openssl rand -hex 32
```

## Deploy with the blueprint

1. Push this repository to GitHub. Render builds from the repository, not from your Mac.
2. In Render: **New → Blueprint**, choose the repository, then **Apply**.
3. Render asks for the `sync: false` values: the three Groq keys and `ASSISTANT_API_TOKEN`.
4. Wait for the first build, then open `https://<service>.onrender.com/health`. It should return `{"status":"ok", ...}`.

## Deploy through the API

```bash
curl -X POST https://api.render.com/v1/services \
  -H "Authorization: Bearer $RENDER_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{
    "type": "web_service",
    "name": "browser-assistant-api",
    "ownerId": "OWNER_ID",
    "repo": "https://github.com/OWNER/browser-assistant",
    "branch": "main",
    "autoDeploy": "yes",
    "serviceDetails": {
      "env": "docker",
      "plan": "free",
      "region": "oregon",
      "healthCheckPath": "/health",
      "envSpecificDetails": {
        "dockerContext": "./server",
        "dockerfilePath": "./Dockerfile"
      }
    }
  }'
```

The repository must be connected to the Render account first, otherwise Render
rejects the `repo` field. Connect it once under **Account Settings → GitHub**.

## Point the extension at it

1. Open the extension popup and find the **Connection** card.
2. **Server URL**: `https://<service>.onrender.com`
3. **Access token**: the `ASSISTANT_API_TOKEN` value.
4. **Save**. `online (Groq ✓)` means the server answered *and* the token was accepted.

Leave both fields empty to go back to `http://127.0.0.1:8000`.

## Keep a free instance awake

Free web services sleep after 15 minutes without traffic. The repository ships
[`.github/workflows/keepalive.yml`](../.github/workflows/keepalive.yml), which pings
the health endpoint every five minutes. Set one repository secret:

```bash
gh secret set ASSISTANT_SERVICE_URL --body "https://<service>.onrender.com"
```

Caveats worth knowing:

- GitHub delays scheduled runs under load, and disables schedules after 60 days
  without repository activity. Commit occasionally, or use an uptime monitor instead.
- Render may restart a free service at any time; the next request waits about a minute.
- 750 free instance hours per workspace per month covers one always-on service in a
  31-day month (744 hours). A second free service can exceed the allowance.
- The free instance has no persistent disk, so scan history resets on restart.
- A paid Starter instance never sleeps and removes the keep-alive requirement.

## Rotating the token

Change `ASSISTANT_API_TOKEN` in Render, wait for the restart, then save the new value
in the extension popup. The old token stops working immediately.

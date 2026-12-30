# Collab Server Deployment

Review-format support can roll out gradually: older apps can still collaborate
on scripts without pending formatting proposals, and newer apps can use older
servers with format suggesting disabled. The server blocks legacy clients from
rooms containing the new mark and blocks proposals while a legacy peer is present.

Current Yjs files are written only under `DATA_DIR/review-v1/`. The original
legacy files stop receiving updates. **Rolling back directly would restore stale
pre-upgrade content.** Stop sessions, back up both directories and migrate the
latest accepted scripts into fresh sessions before downgrading; never copy raw
review-v1 state into the legacy directory. See [review compatibility](review-compatibility.md).

## Current Production

The public collab server runs on a self-hosted VM behind Caddy as part of the
combined Docker image (see `deploy/docker-compose.combined.yml`).

| Protocol | URL |
|----------|-----|
| HTTPS | `https://collab.open-draft.com` |
| WSS | `wss://collab.open-draft.com` |
| Health | `https://collab.open-draft.com/health` |

Quick check:

```bash
curl https://collab.open-draft.com/health
curl https://collab.open-draft.com/auth/config
```

**Deploy the collab server before the app that offers Suggest invites.** A
collaborator invited to suggest is held to suggesting by their client and by
the server (`src/services/suggestionGuard.ts`), which refuses any change from
them that is not their own suggestion. A server older than the Suggest
permission accepts the role but checks nothing, so a new app against an old
server gets the role with no enforcement behind it — the client alone, which
anyone can change. The order is therefore always:

1. Deploy the new collab server image.
2. Then release or update the app.

The same server update makes Read Only connections read-only on the server
too, gives each suggester an id from their invite (so two people invited
under the same name cannot withdraw each other's suggestions), and lets a
suggester link a Beat Board beat to a scene. An old app against the new
server keeps working: suggestions without an id go by name, as before.

The id is worked out from the invite token, so it belongs to the invite, not
the person: everyone who joins with one shared link signs as one suggester,
and someone invited again with a new link cannot withdraw the suggestions
they made with the old one (the writer can still reject them).

**Invite codes are off until you switch them on.** They let two people write
together with no account, so anyone who can reach the server can open a
session on it. Deploy a server that has the feature, then set:

| Variable | Default | Meaning |
|----------|---------|---------|
| `INVITE_CODE_SESSIONS` | off | `1` offers invite-code sessions at `/cowrite` |
| `INVITE_CODE_MAX_SESSIONS` | `50` | How many can be open at once |
| `INVITE_CODES_PER_USER` | `5` | Codes one person can have in use at a time, over all their windows |
| `INVITE_CODES_PER_ADDRESS` | `25` | The same for one network address |

None of these limits can be switched off: anything but a whole number from 1
up gives the default. With no accounts, a person is a random id that their app
keeps, and an altered app could make up new ones; the limit per address is what
holds then. Raise it if many people share one address, such as an office. The
address comes from the last entry in `X-Forwarded-For` when `NODE_ENV` is
`production`, so the proxy in front must set that header.

`/health` reports `cowriteProtocol: 1` once they are on. Until then the app
says that the server does not offer invite codes; invite links are unaffected.
The connection limits below cover these connections too.

**A leaked code lets a stranger in.** Whoever has one can open the script, and
with a Co-Edit code change it, until the host revokes it or ends the session.
The app warns the host of this where codes are made.

These sessions are end-to-end encrypted. The server only passes on what it
cannot read: it keeps each session in memory while it is open and writes
nothing about it to disk or to the database. It can see IP addresses, the
number of people, their roles, and the timing and size of what they send. It
enforces Read Only and revoked codes. If the server restarts, the host's app
opens the session again and the same codes keep working. All of a session's
connections must reach the same server process.

While a suggester is connected, the server keeps a second copy of that
document in memory to try their changes on before applying them — budget
about twice the document's size for each document with a suggester in it.

### Connection limits

Each script open in a live session holds one WebSocket connection.

| Variable | Default | Meaning |
|----------|---------|---------|
| `WS_MAX_CONNECTIONS_PER_IP` | `50` | Open at once from one network address; the next is refused with 429 |
| `WS_MAX_CONNECTIONS_PER_USER` | `10` | Open at once by one person |
| `WS_MAX_CONNECTIONS_TOTAL` | `500` | Open at once on the whole server; the next is refused with 503 |

`0` switches a limit off; anything but a whole number gives the default. The
address is the last entry in `X-Forwarded-For` when `NODE_ENV` is `production`,
so the proxy in front must set that header (Caddy does). Without it, everybody
counts as the proxy's one address. An IPv6 address counts by its /64 network.
Raise the per-address limit if many people share one address, such as a school.
`connections` in `/health` shows the total and the number of addresses.

The Cloud Run service below is an alternative deployment target — useful for
free-tier hosting or when you don't want to run a VM. Both layouts are
supported; pick whichever fits your operational model.

---

## Option A — Google Cloud Run

### URLs (legacy / fallback)

| Protocol | URL |
|----------|-----|
| HTTPS | `https://opendraft-collab-267958344432.us-central1.run.app` |
| WSS | `wss://opendraft-collab-267958344432.us-central1.run.app` |
| Health | `https://opendraft-collab-267958344432.us-central1.run.app/health` |

## GCP Project

| Setting | Value |
|---------|-------|
| Project ID | `opendraft-app` |
| Project Number | `267958344432` |
| Billing Account | OpenDraft (`011A68-37FD6B-93D32A`) |
| Region | `us-central1` |
| Service Name | `opendraft-collab` |
| Image | `us-central1-docker.pkg.dev/opendraft-app/opendraft/opendraft-collab` |

## Cloud Run Configuration

| Setting | Value | Reason |
|---------|-------|--------|
| min-instances | 0 | Scale to zero (free tier) |
| max-instances | 1 | Cap costs |
| Memory | 256Mi | Minimum viable for Node.js |
| CPU | 1 | Single vCPU |
| Timeout | 3600s | WebSocket connections stay alive up to 1 hour |
| Session Affinity | Enabled | Sticky sessions for WebSocket |
| Auth | Allow unauthenticated | Public endpoint |

## Free Tier Limits (Monthly)

- 2 million requests
- 360,000 GB-seconds of memory
- 180,000 vCPU-seconds of compute
- 1 GB egress to North America

## Enabled APIs

- Cloud Run (`run.googleapis.com`)
- Cloud Build (`cloudbuild.googleapis.com`)
- Artifact Registry (`artifactregistry.googleapis.com`)

## Architecture

Cloud Run terminates TLS at the load balancer, so:
- Clients connect via `https://` and `wss://` (encrypted)
- The container receives plain `http://` and `ws://` on port 8080
- No `TLS_CERT` or `TLS_KEY` needed in the container

## Environment Variables

Set via Cloud Run service configuration:

| Variable | Value |
|----------|-------|
| NODE_ENV | production |
| JWT_SECRET | (auto-generated, stored in Cloud Run) |
| DB_TYPE | sqlite |
| DATA_DIR | /app/data |
| DOC_IDLE_TIMEOUT_MINUTES | 30 |
| WS_MAX_CONNECTIONS_PER_IP | 50 |
| WS_MAX_CONNECTIONS_PER_USER | 10 |
| WS_MAX_CONNECTIONS_TOTAL | 500 (default) |
| RATE_LIMIT_WINDOW_MS | 900000 |
| RATE_LIMIT_MAX | 100 |
| CORS_ORIGINS | Cloud Run URL + localhost + Tauri origins |

## Data Persistence

SQLite data is **ephemeral** on Cloud Run — lost when the instance scales to zero. This is acceptable because:
- Collaboration sessions are temporary
- Documents are stored client-side (Tauri SQLite / browser)
- The collab server only holds in-flight Yjs state

For persistent data, upgrade to Cloud SQL PostgreSQL (set `DB_TYPE=postgresql`).

## Redeployment

From the `collab-server/` directory:

```bash
# Rebuild and deploy
gcloud builds submit \
  --tag us-central1-docker.pkg.dev/opendraft-app/opendraft/opendraft-collab \
  --project=opendraft-app --quiet

gcloud run deploy opendraft-collab \
  --image=us-central1-docker.pkg.dev/opendraft-app/opendraft/opendraft-collab \
  --region=us-central1 --project=opendraft-app --quiet
```

Or use the script:

```bash
./deploy-cloudrun.sh opendraft-app
```

## Adding Google OAuth

```bash
gcloud run services update opendraft-collab \
  --region=us-central1 --project=opendraft-app \
  --update-env-vars='GOOGLE_CLIENT_ID=xxx,GOOGLE_CLIENT_SECRET=yyy'
```

## Updating CORS Origins

When deploying a web frontend, add its URL to CORS:

```bash
gcloud run services update opendraft-collab \
  --region=us-central1 --project=opendraft-app \
  --env-vars-file=env.yaml
```

## Monitoring

```bash
# Health check
curl https://opendraft-collab-267958344432.us-central1.run.app/health

# View logs
gcloud run services logs read opendraft-collab \
  --region=us-central1 --project=opendraft-app --limit=50

# View service details
gcloud run services describe opendraft-collab \
  --region=us-central1 --project=opendraft-app
```

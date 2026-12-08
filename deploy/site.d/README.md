# Extra Caddy routes for the app's host

Caddy reads every `*.caddy` file in this folder into the `{$DEMO_HOST}` site
block of `Caddyfile` / `Caddyfile.combined`, ahead of the app's catch-all.
Use it to add routes on a server without editing the tracked Caddyfile, which
would conflict on the next `git pull`.

No `*.caddy` file is committed (they are git-ignored), so a fresh install
serves only the app. To turn one on, copy an example and reload Caddy:

```bash
cd deploy
cp site.d/open-draft-website.caddy.example site.d/website.caddy
docker compose -f docker-compose.combined.yml exec caddy caddy reload --config /etc/caddy/Caddyfile
```

(`docker-compose.yml` instead of `docker-compose.combined.yml` for the
per-service stack.) The first time, after the `git pull` that brings this
folder's mount, recreate the Caddy container instead of reloading it; this
leaves the app container alone:

```bash
docker compose -f docker-compose.combined.yml up -d caddy
```

## Examples

- `open-draft-website.caddy.example`: OpenDraft's own website (landing page,
  blog, FAQ, user manual, robots.txt, sitemap), published to GitHub Pages by
  `.github/workflows/deploy-manual.yml`, served under the app's host. Only the
  server behind https://open-draft.com needs it.

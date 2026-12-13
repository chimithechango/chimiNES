# SteamGridDB proxy for chimiNES

**Optional.** chimiNES works without this: it reaches SteamGridDB with
libcurl.js through a Wisp proxy (set under Account → Advanced), so players only
need to paste their API key in Settings → Artwork.

Deploy this Worker if you'd rather use your own relay. SteamGridDB's API
doesn't send CORS headers, so a web page can't call it directly; this Worker
only forwards SteamGridDB API calls and SteamGridDB CDN images.

## Deploy (free Cloudflare account)

```bash
cd steamgriddb-proxy
npx wrangler deploy
```

Wrangler prints a URL like `https://chimines-sgdb-proxy.<you>.workers.dev`.
Paste it in chimiNES under Settings → Artwork → Advanced. Each player's key is
sent with their own requests; the Worker stores nothing.

## API key

Get a free key at https://www.steamgriddb.com/profile/preferences/api, then either:

- each player pastes their own key into chimiNES → Settings → Artwork (normal setup), or
- for a private copy, keep one key on the Worker so nobody has to enter one:

  ```bash
  npx wrangler secret put SGDB_KEY
  ```

## Lock it to your site (recommended if the key lives on the Worker)

Uncomment `ALLOWED_ORIGINS` in `wrangler.toml` and redeploy.

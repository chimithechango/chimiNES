# chimiNES server

One small Cloudflare Worker that gives chimiNES its online features:

- **Accounts (optional):** username, display name, profile picture, bio and colour. A password is optional: without one the account works only in the browser that created it; with one you can sign in anywhere. Passwords are hashed with PBKDF2-SHA256 (100,000 rounds, random salt).
- **Cloud backup:** each account keeps a copy of its ROMs, game details (titles, cover art, banners, favourites), trophies, RetroAchievements unlocks and play time. Signing in on another device restores them.
- **RetroAchievements relay:** retroachievements.org doesn't send CORS headers and wants a client User-Agent, so chimiNES talks to it through `/ra`. Only the requests an emulator needs are forwarded.
- **Netplay:** a public lobby, join-by-code rooms and a WebSocket relay for inputs, chat and game data.

Everything is stored in Durable Objects with SQLite storage, which the Workers free plan supports. Nothing else (no KV, R2 or D1) is needed.

## Deploy (once)

```sh
cd server
npx wrangler deploy
```

Wrangler prints a URL like `https://chimines-server.<you>.workers.dev`. Put it in `DEFAULT_SERVER` near the top of the "chimiNES server" section of `index.html`:

```js
const DEFAULT_SERVER = 'https://chimines-server.<you>.workers.dev';
```

Players can also point their own copy at a different server under **Account → Advanced**.

Optional: to let only your own site use the server, set `ALLOWED_ORIGINS` in `wrangler.toml` (comma-separated, e.g. `https://you.github.io,http://localhost:8000`).

## Run locally

```sh
cd server
npx wrangler dev --port 8787
```

Then open chimiNES, go to **Account → Advanced** and enter `http://localhost:8787`.

## Limits

Per account: up to 400 games, 4 MB per ROM, 400 MB in total. Netplay rooms hold up to 8 people (2 players, the rest watch). On the free plan, Durable Objects allow 100,000 requests a day; a netplay session sends about 20 small messages a second per player (inputs are batched), so heavy use may need the paid plan.

## API

| Method | Path | What it does |
| --- | --- | --- |
| POST | `/api/register` | `{ username, password?, displayName?, avatar?, bio?, color? }` → `{ token, profile, hasPassword, usage }` |
| POST | `/api/login` | `{ username, password }` → same as register |
| POST | `/api/logout` | Ends this session |
| GET / PATCH | `/api/me` | Read / update profile (`displayName`, `avatar`, `bio`, `color`) |
| POST | `/api/me/password` | `{ current?, password }` sets or changes the password and signs other browsers out |
| POST | `/api/me/delete` | `{ password? }` deletes the account and its backup |
| GET | `/api/sync` | Achievements, play time and the list of backed-up ROMs |
| PUT | `/api/sync/achievements`, `/api/sync/stats` | Merge (never removes unlocks; keeps the larger play time) |
| PUT / GET / PATCH / DELETE | `/api/roms/:sha1` | Upload (raw bytes, `X-Rom-Name` header), download, update details, remove |
| GET | `/api/users/:username` | Public profile |
| POST | `/ra` | RetroAchievements `dorequest.php` relay |
| GET / POST | `/netplay/rooms` | List public rooms / get a new room code |
| GET (WebSocket) | `/netplay/ws/:code` | Join a room (`?host=1` to create it) |

Authenticated calls send `Authorization: Bearer <token>`.

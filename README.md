 <img width="636" height="327" alt="B" src="https://github.com/user-attachments/assets/7600cfa7-ce19-410e-bf89-39bf3b8eb5cd" />


chimiNES

[PORTION OF THE UI IN THIS PROGRAM WAS CREATED WITH THE ASSISTANCE OF ARTIFICIAL INTELLIGENCE]

chimiNES is a lightweight, browser-based NES emulator built with HTML, CSS, and JavaScript (index.html, css/style.css and js/app.js), using JSNES as its backend for NES emulation. its a customizable frontend with JavaScript-based emulation to bring classic NES gaming to the browser without requiring a traditional installation or build process.

the frontend provides an interactive interface for loading ROMs, configuring controls, adjusting display settings, and managing experimental features. JSNES handles the core NES emulation, while chimiNES builds on top of it with additional interface customization, rendering options, and input functionality.

what's new in the remaster

adding games: pick one or more .nes files, a .zip, or a whole folder (the folder button next to add rom), or drop any of them anywhere on the page. zips are unpacked in the browser (including zips inside zips and zips inside folders), subfolders are searched, files that aren't NES ROMs are skipped, and a game that's already in your library isn't added twice. a single game starts right away; several are added to the library.

runs entirely on github pages: there's no chimiNES server. accounts, backups, RetroAchievements and netplay all work from the static site.

accounts (optional): click the avatar in the top-right corner to create an account with a username, display name, profile picture, bio and colour. the account lives in your browser. a password is optional: it encrypts your backups (AES-GCM, key derived with PBKDF2) and you need it to restore them. it can't be recovered if you forget it. you can change your password, edit your profile, sign out or delete the account from the same menu.

backup: every account is backed up automatically to your browser's LocalStorage: profile, trophies, RetroAchievements unlocks, play time, and your ROMs with their details and cover art (gzipped, and encrypted if you set a password). LocalStorage holds about 5 MB per site, so games are added most recently played first until the backup is full; the account page lists any that didn't fit. after signing out, choose restore → from this browser to get the account back. LocalStorage is erased when a browser's site data is cleared, so you can also download a backup file (all your games) from the account page and restore it on any device with restore → from a backup file. nothing is uploaded anywhere.

trophies and RetroAchievements: a trophies page has 24 chimiNES trophies (first game, play time, save states, netplay, and more) and real RetroAchievements: sign in with a free retroachievements.org account and chimiNES looks up each game, shows its achievements with progress, and unlocks them as you play (softcore mode). retroachievements.org doesn't accept requests from web pages, so chimiNES uses [libcurl.js](https://github.com/ading2210/libcurl.js) to make the request through a [Wisp](https://github.com/MercuryWorkshop/wisp-protocol) proxy, the networking layer of Mercury Workshop's Scramjet. TLS is end to end, so the proxy only passes encrypted bytes along. the default proxy is wss://wisp.mercurywork.shop/; you can set your own under account → advanced.

netplay and multiplayer: the netplay page lets you host a room for any game in your library (listed in the public lobby or private), and friends join by code, invite link or the lobby. players connect directly to each other over WebRTC; [Trystero](https://github.com/dmotz/trystero) finds the other players through public Nostr relays, and the host's browser keeps the room (seats, kicks, the lobby listing). the guest doesn't need the ROM: it's sent to them. players stay in lockstep (both machines run the same frames with the same inputs), with automatic input delay from ping, a desync check that resyncs from the host, spectators, room chat (also in-game), shared pause, and host controls for starting, restarting, swapping player 2 and removing people. some strict networks (symmetric NAT, some mobile carriers) block direct connections. local two-player on one keyboard or two controllers still works as before.

webgpu display pipeline: the game screen is drawn by a WGSL shader on the GPU. it handles sharp pixel scaling, scanlines, screen curvature, a phosphor mask, bloom, vignette, color fringing and every color mode in one pass. browsers without webgpu fall back to canvas 2d automatically (with scanlines, vignette and color modes).

effect presets: clean, soft crt, crt and arcade, each with sliders to fine-tune.

console-style interface (playstation 5 + nintendo switch + retroarch): a home screen of game tiles whose art fills the background, a big play button, and retroarch's animated xmb ribbon. save states use a retroarch xmb browser (games across, saves down). while playing, esc (or start+select / the home button on a gamepad) opens a retroarch-style quick menu with resume, save, load, reset, screen effect, speed, audio, game details, fullscreen and home. everything works with arrow keys, enter and esc, or a gamepad (d-pad, a = ok, b = back, x = details, y = layouts, start = settings). leaving a game pauses it; coming back resumes it.

layouts: the layouts button on the home screen opens a menu of 14 home-screen layouts with live previews: console, switch, playstation, xmb, cover flow, library grid, shelf, big picture, list, sidebar, spotlight, compact, minimal and arcade. keyboard and gamepad navigation work in every one.

save states with thumbnails, relative timestamps and one-key shortcuts (F2 save, F4 load).

game details (steam-style properties): click the pencil on a game card, the banner, or "game details" while playing, or right-click a game. set a custom title, cover art, banner, developer, year, genre, description and favorite. cover and banner images can be uploaded, dropped in, or captured from the game screen or a save screenshot; you can also drop an image straight onto a game card. favorites get a star and a "favorites first" sort, and search matches titles, genres, developers and years.

steamgriddb artwork: search steamgriddb right from game details and pick a cover or banner from community artwork. new games can get their cover, banner, official title and year automatically, and settings → artwork has a "find artwork for all games" button. players only need a free steamgriddb api key (steamgriddb.com → preferences → api).

steamgriddb: paste your free steamgriddb api key in settings → artwork. steamgriddb doesn't accept calls straight from web pages, so chimiNES makes them with libcurl.js through the same wisp proxy as RetroAchievements (encrypted end to end). nothing needs deploying; steamgriddb-proxy/ is an optional relay you can use instead (settings → artwork → advanced).

menu sound effects: clicks, blips and chimes for navigating, selecting, going back, opening and closing panels, toggles, sliders, launching a game, pausing, saving and errors. they're synthesized live (no sound files), come in "8-bit" and "soft" styles, and can be turned off or turned down in settings → play → menu sounds.

28 full themes: every original chimiNES theme (neon blue is still the default) plus steam deck, epic night, synthwave, famicom, pocket green, paper and snow. each theme recolors the whole interface, not just the accent. the classic glowing-panel look is back as the "glow" style, with a "flat" style as an option. ambient glow lights the page with the game's colors.

bug fixes: typing in the cheat boxes no longer triggers game buttons (letters like A, S, Z, X were blocked), keys no longer get stuck when the window loses focus, the "auto-start" toggle actually works now, audio latency stays capped at high speeds, the emulator no longer spirals when it falls behind, autosave no longer reads the whole database every second, a failed rom load no longer leaves the previous game half-broken, and switching games autosaves the one you were playing.

features

JSNES integration: uses the JSNES JavaScript library to emulate NES hardware and run compatible games in the browser.

ROM importing: load compatible .nes ROM files directly through the interface.

experimental zapper support: uses mouse input for light-gun interactions in games that use the zapper.

customizable themes: includes a LOT of ui themes.

display scaling: offers multiple scaling levels for adjusting the game viewport.

playback speed controls: adjust emulation speed using a range of playback multipliers.

color rendering: includes monochrome, sepia, color-vision simulations, high contrast, and inverted colors.

fullscreen mode: expand the game viewport for a more immersive experience.

keyboard controls: interact with games using keyboard input.

theme-aware interface: adapts panels, buttons, dropdowns, and other interface elements to the selected theme.

crt mode: an overlay that mimics the look of a classic crt television.

backend and architecture

chimiNES uses a client-side architecture built around three core technologies:

HTML: provides the application structure and user interface.

CSS: controls the visual design, themes, layout, and responsive interface elements.

JavaScript: manages application logic, JSNES integration, ROM loading, input handling, playback speed, screen scaling, and rendering-related settings.

JSNES serves as the underlying emulation engine, responsible for simulating the NES system. chimiNES provides the surrounding application layer, connecting emulator functionality to the user interface and adding features such as experimental mouse-based Zapper input, customizable themes, and display options.

the application is designed to run in a modern web browser, with no dedicated backend server required for its core functionality.

getting started

download the repository.

open the main HTML file in a compatible web browser.

import a compatible NES ROM through the built-in interface.

customize the theme, display scaling, playback speed, and controls.

start playing.

project goals

chimiNES aims to make NES emulation accessible directly in the browser while expanding on the standard emulation experience through interface customization, flexible display settings, and experimental input features.

notes

commercial game ROMs are NOT included, you have to source them yourself.

users are responsible for ensuring they have the right to use the ROMs they load.

JSNES and other third-party libraries or assets retain their respective licenses and attribution requirements.

game compatibility and experimental features may vary depending on the ROM and browser.

if there are any bugs then submit an issue and i'll fix it.

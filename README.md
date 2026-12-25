# Hajin Cup (working title) — camel racing

Arabian-style camel race on a straight desert course: eight robot-jockeyed camels on a groomed sand track,
each owner following their camel in an SUV or pickup on the asphalt roads either side of the rails, Saudi
flags and palms lining the roads, a full grandstand and majlis at the finish.
Three.js + TypeScript + Vite, standalone.

```
npm install
npm run dev      # http://localhost:5173  (also on your network: open the Network address Vite prints)
npm run build    # dist/
npm run preview  # play the built game, also on your network
```

**Online:** https://camel-cup.pages.dev (Cloudflare Pages, project `camel-cup`). A new version goes up with

```
npm run build
npx wrangler pages deploy dist --project-name camel-cup --branch main
```

`public/_headers` lets browsers keep the built files. Rooms opened there need the internet (see below).

**On a phone (same Wi-Fi):** open the *Network* address `npm run dev` prints (for example `http://192.168.1.37:5173`). The dev server sends phones about 25 MB in 170 files; to play rather than develop, `npm run build` and `npm run preview` load much faster.
Phones with little memory, few cores or a weak graphics chip start on Low graphics, and so do TVs; everything else starts on High (tablets always). The resolution adapts to keep
the race smooth, and a device that still can't keep up goes to a lower level after the race and stays there, unless the player has picked one in Settings (`src/util/device.ts`, `startQuality` in `src/settings.ts`).

**On a TV, as the host:** open the address in the TV's browser, press Multiplayer and Host, and people join from their phones with the QR code. The remote is all it takes.
The arrows move a bright highlight to the nearest button that way and OK presses it. Back closes the panel on top or goes back one screen; during a race it opens
the pause menu, and with riders in the room it asks before the room closes. One press is one step, whether the TV sends a key or goes back in the browser's history, and it never leaves the page (the TV's Home button does).
Host also asks for full screen. In full screen a browser may use the first Back to leave that, which no page can prevent: the room and the race go on.
Text and buttons are larger there and stay 5% of the picture away from its edges. TVs are told by the name their browser gives, or as Android without a touch screen (`isTV` in `src/util/device.ts`).
`/?tv=1` in the address treats any screen as a TV, for a box that isn't recognised or to try it on a computer; `/?tv=0` turns that off. The TV's browser has to be Chromium 94 or later: LG and Samsung from 2023 on, and Android TV with an up-to-date browser.
So far this has been tried in Chrome on a computer only, not on a real TV.

**Before the race:** the eight camels stand in a line in the open desert. Use the arrows, swipe, ←/→ (or A/D),
or tap a numbered dot, and the camera glides to the next camel. Each one shows its **max speed** (km/h),
**max stamina** and when to sprint. The camels are equal: what one has in speed another has in stamina, so a fast one
sprints late and a stayer early. The computer's riders race by the same rules as people.

**In the race:** a speedometer at the bottom (blue up to Pace, gold for a Sprint), stamina and the course at the top. The
names stand over the camels from the countdown to the end, a rider's own name where a person rides, and shrink with distance.
Over the line each one shows the place it came in.

**Controls:** **Sprint** (W/↑ or the gold button) runs at top speed and burns stamina; **Pace** (S/↓ or the blue button)
gallops a little slower and spares the stamina; after an early sprint it wins some back (`RACE.recovery`). Hold either one; Space sprints too, and the last one pressed wins. Changing over doesn't break the run: with neither held the camel
paces on for a second (`RACE.letGo`), and only then slows to a stop. Run the bar empty and the camel is tired:
it drops to pace and can't sprint again until it has recovered some stamina. A/D or ←/→ drift across the track
· C or 1–3 camera · Esc/P pause · M mute. The buttons work with touch and the mouse. On the screens around a race the arrows
move a highlight from button to button and Enter presses the one in it (on a computer from the first arrow on, until the mouse is used); on the camel selection ←/→ change the camel.

**Stamina guide:** the course strip is green from the point where a sprint lasts to the line. It is worked out all the time from the
stamina left: sprint too early and the green shrinks toward the finish, take the stamina logo and it grows. Short messages go with it: pace
first, too early, and "Sprint now!" where the green begins. The practice run teaches it as its last step, with the
race as a plan on the card: how much to pace, how much to sprint, and the camel on it. Finish anywhere but first and the results remind you to watch stamina against the distance.

**Stamina logo:** each race has one sponsor logo painted on the sand, in a golden ring under a column of light, a little past half way. A camel that runs over it
gets half of its stamina back, once; computer riders too. For its rider, a big +50% comes up with a chime, the stamina bar
flashes, and the logo flares and vanishes from their screen. The logo (one of `public/logos/`) and its lane are picked at random for every race, and
the phones in a room are told the host's pick. There is none in practice. To add a logo, put a square picture in `public/logos/` and list it in `src/race/boost.ts`.

**Sponsor boards:** the same logos stand along both rails all the way from the start to just past the finish, each in turn, never the
same one on both sides.

**Home:** the pause menu, the results and the lobby's back arrow lead back to the home screen, to change between single player and multiplayer at any time.
In a room this closes the room for everyone, so with riders in it the game asks first; "Back to lobby" in the same menu keeps the room. A rider leaves the room with
Home in the phone's Settings or under the results, and can join again with the room ID.

**Cameras:** chase (riding just behind the hump, the default) · side (tracking outside the rail) · TV (long lens from the stands side), picked in Settings or with C / 1–3.
The finish camera and slow motion cut in automatically when you're in the fight at the line; once you are home, the camera faces the camels coming in, then the winner if that one is far ahead.

**Multiplayer:** everyone rides on their own phone or computer (scan the QR code, type a name, pick a camel and, on a touch screen, the controls: Two-finger or Easy), in the full 3D race
seen from their own camel. The host's screen shows the same race as live television: an automatic director cuts between a
close shot of riders running together, side-on, from the front, from a crane, from the rail, over a rider's shoulder and a long lens up the
run-in, with a name over every camel (its rider's, or its own where the computer rides) and the standings at the side. Nobody has to be in every picture; close duels, the
leaders and whoever hasn't been seen for a while decide what comes next, and every rider is shown coming home.
Only the host starts the race, once somebody is there to ride. Start waits until the race has loaded on every rider's phone (pressing it again starts anyway).
The host's page runs the race and sends it to the phones 20 times a second; they send back the riding. A phone that is
still loading, or can't show 3D, rides on the same race screen without the picture. When a phone goes quiet for more than a second, the computer rides its camel
until it is back; when the host goes quiet for about five, the phones connect again by themselves.
With "Host plays too" on in the lobby, the host goes to the camel selection, types a name and takes a free camel there (on a touch screen the controls too), and rides it on the host's screen, with the keys,
the mouse or touch. That screen then shows the race from the host's camel instead of the broadcast. A phone can host this way too.

**Without the internet:** the computer that serves the game (`npm run dev` or `npm run preview`) also brings phones and host together, with PeerJS's own
connection server at `/peer`. The same Wi-Fi is all a room needs then, with the code scanned or typed. Where that server is missing, on a website for example, they meet
through PeerJS's public one, which needs the internet.

**Did you know…?** The loading screen shows one fact about camels and hajin racing, and so does a rider's phone while its race loads (not on a
phone too short to hold it). Facts are picked at random, and none comes back on a device before all of them have been shown.

**Settings** (same options as Shabra-Qamar, saved in the browser): Ambience and Sound effects switches, Language
(العربية / English, right-to-left in Arabic; `/?lang-en` in the address opens in English and `/?lang-ar` in Arabic, and the device keeps it), Graphics (Low / Medium / High,
applied live; crowd size, scenery, parked cars, finer models and anti-aliasing follow on the next visit), Camera, Key hints, Camera shake, Full screen (not on iPhone and iPad; the home screen and the lobby have a button for it too).
The sound button next to pause (or M) mutes everything. While the game isn't active (another tab, window or app, or a locked phone) all sound stops, and goes on from there on return. A host's TV view keeps its sound while another window is in use, as long as its page is in sight.

**Graphics presets.** Shadows of everything that stands still (stands, rails, gantries, signs, flags, palms, crowd)
are baked once into a long static shadow map at load; the live shadow map only carries camels, jockeys and cars.
*Low*: resolution 1.25×, no anti-aliasing, no live shadow map (soft blob shadows under camels and cars), flat sky
light, no surface normal maps, coarser models and ground, sparser crowd and scenery. *Medium*: 1.5×, live 1024 shadow map, sky light and
normal maps. *High*: 2×, live 2048 soft shadows, lens flare, sun rays and a light summer haze.

## Home screen art

The home screen (between loading and the camel selection) shows `public/ui/home-bg.webp` full-bleed, cropped to fill any screen; until that file exists it shows the loading screen's drawn desert. Use a 16:9 landscape image, at least 1920×1080, with the main subject in the middle third: the title sits over the top quarter and PLAY over the bottom quarter, and tall phone screens crop the sides.

## Commentary and recorded sound

An Arabic race caller in the style of Gulf camel racing: a welcome ("بسم الله وعلى بركة الله"), then one unbroken
chant from the off to the line (the leaders by name, chasers by name, neck number or colour, distance calls, short
verses), the winner chanted home and a goodbye, a different one each time, in Saudi dialect through the track's loudspeakers. The script is
`tools/chant-lines.mjs`; it is recorded in long takes, which the game cuts into phrases when it loads them.

```
node tools/chant-lines.mjs           # write the script to tools/commentary-script.md, count characters
npm run chant -- --all --dry         # list the takes still to be recorded, and their characters
npm run chant -- --only=finish,after # record these takes into public/audio/chant
npm run audio -- --dry               # the crowd, footsteps, grunts and music (tools/sounds.mjs)
```

A cue marked `"held": true` in `public/audio/chant/<take>.json` is in the recording but not wanted: it is cut around and never played. `.env`
(git-ignored, read only by the recorders in `tools/`): `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID_MALE`,
`ELEVENLABS_MODEL_ID`. Without recordings the game falls back to its synthesised sounds and the caller stays silent.
Commentary can be switched off in Settings.

## Assets

| File | Used for |
|---|---|
| `assets/models/camel/camel.glb` | Rigged camel: every runner is a skinned copy with a procedural pace/gallop, its own coat colour and markings, a saddle blanket skinned to the same bones, halter and robot jockey |
| `assets/models/people/fahad.glb`, `omar.glb` | The audience (seated, standing, riding in pickups) as instanced, pre-posed meshes with per-person thobe and shemagh/ghutra colours, three levels of detail; the razfa troupe |
| `assets/models/props/rifle.glb` | Rifles carried by the razfa troupe in front of the majlis |
| `assets/models/plants/*.glb` | Date palms, desert scrub and garden plants (wind sway, sun-bleached tint) |

If a model fails to load the game falls back to the procedural camel / simple figures / procedural palms.

## Code layout

| Path | What |
|---|---|
| `src/main.ts`, `src/Game.ts` | Entry point; game flow (menu → intro → countdown → race → results), pause, frame loop |
| `src/core/` | `RenderSurface` (renderer, resize, adaptive resolution), `loadContent` (asset loading → world, cars, camel factory) |
| `src/game/` | `RaceDirector` (live camera, finish cam, slow motion, excitement), `Broadcast` (the multiplayer host's automatic TV director), `RaceSounds` (race/car events → audio), `Commentary` (what the race caller says, and when) |
| `src/config.ts`, `src/settings.ts` | Course, roads, venue, field size, car counts, colours; quality presets and saved settings |
| `src/assets/` | GLB manifest and loader (Meshopt), models and shapes prepared at build time (`generatedCache`), skinning helpers |
| `src/camel/` | `GltfCamel`, `CamelAsset`, `tack`, `ProceduralCamel` (fallback), `types` |
| `src/people/` | `Crowd`, `PeopleAsset`, `Performers` (razfa troupe) |
| `src/cars/` | `CarModels`, `CarFleet` |
| `src/world/` | `World`, `environment`, `terrain`, `course`, `venue`, `vegetation`, `flags`, `textures`, `boostPads` (the logo on the sand), `logoWalls` (the sponsors' boards on the rails) |
| `src/race/` | Race sim and random field; `boost` (the stamina logo), `guide` (where the green zone begins, and the stamina messages) |
| `src/camera/` | `CameraRig` (all shots), `groupShot` (the broadcast's moving shots of a group of camels), `MenuFraming` (menu view offset) |
| `src/input/` | Keyboard/touch `Input`, `TwoFinger` gestures, `RideControls` (both together, for the race screen), `PlayerInput` type; `keys` (which key was pressed, also on remotes that leave its code empty), `BackButton` (Back on a TV's remote, as a key or as a step back in the history) |
| `src/multi/` | `RaceHost` (the room: seats, phones coming and going, sending the race), `RaceFollower` (a phone's copy of the host's race) |
| `src/pad/` | `Pad` (a rider's page: join, camel, race, results), `PadSession` (its connection), `FlatRace` (the race screen without the 3D picture), `RunRhythm` |
| `src/net/` | `protocol` (the messages between host and phones), `PeerRoom` (WebRTC room), `peer` (which connection server to use), `prepare` (keeps the page moving while the browser gets ready for the first link), `shareUrl` |
| `src/fx/` | `Dust`, `CamelPost` (grade, vignette, grain), `ScreenFeed` (big-screen feed), `LensFlare` (High: sun rays, lens ghosts, summer haze), `ContactShadows` |
| `src/audio/` | `CamelAudio` (buses; recorded crowd, wind, footsteps with synthesised fallbacks; horns), `Commentator` (strings the recorded phrases into one chant, through a loudspeaker), `chantTake` (cuts a take into phrases) |
| `src/ui/` | `Hud` mounts the views: `Loader`, `HomeView`, `LobbyView`, `MenuView`, `RaceHud`, `Messages`, `PauseView`, `SettingsView`, `ResultsView`, `AskView` (a question over everything, as before a room closes), `TouchControls`; `controlsChoice` (Two-finger or Easy, next to the name and camel); `Remote` (from button to button with a remote or the arrow keys); `dom` helpers |
| `src/i18n/` | `locale` (English → Arabic strings, `tr()`, language switch: direction, title, static text), `trivia` (the "Did you know…?" facts: one row each, in both languages) |
| `src/util/` | `format` (ordinals, clock, margins, Arabic digits), `device` (phone, tablet, TV or computer), `fullscreen`, `storage`, `noZoom` (iPhones keep the page at its size), `parts`, `noise`, `image` |
| `src/styles/` | `index.css` imports the per-area sheets; `tv.css` has the remote's highlight and the sizes on a TV |
| `tools/shrink-models.mjs` | Writes the small copies of the models that the game loads (`assets/generated/*.glb`) from the originals in `assets/models/`. Run it after changing a model, then `bake-models` |
| `tools/bake-models.cjs` | Prepares the crowd's poses, the saddle blanket, the ground, the mountains and the cars ahead of time (`assets/generated/*.bin`; the `-low` ones are for Low graphics), so phones don't have to. Run it after changing a model, a car's shape (raise `CAR_VERSION`) or the land; until then the game prepares them on the device |
| `tools/bake-surfaces.cjs` | Paints the pictures of the ground, the course and the roads (`assets/surfaces/*.webp`; the `-low` ones are for Low graphics). Run it after changing how one is painted |
| `tools/vite-peer-server.js` | The connection server for rooms without the internet, in `npm run dev` and `npm run preview` |
| `tools/viewer.html` | Dev asset lab: `http://localhost:5173/tools/viewer.html` |

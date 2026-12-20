# Hajin Cup (working title) — camel racing

Arabian-style camel race on a straight desert course: eight robot-jockeyed camels on a groomed sand track,
each owner following their camel in an SUV or pickup on the asphalt roads either side of the rails, Saudi
flags and palms lining the roads, a full grandstand and majlis at the finish.
Three.js + TypeScript + Vite, standalone.

```
npm install      # also copies the Draco/KTX2 decoders to public/decoders
npm run dev      # http://localhost:5173  (also on your network: open the Network address Vite prints)
npm run build    # dist/
```

**On a phone (same Wi-Fi):** open the *Network* address `npm run dev` prints (for example `http://192.168.1.37:5173`).
Phones start on Low quality (change it under the gear), get touch buttons, and go fullscreen when you tap *Line up*.

**Before the race:** the eight camels stand in a line in the open desert. Use the arrows, swipe, ←/→ (or A/D),
or tap a numbered dot, and the camera glides to the next camel. Each one shows its **max speed** (km/h),
**max stamina** and a star **rating**: fast camels tire quickly, stayers can sprint for longer.

**Controls:** **Sprint** (W/↑ or the gold button) runs at top speed and burns stamina; **Pace** (S/↓ or the blue button)
gallops a little slower and wins stamina back. Space switches between them. Run the bar empty and the camel is tired:
it drops to pace and can't sprint again until it has recovered some stamina. A/D or ←/→ drift across the track
· C or 1–3 camera · Esc/P pause · M mute. The buttons work with touch and the mouse.

**Cameras:** chase (riding just behind the hump, the default) · side (tracking outside the rail) · TV (long lens from the stands side), picked in Settings or with C / 1–3.
The finish camera and slow motion cut in automatically when you're in the fight at the line.

**Settings** (same options as Shabra-Qamar, saved in the browser): Ambience and Sound effects switches, Language
(العربية / English, right-to-left in Arabic; `?lang=ar` in the address opens in Arabic), Graphics (Low / Medium / High,
applied live; crowd size, scenery, parked cars and anti-aliasing follow on the next visit), Camera, Key hints, Camera shake, Full screen.
The sound button next to pause (or M) mutes everything.

**Graphics presets.** Shadows of everything that stands still (stands, rails, gantries, signs, flags, palms, crowd)
are baked once into a long static shadow map at load; the live shadow map only carries camels, jockeys and cars.
*Low*: resolution 1×, no anti-aliasing, no live shadow map (soft blob shadows under camels and cars), flat sky
light, no surface normal maps, sparser crowd and scenery. *Medium*: 1.5×, live 1024 shadow map, sky light and
normal maps. *High*: 2×, live 2048 soft shadows, lens flare and sun rays, a warmer summer haze, and heat mirage
shimmering on the far track and roads.

## Home screen art

The home screen (between loading and the camel selection) shows `public/ui/home-bg.jpg` full-bleed, cropped to fill any screen; until that file exists it shows the loading screen's drawn desert. Use a 16:9 landscape image, at least 1920×1080, with the main subject in the middle third: the title sits over the top quarter and PLAY over the bottom quarter, and tall phone screens crop the sides.

## Commentary and recorded sound

An Arabic race caller in the style of Gulf camel-race commentary (opening "بسم الله وعلى بركة الله", roll calls
of the leading three, lead changes by name, neck number or colour, distance calls, the winner chanted), plus a
recorded crowd, desert wind, camel footsteps and grunts. Everything is recorded once with ElevenLabs:

```
npm run audio -- --dry   # list every line and sound, count characters
npm run audio            # record what's missing into public/audio (needs .env, see below)
```

`.env` (git-ignored, read only by `tools/make-audio.mjs`): `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID_MALE`,
`ELEVENLABS_MODEL_ID`. The lines live in `tools/audio-lines.mjs`. Without recordings the game falls back to its
synthesised sounds and the commentator stays silent. Commentary can be switched off in Settings.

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
| `src/game/` | `RaceDirector` (live camera, finish cam, slow motion, excitement), `RaceSounds` (race/car events → audio), `Commentary` (what the race caller says, and when) |
| `src/config.ts`, `src/settings.ts` | Course, roads, venue, field size, car counts, colours; quality presets and saved settings |
| `src/assets/` | GLB manifest and loader (Draco/KTX2/Meshopt), skinning helpers |
| `src/camel/` | `GltfCamel`, `CamelAsset`, `tack`, `ProceduralCamel` (fallback), `types` |
| `src/people/` | `Crowd`, `PeopleAsset`, `Performers` (razfa troupe) |
| `src/cars/` | `CarModels`, `CarFleet` |
| `src/world/` | `World`, `environment`, `terrain`, `course`, `venue`, `vegetation`, `flags`, `textures` |
| `src/race/` | Race sim and random field |
| `src/camera/` | `CameraRig` (all shots), `MenuFraming` (menu view offset) |
| `src/input/` | Keyboard/touch `Input`, `PlayerInput` type |
| `src/fx/` | `Dust`, `CamelPost` (grade, vignette, grain), `ScreenFeed` (big-screen feed), `LensFlare` (High: sun rays, lens ghosts, summer haze), `BlobShadows` (Low) |
| `src/audio/` | `CamelAudio` (buses; recorded crowd, wind, footsteps with synthesised fallbacks; horns), `Commentator` (plays the recorded lines) |
| `src/ui/` | `Hud` mounts the views: `Loader`, `MenuView`, `RaceHud`, `Messages`, `PauseView`, `SettingsView`, `ResultsView`, `TouchControls`; `dom` helpers |
| `src/i18n/locale.ts` | English → Arabic strings, `tr()`, language switch (direction, title, static text) |
| `src/util/` | `format` (ordinals, clock, margins, Arabic digits), `device`, `parts`, `noise`, `image` |
| `src/styles/` | `index.css` imports the per-area sheets |
| `tools/viewer.html` | Dev asset lab: `http://localhost:5173/tools/viewer.html` |

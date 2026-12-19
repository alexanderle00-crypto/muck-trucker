# Muck Trucker

An original 3D off-road mud racing game for the browser, built with [three.js](https://threejs.org/). It needs no build step and no install.

![Muck Trucker screenshot](screenshot.png)

Drive a lifted 4x4 down winding dirt tracks. Plough through mud bogs, fly off ramps, collect fuel cans and pass every gate before the clock runs away from you.

## Play

**Online:** <https://alexanderle00-crypto.github.io/muck-trucker/>. This link works once GitHub Pages is on: Settings → Pages → Deploy from a branch → `main` / root.

**Locally:** ES modules need an HTTP server, so double-clicking `index.html` won't work:

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>.

## Controls

| Key | Action |
| --- | --- |
| W / ↑ | Gas |
| S / ↓ | Brake / reverse |
| A D / ← → | Steer |
| Space | Handbrake (slide!) |
| R | Reset to last gate (+3 s penalty) |
| M | Mute |
| P | Pause |
| Esc | Back to track select |

## Playing on iPad

Open the link in Safari and hold the iPad sideways.

- **Touch controls:** ◀ ▶ on the left; **DRIFT**, **BRAKE** and **GAS** on the right. Use several fingers at once, and slide a thumb between ◀ and ▶ without lifting it.
- **Pause** ❚❚ and **reset** ↺ buttons sit at the top of the screen. The game also pauses itself when you leave Safari.
- **Tilt steering:** tap **Steering: Buttons** on the menu to switch to tilt, then allow motion access. Hold the iPad sideways like a steering wheel.
- **Full screen:** in Safari tap Share → **Add to Home Screen**. The game then opens full screen from its own icon.

Phones work the same way, but the iPad is the target.

## Features

- Three procedurally generated tracks: **Bog Hollow**, **Peat Ridge** and **Swamp Gulch**
- Mud that drags you down, cuts your grip and sprays everywhere, and slowly coats your truck brown
- Ramps and crests that launch you into the air
- A fuel system with collectible cans
- Gates, a checkered finish, a minimap, and best times saved in your browser
- A synthesized engine sound (Web Audio, no audio files)

## Project layout

```
index.html            page + HUD/menus
style.css             UI styling
game.js               terrain, truck physics, race logic, rendering
lib/three.module.js   vendored three.js r160 (MIT, see lib/THREE-LICENSE)
```

## Credits

This is an original fan project inspired by the mud-racing genre. All code, track design and visuals here are original. It is not affiliated with or endorsed by any existing game or publisher.

## License

MIT. See [LICENSE](LICENSE).

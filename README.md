# Muckline

An original 3D downhill and dirt-jump mountain bike game for the browser, built with [three.js](https://threejs.org/). It needs no build step and no install. It works on a computer or an iPad, and two players can share one screen or race on two devices.

**Play:** <https://alexanderle00-crypto.github.io/muck-trucker/> (turn on GitHub Pages: Settings → Pages → Deploy from a branch → `main` / root).

## What you do

![Muckline screenshot](screenshot.png)

Ride down muddy trails where gravity and momentum do most of the work. Pump the backsides of rollers for speed, pop off the lips and throw tricks in the air. Land lined up with the slope, or you wipe out.

- **Three trails:** **Pine Drop** (downhill: rollers, berms, drops, mud), **Clay Pits** (dirt jump park: doubles and tabletops) and **Timber Yard** (wooden kickers, plank stairs, deck drops).
- **Tricks:** backflips, frontflips, 360s, whips and barspins. Combining trick types in one jump multiplies the score, and a sketchy landing halves it.
- **Garage:** earn coins from every run and unlock the Ridgeline trail bike and the Gravity Sled downhill rig, plus frame colours.
- **Replays:** watch your runs with chase, trackside or orbit cameras, in slow motion.
- **Settings:** graphics quality, sound, touch button size and hints.

## 2 players on one screen

Choose **2 players** in the lobby, then pick how to split the screen:

- **Left | Right:** two halves side by side.
- **Top / Bottom:** two halves stacked, with the top half upside down so two people can sit across from each other with the iPad flat on a table. It works with the iPad upright or sideways.

Each player gets their own camera, score and full set of touch buttons. The highest total (tricks plus time bonus) wins.

## 2 players on 2 devices

Choose **2 devices** in the lobby. One person taps **Host a game** and reads out the 4-letter code; the other types it in. The host picks the trail, and the race starts on both screens together. You see each other on the trail but can't bump into each other. The highest total wins.

- Both devices need internet to find each other. After that, the race data goes straight between them when it can, which is fastest on the same Wi-Fi.
- The introduction is made by the free public [PeerJS](https://peerjs.com/) server, with a relay as a fallback on networks that block direct connections. No account is needed.
- Inside a Claude artifact, the artifact's own live room is used instead.

## Controls

| | Keyboard (solo / player 1) | Player 2 keyboard | Touch |
| --- | --- | --- | --- |
| Pedal / brake | W / S (or ↑ / ↓ solo) | ↑ / ↓ | PEDAL / BRAKE |
| Steer | A / D | ← / → | ◀ ▶ |
| Pump / pop | hold & release Space | Right Shift or Enter | POP |
| Backflip / frontflip (air) | S / W | ↓ / ↑ | BRAKE / PEDAL |
| Spin (air) | A / D | ← / → | ◀ ▶ |
| Whip | Q / E | . / , | WHIP |
| Barspin | F | / | BAR |
| Back to checkpoint | R | Backspace | ↺ |
| Pause | P / Esc | | ❚❚ |

## Run it locally

ES modules need an HTTP server:

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>. On iPad, Safari → Share → **Add to Home Screen** plays it full screen.

## Project layout

```
index.html            screens, menus
style.css             UI, HUD, touch controls, split screen
net.js                links two devices (WebRTC or artifact room)
game.js               trails, bike physics, tricks, riders, split screen, replays
lib/three.module.js   vendored three.js r160 (MIT, see lib/THREE-LICENSE)
lib/peerjs.min.js     vendored PeerJS 1.5.5 (MIT, see lib/PEERJS-LICENSE)
```

## Credits

An original fan project inspired by browser mountain-bike games. All code, trails, bikes and visuals here are original. It is not affiliated with or endorsed by any existing game.

## License

MIT. See [LICENSE](LICENSE).

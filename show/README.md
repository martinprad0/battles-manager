# Show server (event laptop)

One process on the laptop that runs OBS. Nothing on the way to the screen
goes over the internet.

| Address | What |
|---|---|
| http://127.0.0.1:8100/ | the manager (editor). The second tab is **En vivo**: scene, background, speed, team on stage, brackets, VS, black |
| http://127.0.0.1:8101/live?show | the screen: OBS Browser Source, 3840×2160 |
| ws://127.0.0.1:8100/ws | show channel (editor → server → screen) |
| http://127.0.0.1:8100/envivo | the En vivo controls alone, full window: run of show, scenes, scene editor, teams |
| http://127.0.0.1:8101/live?show&scene=<id> | preview of one scene, whatever is on air |
| POST http://127.0.0.1:8100/upload?name=<file> | a picture or video from the editor into `show/media` (header `x-show-upload: 1`; a taken name gets `-2`) |

**Scenes are files** in `calicapitalfest/show/` (`scenes/*.json`, `teams.json`,
`rundown.json`, `media/`). The server watches the folder. The format, and how
to add or change scenes, is in `calicapitalfest/show/SCENES.md`.

- **Show state** (`~/.local/share/calicapitalfest-show/show.json`): saved on
  every change. Every client gets the whole state on connect and after every
  change. If anything restarts, the screen keeps the last picture and comes
  back by itself within about 2 s.
- **Screen options** (`caps.json`): the last screen's scenes, backgrounds and
  teams, so the editor has its buttons before OBS is open.
- **Tournaments** (`…/games/*.json`): the editor saves locally, so the screen
  has the change at once. They sync with Firestore by `updatedAt`, newest wins:
  - phone edits on torneos.figarofigaro.org arrive within about a second;
  - local edits upload in the background;
  - while offline they queue and upload when the connection is back, unless
    Firestore has something newer by then.
- **Key**: `~/.config/calicapitalfest-show/service-account.json` (chmod 600,
  never in a repo). If it's missing, the server runs local-only.

## Run

    node node_modules/vite/bin/vite.js build                        # this repo (the editor)
    (cd ../calicapitalfest && node node_modules/vite/bin/vite.js build)   # the screen
    node show/server.js                                             # or the systemd unit next to this file

Keys in the En vivo tab (not while typing): Space next cue of the run of
show, B black, S moves the battle competitors one place.

OBS Browser Source settings:
- URL `http://127.0.0.1:8101/live?show`, width 3840, height 2160.
- Turn **off** "Shutdown source when not visible" and "Refresh browser when
  scene becomes active".
- Add `&debug` to the URL to see fps and whether the channel is connected.

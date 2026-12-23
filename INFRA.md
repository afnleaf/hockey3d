# Infrastructure
hokej is one HTML file. It runs from `file://` or GitHub Pages and reads all NHL data through `nhl_record_relay`. The NHL API sends no CORS headers, so the browser cannot call it directly.

## Data path
```
browser (file:// or https://stezup.dev/hokej)
  -> https://hokej-relay.stezup.dev   Cloudflare Tunnel 927d6636-90ca-40f1-9ff3-fdcdfd1ec20d
  -> cloudflared on box               outbound connection, no open ports
  -> 127.0.0.1:8790 nhl_record_relay  cache + rate limit
  -> api-web.nhle.com, api.nhle.com, assets.nhle.com
```

## Host
- Machine: `box` (NixOS, home LAN, Tailscale `box.time-phrygian.ts.net`), user `box`.
- Config: `~/.config/nixos` on box, module `hokej-relay.nix`.
- Source: flake input `hockey3d-src` (this repo, `github:afnleaf/hockey3d`). The relay builds with `rustPlatform.buildRustPackage`, so its tests run on every build. `hokej-relay/Cargo.lock` sits next to the module.
- To deploy a relay change: push here, then on box `nix flake update hockey3d-src` and `sudo nixos-rebuild switch --flake ~/.config/nixos#box`.

## Services
| Unit | Runs | Notes |
| --- | --- | --- |
| `hokej-relay.service` | `nhl_record_relay` on `127.0.0.1:8790` | `DynamicUser`, cache in `/var/lib/hokej-relay`, `Restart=on-failure`, `ProtectSystem=strict`, `ProtectHome` |
| `cloudflared-tunnel-927d6636-...service` | `services.cloudflared`, unstable package | Ingress `hokej-relay.stezup.dev` only, all else 404 |

Both start at boot. Before this module they ran by hand in tmux and died on every reboot.

## Relay settings
Environment variables, defaults in `nhl_record_relay/src/defaults.rs`:
- `RELAY_BIND` (`127.0.0.1:8790`), `RELAY_CACHE_DIR` (`cache`, holds `relay.db`).
- No `RELAY_INDEX` on box: no page at `/`, so `/` returns 404 by design. Any Origin is allowed, because `file://` sends Origin `null`.
- `RELAY_INDEX`: local use only, serves `output/index.html` at `/` (see `hokej/serve_local.sh`).

## Client side
- `hokej/build_histos.sh` bakes `RELAY_BASE` (default `https://hokej-relay.stezup.dev`) into the page.
- A push to `origin/main` that changes `hokej/` publishes the page. `.githooks/pre-push` runs `hokej/publish_pages.sh`: relay tests, build, front-end tests, a headless Chrome check against the live relay, then a commit of `hokej.html` to `afnleaf.github.io` and `chetgdp.github.io`. A failure stops the push.
- `.githooks/pre-commit` runs the front-end tests when a commit changes `hokej/`, and the relay tests (about 15 s) when it changes `nhl_record_relay/`. It tests the working folder, so a change you forgot to stage can hide a failure.
- Enable both hooks once per clone: `git config core.hooksPath .githooks`. `--no-verify` on `git commit` or `git push` skips them. `git push --dry-run` still runs the push hook and publishes.
- Relay changes are deployed by hand on the box. Deploy them before a page that needs them.
- `#relay=URL` in the page hash overrides the relay for one tab.
- Without a baked base, the page uses its own origin, or `http://127.0.0.1:8790` from `file://`.

## Secrets
- Tunnel credentials: `/home/box/.cloudflared/927d6636-90ca-40f1-9ff3-fdcdfd1ec20d.json`. Not in git or the Nix store; systemd passes it with `LoadCredential`.
- DNS for `stezup.dev` is on Cloudflare.

## Checks
```
ssh box@box systemctl is-active hokej-relay cloudflared-tunnel-927d6636-90ca-40f1-9ff3-fdcdfd1ec20d
curl -s -o /dev/null -w '%{http_code}\n' https://hokej-relay.stezup.dev/   # 404 expected (no RELAY_INDEX)
journalctl -u hokej-relay -f
```
A 530 from Cloudflare means the tunnel is down.

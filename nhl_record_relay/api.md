# NHL APIs
We want to use the *free* nhl apis to collect data and use it for analytics. There are three main apis we have discovered:

- play-by-play:     `api-web.nhle.com/v1/gamecenter/<gamedate>/play-by-play`
- EDGE:             `api-web.nhle.com/v1/edge/`
- goal replay:      `wsr.nhle.com/sprites/`

The `api-web.nhle.com` api is allowed to be used freely as far as I can tell, referring to [hokej/research/LEGALITY.md]. It requires no special headers. 

Whereas the `wsr.nhle.com` files are in a AWS static file store (S3) and can only be accessed by spoofing the headers to `NHL.com`. Which under the TOS, is not allowed. This sucks because the goal replay data is by far the most interesting to visualize in 3D. You can see the S3 urls via the public api but you are not allowed to use them. Unless for a hobby project, non commercial.

The public NHL API cannot be fetched from a user's browser, we made a relay for it.

USER <-> Relay <-> NHL API

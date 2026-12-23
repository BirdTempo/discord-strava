# API and operations

## Request path

Discord signs each interaction. Pacebird checks the timestamp, Ed25519 signature and application ID before it accepts a command. It rejects requests more than five minutes from the Worker clock.

Pacebird acknowledges the command before it contacts D1 or Strava. It completes the reply through the Discord interaction webhook. A receipt for the interaction ID blocks duplicate work for ten minutes. Webhook replies suppress mentions.

The Worker uses the [Discord interaction protocol](https://docs.discord.com/developers/interactions/receiving-and-responding). Discord requires a response within three seconds. [Cloudflare Workers](https://developers.cloudflare.com/workers/platform/limits/) gives post-response work limited time. The client sets deadlines on each network request. Pacebird stores no queue of private Discord tokens. A Worker interruption can lose an outstanding reply.

## Strava budgets

The app owner confirmed the [Strava limits](https://developers.strava.com/docs/rate-limits/) on 2026-12-23. All athletes and Discord servers share these limits.

| Budget              | UTC quarter hour | UTC day |
| ------------------- | ---------------: | ------: |
| All API requests    |              200 |   2,000 |
| Non-upload requests |              100 |   1,000 |

The counters reset at minutes 00, 15, 30 and 45, and at midnight UTC. A D1 statement reserves every applicable counter before each API attempt. A full counter blocks the whole reservation. A failed attempt still consumes its slot. The two create endpoints use only the overall budget. Updates and upload status checks also consume the non-upload budget.

The client reconciles counters with both sets of rate headers. It respects lower provider limits and other reported usage. It never raises the configured limits based on headers. A 429 stops the request. An unknown quota response pauses all calls until the next window or the provider retry time. A normal cache hit uses no Strava quota.

Each athlete can issue 12 data commands per UTC minute. This local guard includes cache hits. Link requests have a separate limit of six per ten minutes. The app makes no periodic Strava requests. The scheduled job deletes expired local records.

## Cost per action

The table counts successful v3 calls on a cold cache. It excludes the separate OAuth endpoints and Discord replies. A valid cache hit at the same Cloudflare site costs zero calls. A transient failure or expired grant can add one read attempt. The client never retries a Strava write.

| Action                                  | Calls | Reason                                                               |
| --------------------------------------- | ----: | -------------------------------------------------------------------- |
| Help, status, units, meetup, RSVP       |     0 | Local records only                                                   |
| Connect                                 |     0 | One OAuth exchange after approval                                    |
| Profile or gear list                    |     1 | Both use the same athlete response                                   |
| Gear detail                             |     2 | Check the equipment list first                                       |
| Stats                                   |     1 | One response covers all three sports                                 |
| Recent, clubs, routes, starred segments |     1 | One page per request                                                 |
| Route or segment detail                 |     1 | Fetch one resource                                                   |
| Segment efforts                         |     1 | Show up to 50 results in local pages                                 |
| Activity or splits                      |     1 | Share the same activity response                                     |
| Laps                                    |   1–2 | Prefer embedded laps. Fetch a separate list only if necessary.       |
| Zones or sensor                         |     2 | Check the activity owner first. Reuse an existing activity response. |
| Edit                                    |     2 | Verify ownership and send one update                                 |
| Star, manual activity, file import      |     1 | One confirmed change                                                 |
| Check upload                            |     1 | Manual button only                                                   |
| Disconnect                              |     0 | One OAuth revocation if an account exists                            |

### Channel links

Pacebird accepts an activity ID from a slash command or an ID or URL from a Discord form. The channel action uses only this input. It requires the same Discord user and channel. It checks message permissions, removes query parameters and suppresses mentions and link previews. The action makes no Strava call. The channel does not receive the private activity response. Test in a private server channel with permission to post links.

### Private alerts

**Get link** returns only the selected activity URL in a private reply. Pacebird checks the Discord signature and the account ID on the button. It makes no Strava request. Discord suppresses the link preview for this reply.

Only accounts with an alert preference receive direct messages. Use `/pace status` for controls. A Strava activity create event supplies the activity ID. The alert uses zero Strava API calls. The **Activity details** button requests data only after a click.

Pacebird checks the athlete, event age and consent time. It saves a job before it acknowledges the webhook. It uses an encrypted ID and a digest to prevent duplicate jobs. The Worker checks that Discord returned a one-to-one DM with the correct recipient. Each delivery uses a stable Discord nonce.

The Worker first attempts delivery after the webhook response. The cleanup job retries up to five due jobs per ten-minute run. Each job permits four attempts. A Discord 403 pauses alerts. A user can enable alerts again through status. Opt-out and account deletion remove queued jobs. Activity deletion cancels the corresponding job. A missed event or exhausted retry budget can cause a missed alert. Use `/pace recent` to check.

### Route preview

The Worker draws the first activity on each recent page from `map.summary_polyline`. It uses the GPS path in the list response. It requests no map tiles or extra Strava data. Discord receives a private PNG attachment. The Worker creates no public image URL. If the path is unavailable or Discord rejects the file, Pacebird sends the text summary. It never substitutes an older route.

## Cache and privacy

Pacebird uses a named [Cloudflare cache](https://developers.cloudflare.com/workers/runtime-apis/cache/). Each entry uses AES-GCM with a fresh nonce. The key for lookup includes the Discord account, athlete, authorization version and full API path. A different Cloudflare data center can miss a previous entry. D1 coordinates concurrent requests across sites. A second caller can receive a retry notice if the result does not reach its site.

| Record                               | Maximum cache lifetime |
| ------------------------------------ | ---------------------: |
| Upload status                        |              5 seconds |
| Recent list                          |              2 minutes |
| Activity detail, laps, zones, traces |             10 minutes |
| Other GET results                    |              5 minutes |

Account changes, writes, activity webhooks, and access or resource errors invalidate the athlete cache. A version change blocks reuse across sites. Old ciphertext expires automatically. A disconnect removes the account and its cache version. D1 stores no activity descriptions, maps or file contents. It keeps an encrypted activity ID until delivery, the last retry or expiry. Alert jobs expire after one day.

The browser link requires a private code, single-use state and a secure browser cookie. D1 stores encrypted tokens with both account IDs as authenticated data. A 12-second lease protects refresh token rotation. The Worker renews tokens on demand near expiry. It uses the [OAuth revoke endpoint](https://developers.strava.com/docs/authentication/) for disconnects.

Strava documents a [webhook challenge](https://developers.strava.com/docs/webhooks/). It does not supply a Discord-style signature for each event. Protect the unguessable callback path. Never log callback URLs, request bodies, tokens or private results. The Worker disables invocation logs and traces. It emits short error events. Treat raw development logs and third-party proxy logs as sensitive.

D1 keeps account preferences until deletion. It expires meetup records one day after the start. The cleanup interval is ten minutes. [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) can retain backups for seven or thirty days according to the plan. Reconcile deletions before you restore a backup to production.

## Troubleshoot

| Symptom               | Check                                                                                          |
| --------------------- | ---------------------------------------------------------------------------------------------- |
| No command            | Confirm the installation target. Check app permissions. Reopen Discord after a command update. |
| Link expired          | Start a new link. Use the newest code and the same browser. Allow the temporary cookie.        |
| Callback rejection    | Check the exact Strava callback host. Omit the scheme and path in that field.                  |
| No private activities | Select private or full access. Check the scopes in status.                                     |
| Missing gear or zones | Check profile access, sensor data and subscription requirements.                               |
| Request limit         | Wait until the time in the reply. Do not repeat the command rapidly.                           |
| Change has no reply   | Inspect the Strava record first. Avoid duplicate uploads and manual entries.                   |
| Meetup unavailable    | Install the app on the server. Check that the start time is still in the future.               |

Inspect only quota counters with the command below. It excludes account IDs. The check consumes no Strava quota.

```sh
npx wrangler d1 execute DB --remote --command "SELECT bucket,hits,datetime(expires,'unixepoch') AS reset_utc FROM quotas WHERE bucket IN ('all15','allDay','read15','readDay','pause')"
```

## Provider changes

Check the [API reference](https://developers.strava.com/docs/reference/) and [changelog](https://developers.strava.com/docs/changelog/) before each release. Strava removed club activity and member endpoints. It restricts segment exploration. Pacebird uses documented endpoints and avoids private mobile APIs.

The changelog announces a new API origin for January 2027. Verify its availability and subscription paths before you change `FITNESS_API`. Test in a separate application first. Keep OAuth URLs separate.

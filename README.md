# Pacebird

Use Strava in Discord. Open a personal activity card, inspect splits or sensor data, and manage your activities. Plan group meetups with separate Discord invites.

[Add to my account](https://discord-personal-fitness.birdtempo.com/personal) · [Add to a server](https://discord-personal-fitness.birdtempo.com/install) · [Command guide](https://discord-personal-fitness.birdtempo.com/#commands) · [Privacy](https://discord-personal-fitness.birdtempo.com/privacy)

## First activity

1. If your server already has Pacebird, skip this step. Otherwise, add Pacebird to your account.
2. Enter `/pace connect` in Discord. Use a direct message if your server restricts external apps.
3. Select **Continue**. Enter the eight characters from your private reply in the same browser within ten minutes.
4. Review the Strava permissions. Approve activity access.
5. Enter `/pace recent private:True`. Check the first activity’s route map if available. Select **Open 1**.
6. Select **Splits**, **Laps**, **Zones**, or **Elevation**.

**Warning** Keep the code and link private. Use only your own code. Never send your token to support.

## Get private alerts

Run `/pace status`. Select **Enable private alerts**. Each new activity alert includes **View on Strava** and [steps to share the link with friends](docs/athlete.md#share-an-activity-with-friends). Use **Turn off alerts** to stop them.

## Share activities in a channel

[Install Pacebird on the server](https://discord-personal-fitness.birdtempo.com/install). Run `/pace status` in your chosen text channel. Select **Set up automatic posts**. Check the destination. Select **Enable in this channel**. Each athlete controls their own posts. Only new activities with **Everyone** visibility qualify.

Run `/pace recent` in a server channel to post the latest public link on the requested page. Select **Open privately** for the full list and map. Discord can show a link preview with your map or stats. See the [athlete guide](docs/athlete.md#share-an-activity-with-friends).

## What the app does

| Goal                      | Commands after `/pace`                                    |
| ------------------------- | --------------------------------------------------------- |
| Account control           | `connect`, `status`, `units`, `disconnect`, `help`        |
| Personal records          | `profile`, `stats`, `gear`, `clubs`                       |
| Activities                | `recent`, `activity`, `splits`, `laps`, `zones`, `stream` |
| Routes and segments       | `routes`, `route`, `segments`, `segment`, `efforts`       |
| Changes with confirmation | `log`, `edit`, `upload`, `star`                           |
| Public group plans        | `meetup`                                                  |

In a server, `recent`, `activity`, `laps` and `splits` post a public activity link. Select `private:True` for a private reply. Other personal commands stay private. The `meetup` command publishes the text you enter and Discord RSVPs.

The [reference bot](https://github.com/dblock/discord-strava) inspired this independent TypeScript implementation. Review the [policy notes](docs/operations.md#automatic-posts) before you enable channel posts.

## Guides

- [Athlete guide](docs/athlete.md) covers examples, permissions, file imports, and group events.
- [Deployment guide](docs/deploy.md) covers local checks, app registration, Cloudflare, and recovery.
- [API and operations](docs/operations.md) covers request costs, limits, privacy, and failure modes.

## Local checks

Use Node.js 24.12 or later. Use npm with the lockfile.

```sh
npm ci
npm run check
```

The check generates Worker types, checks TypeScript, runs the Node tests, checks D1 and the cache in Miniflare, and builds the Worker. Tests use synthetic records. They need no provider credentials.

Run `npm run migrate` and then `npm run dev` for the local site. Open the URL that Wrangler prints. A fresh checkout shows the preview until you configure the apps.

## Source

| File                                                                             | Purpose                                            |
| -------------------------------------------------------------------------------- | -------------------------------------------------- |
| [catalog.ts](src/catalog.ts)                                                     | Discord command schema and browser guide           |
| [chat.ts](src/chat.ts)                                                           | Signature checks, deferred replies, replay control |
| [commands.ts](src/commands.ts), [browse.ts](src/browse.ts)                       | Command handlers and owner checks                  |
| [cards.ts](src/cards.ts), [site.ts](src/site.ts)                                 | Discord cards and web pages                        |
| [account.ts](src/account.ts), [vault.ts](src/vault.ts)                           | Account links, tokens, webhook, encryption         |
| [fitness.ts](src/fitness.ts), [quota.ts](src/quota.ts), [cache.ts](src/cache.ts) | Strava client, request limits, temporary cache     |
| [upload.ts](src/upload.ts), [meetup.ts](src/meetup.ts)                           | File transfer and Discord events                   |
| [activate.mjs](scripts/activate.mjs)                                             | Service setup                                      |

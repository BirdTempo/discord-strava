# Deployment and recovery

BirdTempo runs the Worker at `https://discord-personal-fitness.birdtempo.com`. The Worker and D1 database both use the internal name `discord-strava`. Use the same hostname in Cloudflare, Strava and Discord.

## Existing deployment

For a code change, run the checks below from the repository root. Check the Cloudflare account first. Review each pending migration before you apply it.

```sh
npm ci
npm run check
npx wrangler whoami
npx wrangler d1 migrations list DB --remote
npx wrangler d1 migrations apply DB --remote
npm run deploy
```

Run `npm run activate` only for initial setup, command changes or credential changes. Normal code deployments retain the Worker secrets. A push to GitHub only runs checks.

## New deployment

**Warning** Use a separate Worker, domain, D1 database, Discord app and Strava app for a test deployment. The repository defaults point to production.

1. Install Node.js 24.12 or later. Run `npm ci`.
2. Authenticate with `npx wrangler login`. Alternatively, provide `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` through your secure environment.
3. Check the target account with `npx wrangler whoami`. Confirm access to Workers, D1 and the DNS zone.
4. Create a database with `npx wrangler d1 create my-pacebird`. Record its name and ID.
5. Edit `wrangler.jsonc`. Set the Worker name, database name, database ID, custom domain and `PUBLIC_URL`. Keep the binding name `DB`.
6. Use an HTTPS origin without a trailing slash. Keep the file valid JSON because the activation script reads it.
7. Run `npm run migrate`. Run `npm run check`. Resolve any failure before deployment.
8. Run `npx wrangler d1 migrations apply DB --remote`.
9. Run `npm run deploy`. Wait for HTTPS to work on the new hostname. The site shows a preview first.

### Discord

1. Open the [Discord Developer Portal](https://discord.com/developers/applications). Create a dedicated application.
2. Enable **User Install** and **Guild Install** under **Installation**. Select the `applications.commands` scope for both. Add the `bot` scope for **Guild Install**.
3. Leave privileged intents off. For automatic posts, allow **View Channel**, **Send Messages** and **Embed Links**. Pacebird needs no Gateway connection.
4. Copy the application ID and public key from **General Information**. Get the bot token from **Bot**.
5. Set the privacy and terms URLs to `/privacy` and `/terms` on the HTTPS site. Use absolute URLs.

The activation script sets the interactions endpoint to `/discord`. Discord sends a signed test request to this endpoint. The script registers only `/pace`. It leaves unrelated commands intact.

### Strava

1. Open [My API Application](https://www.strava.com/settings/api). Register a dedicated app. Check its athlete capacity and access tier.
2. Set the website to the HTTPS origin.
3. Set **Authorization Callback Domain** to the host only. For BirdTempo, use `discord-personal-fitness.birdtempo.com`.
4. Copy the numeric client ID and client secret. Do not use your personal access token.

Pacebird uses `/oauth/callback` for the redirect. Strava accepts one webhook subscription per application. Activation refuses to replace an unrelated subscription.

### Activate

**Warning** Keep credentials out of chat, source control, shell history and screenshots. Do not overwrite an existing credential file.

```sh
cp -n .dev.vars.example .dev.vars
chmod 600 .dev.vars
```

Enter the first five values in `.dev.vars` with a local editor.

| Variable               | Source                                        |
| ---------------------- | --------------------------------------------- |
| DISCORD_APPLICATION_ID | Discord application ID                        |
| DISCORD_PUBLIC_KEY     | Discord public key, 64 hexadecimal characters |
| DISCORD_BOT_TOKEN      | Discord bot token without the Bot prefix      |
| STRAVA_CLIENT_ID       | Strava client ID                              |
| STRAVA_CLIENT_SECRET   | Strava client secret                          |

Leave `VAULT_KEY` and `HOOK_KEY` empty for production setup. Run `npm run activate`. The script checks both app identities and creates random keys in `.env.keys` on first use. It sends seven values to Worker secrets. The Worker uses the Discord bot token to send private alerts and automatic channel posts. It verifies the webhook, endpoint and number of commands.

**Warning** Back up `.env.keys` and `.dev.vars` in an approved secret store. Keep the keys separate for each environment. The Worker needs the original vault key to decrypt existing accounts. Never regenerate that key for an existing database.

For local integration tests with test apps, use separate random 32-byte hexadecimal keys in `.dev.vars`. Use a test HTTPS origin that reaches the local Worker. Set the origin and callback domain to match. Never expose production credentials through a development tunnel.

## Release checks

1. Open [health](https://discord-personal-fitness.birdtempo.com/health). Expect `{"status":"ok","configured":true}`. This endpoint checks D1 and the presence of configuration. It makes no Strava request.
2. Open both install links. Verify that Discord offers the correct target. Use the personal link without server access.
3. Enter `/pace help`. Verify that Discord marks the reply private.
4. Use `/pace connect` with a test athlete. Verify the domain before you approve access.
5. Use `/pace recent private:True`. Select an activity. Check units, splits and a sensor chart.
6. Run `/pace status`. Enable private alerts. Check the next private activity link. Turn off alerts if necessary.
7. Verify **Set up automatic posts** in a test channel. Check the destination before you enable it. Use **Stop automatic posts** after the test.
8. Test a public meetup only in a dedicated test channel. Join from a second account. Verify that only the host can cancel.
9. Use `/pace disconnect confirm:True` for the test account. Check the deletion reply and Strava access list.

## Recovery

- **Deployment error** — Run `npx wrangler deployments list`. Review the target version. Use `npx wrangler rollback` for a compatible version. A Worker rollback does not revert D1 or Discord commands.
- **Migration error** — Stop deployment. Inspect the remote migration list. Add a corrective migration. Preserve all previous migration files.
- **Lost local keys** — Restore both files from secure backup. Never deploy a replacement vault key over existing ciphertext.
- **Discord token exposure** — Reset the token in Discord. Update the local file. Run activation again.
- **Strava credential exposure** — Contact Strava. Rotate the secret. Update the local file. Run activation again. Follow provider instructions for affected grants.
- **Webhook conflict** — Identify the current owner. Preserve any active subscription. Use another app if the existing subscription belongs to another service.

Review the privacy notice and support address before you offer the app under a different organization. Confirm [Strava policy](https://www.strava.com/legal/api_policy) and [brand requirements](https://developers.strava.com/guidelines/) before a wider release.

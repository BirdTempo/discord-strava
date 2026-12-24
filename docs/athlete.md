# Athlete guide

## Install

Use the [personal link](https://discord-personal-fitness.birdtempo.com/personal) for your account. Use the [server link](https://discord-personal-fitness.birdtempo.com/install) if you manage a server. The server link also adds the bot. It requests View Channel, Send Messages and Embed Links. Neither link requests access to message history.

A manager can install Pacebird once for the server. Each member can then run `/pace connect` and authorize their own Strava account. Members need **Use Application Commands** in the channel. Each athlete needs a place within the [Strava app capacity](https://www.strava.com/settings/api). A personal connection does not add the bot to a server.

Enter `/pace` in the Discord command menu. Select a command. Enter values in the fields that Discord shows. Replace all sample IDs and dates with your values.

## Choose access

Use `/pace connect`. Select an access level. The default is **basic**.

| Level   | Access that Pacebird requests                                              |
| ------- | -------------------------------------------------------------------------- |
| basic   | Public resources and your activities with Everyone or Followers visibility |
| private | Basic access plus your private activities, routes, and profile             |
| edit    | Basic access plus activity changes and segment stars                       |
| full    | Private and edit access                                                    |

Use `/pace status` to check the permissions that you granted. Repeat `/pace connect` to change them. Strava can require a subscription for some endpoints. A new Strava app can have a small athlete limit. The app owner can check the [API dashboard](https://www.strava.com/settings/api).

## Get private alerts

1. Run `/pace status` after you connect your account.
2. Select **Enable private alerts**. If the status already says **On**, you need no further setup.
3. Wait for a new activity that Strava can show to Pacebird. You do not need to run a command after each activity.

Pacebird sends one private Discord message with a **View on Strava** link for each new activity event. It does not import earlier activities. Select **Activity details** to request stats. Select **Turn off alerts** to cancel future alerts and pending deliveries.

Basic access excludes Only Me activities. Use `/pace connect access:private` to include them. Strava can also report an older activity as new if you change its visibility.

If the status says **Paused**, check your Discord privacy controls. Allow direct messages from Pacebird. Discord can require a shared server. Select **Enable private alerts** again.

## Share an activity with friends

**Warning** Check the activity visibility and map privacy before you send the link. A preview can reveal personal details.

### Post new activities automatically

1. Ask a server manager to [install Pacebird](https://discord-personal-fitness.birdtempo.com/install). Use this link again if the server has only the commands.
2. Give the bot **View Channel**, **Send Messages** and **Embed Links** in the destination text channel.
3. Run `/pace status` in that channel. Select **Set up automatic posts**.
4. Check the channel name and your Strava privacy. Select **Enable in this channel**.

Each athlete sets up one destination for their own account. No further click is necessary. Pacebird posts a URL when Strava reports a new activity with **Everyone** visibility. It skips activities that started before setup. It also skips **Followers**, **Only You** and unknown visibility. Discord controls the preview. A preview can show a map or stats.

Use `/pace status` and select **Stop automatic posts** to cancel future posts. You can also do this in a direct message. To change channels, stop posts first. Repeat the steps in the new channel. Private alerts have separate controls. Ask a server manager to delete old posts if necessary.

If the status says **Paused**, check your server membership and the bot permissions. Stop automatic posts. Set them up again in the correct channel.

### Post one activity

Run `/pace recent` in a server channel to share the latest activity with **Everyone** visibility on that page. Discord can show a preview. Only you can use **Open privately** to see your full list and route map.

In a server channel, `/pace activity`, `/pace laps` and `/pace splits` post the link for the public activity you select. Use **Open privately** to see the details. For private results from the start, select `private:True` or use a direct message. If Discord blocks a channel reply, Pacebird shows your result privately.

To check a specific activity before you share it, use these steps.

1. Run `/pace recent private:True` in the destination channel. You can also select **Recent activities** from `/pace status`.
2. Select **Open 1**, **Open 2**, or the number of your activity. Check the private card.
3. Select **Share to channel**. Pacebird posts the URL immediately.

For the first activity on a page, select **Share #1 to channel** directly. You can also select **Post link here** from `/pace status` to enter a URL or ID yourself.

Direct messages do not have a channel post button. If Discord denies a manual post, check **Send Messages** and **Use External Apps**.

### Copy a private link

1. Use `/pace status`. Select **Recent activities**.
2. Select **Open 1**, **Open 2**, or the number for the activity you want.
3. Select **Get link**. Copy the private reply. It contains only the activity URL.
4. Open the Discord channel for your friends.
5. Paste the link. Check the preview. Send the message.

For the first activity on a page, select **Get link for #1** directly. New private alerts also have a **Get link** button.

If you already have the activity open in Strava, copy the URL in your browser’s address bar. Ignore the embed code.

On a Mac, press **⌘L** in the browser, then **⌘C**. In Discord, press **⌘V**. On Windows, use **Ctrl** in place of **⌘**.

The Strava mobile app also has **Share → Copy Link**. See [Strava’s link guide](https://support.strava.com/en-us/articles/15401717-how-do-i-get-and-share-links-from-strava).

Friends need permission to view the activity on Strava.

## Read your records

- Use `/pace profile` for your profile and gear list. Use `/pace gear id:g12345` to check one item.
- Use `/pace units system:imperial` to select miles and feet. Choose `metric` to use kilometers and meters.
- Use `/pace stats sport:ride` for totals from Strava. Select **run**, **ride**, or **swim** to change the sport.
- Use `/pace clubs` to list your memberships. The command does not list club members.
- Use `/pace recent private:True` for the latest route map. The map shows activity 1 on the current page if Strava supplies its GPS path.
- Look for a green start and a coral finish. North is up. The caption gives the distance per square.
- Select **View on Strava** for a street map. To share the activity yourself, [copy the link from Strava](https://support.strava.com/en-us/articles/15401717-how-do-i-get-and-share-links-from-strava).
- Use `/pace recent before:2026-12-01 private:True` for activities before midnight UTC on that date. Use **Next** for older records.
- Use `/pace activity id:123456789 private:True` for one activity. Copy the number from the activity URL or the recent list.
- Use `/pace laps id:123456789 private:True` for device laps. Use `/pace splits id:123456789 private:True` for distance intervals.
- Use `/pace zones id:123456789` for time in each zone. Strava must supply zone data.
- Use `/pace stream id:123456789 sensor:heartrate` for a trace. Other choices include altitude, power, cadence, temperature, and speed.

Each trace shows up to 32 samples at equal intervals by sample number. The horizontal axis does not indicate elapsed time. A sensor can have no data.

## Explore

Use `/pace routes` or `/pace segments`. Select a numbered button to open the corresponding result. You can also use `/pace route id:123` or `/pace segment id:456`. Keep every digit of a route ID.

Use `/pace efforts id:456` for your efforts on that segment. Pacebird fetches up to 50 efforts in one call. It shows five per page. Strava can require a subscription.

## Change your records

**Warning** Check the target ID before you confirm. Check Strava before you retry a change if the reply fails.

1. Select `/pace connect access:edit`. Choose `full` if you need access to Only Me activities.
2. Approve the necessary permissions on Strava.
3. Choose a command below. Select **True** in the confirmation field.

| Goal                  | Example                                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------ |
| Add a manual activity | `/pace log name:Track sport:Run start:2026-12-01T07:30+08:00 minutes:30 confirm:True distance:5` |
| Change a name         | `/pace edit id:123456789 confirm:True name:Hill repeats`                                         |
| Limit access          | `/pace edit id:123456789 confirm:True visibility:only_me`                                        |
| Add a segment star    | `/pace star id:456 action:add confirm:True`                                                      |
| Remove a star         | `/pace star id:456 action:remove confirm:True`                                                   |

Use the selected distance units for manual activities. Pacebird requests Only Me visibility for new activities. Check the result in Strava.

### Import a device file

**Warning** Discord receives the file. A device file can contain exact locations and health data. Use Strava directly if you do not want Discord to receive it.

1. Enter `/pace upload`.
2. Attach one FIT, TCX or GPX file up to 5 MiB. You can use a gzip file with a double extension, such as `.fit.gz`.
3. Confirm the transfer. Select **Check status** after a few seconds if Strava needs more time.
4. Open **View on Strava** when the import completes.

## Invite a group

**Warning** Everyone in the channel can see the details, host, and RSVP list. Choose a public place. Never include personal activity data.

Install Pacebird on the server. Use `/pace meetup title:Saturday trail place:North gate start:2027-01-16T08:00+08:00`. Select a future date within 90 days. Include the UTC offset or use `Z` for UTC. Discord shows each person the local time.

The host joins automatically. Select **Join**, **Leave**, or **Refresh**. Only the host can cancel. The card shows the count and up to 20 names. The buttons close at the start time. A server moderator can remove the old message.

## Disconnect

Use `/pace disconnect confirm:True` to remove your account link, preferences, queued posts, invites and RSVPs. Pacebird also requests token revocation and confirms local deletion. Old Discord messages can remain. Remove public messages separately.

You can also [revoke access on Strava](https://www.strava.com/settings/apps). Contact [BirdTempo](mailto:hello@birdtempo.com) if you need help. Include the command name and approximate UTC time. Omit codes, tokens, files, and private activity data.

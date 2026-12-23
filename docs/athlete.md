# Athlete guide

## Install

Use the [personal link](https://discord-personal-fitness.birdtempo.com/personal) for your account. Use the [server link](https://discord-personal-fitness.birdtempo.com/install) if you manage a server. Both links request application commands. Neither requests access to message history.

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

### Post in the current server channel

1. Run `/pace status` in the channel where you want the link.
2. Select **Post link here**. Enter your activity URL or numeric ID.
3. Submit the form. All channel members can see the link. Pacebird suppresses the preview.

For a one-click post, run `/pace activity id:123456789` with your own ID in the channel. Check the private activity card. Select **Post link here** to publish the URL immediately.

If you open an activity from **Recent activities**, the button asks you for the URL or ID. The button never copies data from a Strava response to a channel. Direct messages do not have a channel post button. If Discord denies the post, check **Send Messages** and **Use External Apps**, or paste the URL yourself.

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

Repeat these steps for each activity you want to share. You can skip any activity. Pacebird never posts a link automatically. Friends need permission to view it on Strava.

## Read your records

- Use `/pace profile` for your profile and gear list. Use `/pace gear id:g12345` to check one item.
- Use `/pace units system:imperial` to select miles and feet. Choose `metric` to use kilometers and meters.
- Use `/pace stats sport:ride` for totals from Strava. Select **run**, **ride**, or **swim** to change the sport.
- Use `/pace clubs` to list your memberships. The command does not list club members.
- Use `/pace recent` for the latest route map. The map shows activity 1 on the current page if Strava supplies its GPS path.
- Look for a green start and a coral finish. North is up. The caption gives the distance per square.
- Select **View on Strava** for a street map. To share the activity yourself, [copy the link from Strava](https://support.strava.com/en-us/articles/15401717-how-do-i-get-and-share-links-from-strava).
- Use `/pace recent before:2026-12-01` for activities before midnight UTC on that date. Use **Next** for older records.
- Use `/pace activity id:123456789` for one activity. Copy the number from the activity URL or the recent list.
- Use `/pace laps id:123456789` for device laps. Use `/pace splits id:123456789` for distance intervals.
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

Use `/pace disconnect confirm:True` to remove your account link, preferences, invites, and RSVPs. Pacebird also requests token revocation and confirms local deletion. Old Discord messages can remain. Remove public messages separately.

You can also [revoke access on Strava](https://www.strava.com/settings/apps). Contact [BirdTempo](mailto:hello@birdtempo.com) if you need help. Include the command name and approximate UTC time. Omit codes, tokens, files, and private activity data.

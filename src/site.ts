import { commands } from "./catalog.ts";
import { configured } from "./account.ts";

export const mark = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="38" height="38" aria-hidden="true"><rect width="48" height="48" rx="14" fill="#cafa63"/><path d="M6 14h15l7 9c3-10 9-9 11-6l5 2-6 2c-5 12-15 15-29 15l12-7H11l-4-6h11z" fill="#132822"/></svg>`;
const art = `<svg class="scene" viewBox="0 0 580 555" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="A runner on a mountain trail at sunrise">
<defs>
<linearGradient id="sky" x2="0" y2="1"><stop stop-color="#92c8c6"/><stop offset=".52" stop-color="#ffe3b3"/><stop offset="1" stop-color="#ffc29b"/></linearGradient>
<filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".67" numOctaves="3" stitchTiles="stitch"/></filter>
<path id="tree" d="M0 0l-10 38 5-2-12 31 8-3-13 30h44L9 64l8 3L5 36l5 2z"/>
</defs>
<path fill="url(#sky)" d="M0 0h580v555H0z"/>
<circle fill="#fff8d9" cx="406" cy="137" r="83"/>
<path fill="#fff4d4" opacity=".75" d="M0 74h108l72 6H0zm63 43h108l70 4H87zm374 9 90-7h53v7zm-12 26 98-4 36 4z"/>
<path fill="#81a3a2" d="M0 214l123-75 38 10 27-11 80 46 27-10 57 28 74-41 25 6 70-38 59 10v247H0"/>
<path fill="#537e80" d="M0 176l104 43 48-11 51 19 103 23 129-45 145-53v252H0"/>
<path fill="#336164" d="M0 227l72 20 75 2 138 53 117-50 43-2 135-58v268H0"/>
<path fill="#194444" d="M0 230l63 17 84 47 195 47 105-32 133-71v317H0"/>
<g fill="#194444">${Array.from({ length: 48 }, (_, i) => `<use href="#tree" transform="translate(${i * 13} ${238 + Math.sin(i * 0.096) * 38 - ((i * 31) % 35)}) scale(${0.36 + (i % 4) * 0.09})"/>`).join("")}</g>
<path fill="#9db963" d="M0 392Q220 311 414 291Q511 278 580 242v313H0"/>
<path fill="#e6d885" d="M0 414Q217 324 421 307L580 269v45Q403 330 0 514z"/>
<path fill="#0c312d" d="M0 327l101 42 137 62 342-133v257H0"/>
<g fill="#0c312d"><use href="#tree" transform="translate(11 142) scale(2.3)"/><use href="#tree" transform="translate(64 207) scale(1.7)"/><use href="#tree" transform="translate(106 261) scale(1.1)"/><use href="#tree" transform="translate(553 153) scale(1.8)"/><use href="#tree" transform="translate(506 227) scale(1)"/></g>
<path d="M156 80q9-2 14 5 4-9 14-10-9 4-13 15zm-40 17q6 0 10 4 4-7 9-7l-9 12zM199 49q9-1 12 4 5-8 12-8l-11 14z" fill="#153a33"/>
<g transform="translate(280 152) rotate(-8 50 80)">
<path fill="#112926" d="M53 82l17 20-29 34-43-7 4-9 31 1 9-25zM61 77l41 14q9 4 6 13l-5 43-9-1-1-39-35-2z"/>
<path fill="#172825" d="M47 66l33 5 15 15-13 22-15-7-11 16-24-12zM4 121l-8 11-5-5 9-21 6 1zm91 22h9l12 9-2 3H93z"/>
<path fill="#efffb0" d="M-9 125l9-20 3 1-9 23zm102 28h23v3H93z"/>
<path fill="#202f2a" d="M64 31l-24 2-26 22 6 6 24-14 17 4zm12 3 13 29 26-18-4-7-19 9-8-19z"/>
<path fill="#142e29" d="M64 31l6-12q-5-19 12-19 14 0 12 14l1 9-9 1-8 16z"/>
<path fill="#cbfc59" d="M64 26l17 4q8 10 4 19L74 76 40 65l10-23zM68 10Q68-4 84-3l12 9 10 1v3z"/>
<path d="M45 62l24-24-10 23 13 11z" fill="#88af4a"/>
</g>
<path filter="url(#grain)" opacity=".15" d="M0 0h580v555H0z"/>
</svg>`;
const css = `
*{box-sizing:border-box}body{margin:0;background:#f7f8f1;color:#122a25;font:17px/1.5 'Helvetica Neue',Arial,sans-serif}a{color:inherit;text-underline-offset:4px}header,footer,main{width:min(1160px,90%);margin:auto}header,footer,nav,.brand,.buttons,.sampleheader{display:flex;align-items:center;gap:24px}header,footer{justify-content:space-between;padding:25px 0}header{border-bottom:1px solid #d3dcd1}header a,.buttons a{text-decoration:none;font-weight:600}nav,footer{font-size:14px}.brand{gap:10px;font-size:25px;letter-spacing:-1.1px;font-weight:750}.pill,button{display:inline-flex;align-items:center;justify-content:center;gap:13px;background:#112d26;color:white;padding:15px 23px;border-radius:40px;border:0;font:inherit;font-weight:600;cursor:pointer;text-decoration:none}.pill:hover,button:hover{background:#275549}nav a:hover,footer a:hover{text-decoration:underline}.hero{display:grid;grid-template-columns:1fr 1fr;align-items:center;gap:4%;padding:clamp(42px,6vw,90px) 0}.label,small,code{font:600 12px/1.5 ui-monospace,Menlo,monospace}.label,small{text-transform:uppercase;letter-spacing:1.5px}.label{display:flex;align-items:center;gap:10px}.label:before{content:'';width:10px;height:10px;background:#81b947;border-radius:50%}h1,h2,h3,p{margin:0}h1,h2{font-size:clamp(52px,6.2vw,86px);line-height:1;letter-spacing:-.068em;margin:24px 0}h1 em{font:italic 1.04em/.94 Georgia,serif;letter-spacing:-.065em;color:#27715b}p{color:#485e57;max-width:45ch}.hero p{font-size:clamp(17px,1.53vw,21px);max-width:39ch}.buttons{margin-top:34px;flex-wrap:wrap;gap:18px}.poster{position:relative;color:white}.scene{border-radius:30px;display:block;width:100%;height:auto}.sample{position:absolute;bottom:5%;left:6%;right:6%;padding:4% 5%;border:1px solid #ffffff36;background:#152524f5;border-radius:18px;box-shadow:0 16px 25px #142d2526}.sampleheader{gap:8px;font-size:14px;font-weight:bold}.sampleheader svg{width:24px;height:24px}.sampleheader small{margin-left:auto;color:#bedaac;font-size:10px}.metrics{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-top:14px}.metrics b{font-size:clamp(17px,2.1vw,29px);letter-spacing:-.04em;display:block}.metrics span{font-size:13px;color:#c7d6cb}.metrics div+div{border-left:1px solid #ffffff36;padding-left:14px}section{border-top:1px solid #ced8ce;padding:60px 0}h2{font-size:clamp(36px,4vw,56px);margin-top:0}h3{font-size:21px;letter-spacing:-.03em;margin:14px 0 8px}.steps{display:grid;grid-template-columns:repeat(3,1fr);gap:5%}.steps small{color:#287159}.list{display:grid;grid-template-columns:1fr 1fr;gap:0 5%}details{padding:15px 0;border-bottom:1px solid #d3dcd1;font-size:15px}summary{cursor:pointer}details p{margin-top:10px}code{font-size:14px;background:#e2eedb;border-radius:6px;padding:4px 7px}.page{max-width:650px;margin:70px auto}.page p{margin:14px 0;max-width:none}.page h3{margin-top:28px}input{display:block;width:100%;max-width:330px;margin:10px 0 22px;border:1px solid #889e91;border-radius:10px;padding:14px;font:20px monospace}footer{border-top:1px solid #d3dcd1;flex-wrap:wrap}footer nav{flex-wrap:wrap}
@media(max-width:820px){.hero{grid-template-columns:1fr;gap:42px}.hero h1{font-size:clamp(50px,11.8vw,78px)}.steps,.list{grid-template-columns:1fr;gap:0}.steps article{margin:16px 0}.poster{max-width:550px}.metrics b{font-size:clamp(17px,5vw,26px)}nav{gap:14px}header{padding:17px 0}header nav a:first-child{display:none}.brand{font-size:21px}.brand svg{width:32px}.buttons{font-size:15px}section{padding:42px 0}.sampleheader small{letter-spacing:0}.sampleheader{font-size:12px}.metrics{margin-top:7px}.metrics span{font-size:11px}.metrics div+div{padding-left:8px}}
`;
function esc(s: string) {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
export function page(title: string, content: string, status = 200) {
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)} · Pacebird</title><link rel="icon" href="/icon.svg"><style>${css}</style><header><a href="/" class="brand">${mark}Pacebird</a><nav><a href="/#start">How it works</a><a href="/#commands">Commands</a><a href="/privacy">Privacy</a></nav></header><main>${content}</main><footer>© BirdTempo<nav><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="mailto:hello@birdtempo.com">Support</a><a href="https://www.strava.com/settings/apps">Strava access</a></nav></footer></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}
export function message(title: string, body: string, status = 200) {
  return page(
    title,
    `<div class="page"><h2>${esc(title)}</h2><p>${esc(body)}</p><a href="/#start">Open the guide →</a></div>`,
    status,
  );
}
export function home(env: Env) {
  const ready = configured(env);
  return page(
    "Personal fitness for Discord",
    `<div class="hero"><div><div class="label">Personal fitness for Discord</div><h1>Your workouts,<br><em>in Discord.</em></h1><p>Check your Strava activities, explore your splits and plan a group run. Choose which links to share.</p><div class="buttons"><a class="pill" href="${ready ? "/personal" : "#commands"}">${ready ? "Add to my account" : "Explore commands"} <span>↗</span></a>${ready ? '<a href="/install">Add to a server ↗</a>' : '<a href="#start">How it works ↓</a>'}</div></div>
<div class="poster">${art}<div class="sample"><div class="sampleheader">${mark}Morning trail run <small>Sample · Private</small></div><div class="metrics"><div><b>8.42 km</b><span>Distance</span></div><div><b>44:29</b><span>Time</span></div><div><b>5:17</b><span>Pace / km</span></div></div></div></div></div>
<section id="start"><h2>How it works</h2><div class="steps">
<article><small>01 / Install</small><h3>Add Pacebird to Discord</h3><p>${ready ? '<a href="/personal">Add it to your account</a> for personal access. A manager can <a href="/install">install it on the server</a> once for all members. Each member can then use <code>/pace connect</code>.' : "This preview shows the commands. Installation opens after app activation."} Pacebird needs no access to message history.</p></article>
<article><small>02 / Connect</small><h3>Link your Strava account</h3><p>Use <code>/pace connect</code> in Discord. Enter your private code in the browser. Review each permission.</p></article>
<article><small>03 / Explore</small><h3>Open your latest activity</h3><p>Use <code>/pace recent private:True</code>. Check the map for the first activity if it has GPS data. Select <b>Open 1</b> for splits, laps and elevation. Only you see the reply.</p></article></div></section>
<section id="alerts"><h2>Share a workout with friends</h2><div class="steps">
<article><small>01 / Server</small><h3>Choose a channel</h3><p><a href="/install">Install the bot on your server</a>. Allow View Channel, Send Messages and Embed Links. Use <code>/pace status</code> in your chosen text channel.</p></article>
<article><small>02 / Automatic posts</small><h3>Share new activities</h3><p>Select <b>Set up automatic posts</b>. Check the channel. Select <b>Enable in this channel</b>. Pacebird posts links for new activities with <b>Everyone</b> visibility. Use <code>/pace status</code> to stop posts.</p></article>
<article><small>03 / One activity</small><h3>Share a single link</h3><p>Check your Strava privacy first. Use <code>/pace recent</code> in a channel to post the latest public link. Discord can show a preview. Select <b>Open privately</b> for the list and map.</p></article>
</div></section>
<section id="commands"><h2>Command guide</h2><div class="list">${commands
      .map(
        (c) =>
          `<details><summary><code>/pace ${c.name}</code></summary><p>${esc(c.description)}</p>${c.options
            .map((opt) => {
              const o = opt as {
                name: string;
                required: boolean;
                description: string;
                choices?: { name: string }[];
              };
              return `<p><b>${o.name}</b> ${o.required ? " · Required" : ""}<br>${esc(o.description)} ${o.choices?.map((c) => c.name).join(" / ") ?? ""}</p>`;
            })
            .join("")}</details>`,
      )
      .join("")}</div></section>`,
  );
}
export function connect(p: URLSearchParams) {
  return page(
    "Connect",
    `<div class="page"><h2>Link your account</h2><p>Use the code from your own <code>/pace connect</code> reply. Never use a code from another person.</p><p>In server channels, recent, activity, laps and splits can post a public activity link. Select <b>private:True</b> for a private reply. Read the <a href="/privacy">privacy notice</a> and <a href="/terms">terms</a> before you continue.</p><form method="post" action="/connect"><input type="hidden" name="state" value="${esc(p.get("state") ?? "")}"><input type="hidden" name="scope" value="${esc(p.get("scope") ?? "")}"><label>Discord code<input name="pin" pattern="[A-Fa-f0-9]{8}" required maxlength="8" autocomplete="off"></label><button>Review permissions on Strava →</button></form></div>`,
  );
}
export const privacy = `<div class="page"><h2>Privacy notice</h2><p>BirdTempo operates Pacebird. Cloudflare hosts the service and database. Discord delivers your commands and replies. Strava supplies your account data.</p>
<h3>Account access</h3><p>We store your Discord and athlete IDs, encrypted access and refresh tokens, token expiry, permissions, unit preference and alert preference. If you enable automatic posts, we also store your server ID, channel ID and start time. We use these records to process your commands. We keep them until you disconnect or revoke access.</p>
<p>Basic access reads activities that you permit. Private access can include private activities, routes and profile data. Edit access permits changes to activities and segment stars. Full access includes both options.</p>
<h3>Visibility and retention</h3><p>We fetch activity data for each request. We keep encrypted replies from Strava in a temporary Cloudflare cache for up to ten minutes. For private alerts and automatic posts, we temporarily store an encrypted activity ID in the delivery queue. We clear it after delivery or the last retry. Queue records expire after one day. Discord receives each reply, including private route images when GPS data is available. If you use the upload command, Discord receives your file. We forward the file to Strava and keep no copy. Discord controls its own retention. Only you can see your private replies.</p>
<p>If you enable alerts, Pacebird sends a direct message with the activity link to your Discord account. Discord can retain these messages. Use <code>/pace status</code> to stop alerts. Delete old messages separately.</p>
<p>In a server channel, <code>/pace recent</code> posts the latest public activity link on the requested page. The activity, laps and splits commands post the selected public link. We require <b>Everyone</b> visibility for these commands. Select <b>private:True</b> or use a direct message to keep the whole result private.</p>
<p><b>Share to channel</b> posts the selected activity link immediately. <b>Post link here</b> accepts a URL or ID. Anyone in the channel can see the link. Discord can show a preview with your map, stats or other details from Strava.</p>
<p>Automatic posts start only after you select <b>Enable in this channel</b>. We check the activity owner, visibility, start time and your server membership. We post a link only for new activities with <b>Everyone</b> visibility. Use <code>/pace status</code> to stop automatic posts and remove your destination. Discord can retain earlier posts and previews. Delete them separately.</p>
<p>Meetups are public. We store the event details, host and attendee IDs until one day after the start. Discord keeps the public message until someone deletes it. Never enter private data in an invite.</p>
<p>We use a temporary browser cookie for ten minutes to protect account access. Temporary request records expire within a day. A cleanup task runs every ten minutes. Cloudflare can retain database backups for up to 30 days.</p>
<h3>Delete your data</h3><p>Use <code>/pace disconnect</code> with confirmation. This action removes your active records, invalidates your cache and requests revocation. You can also <a href="https://www.strava.com/settings/apps">revoke access on Strava</a>. Contact <a href="mailto:hello@birdtempo.com">hello@birdtempo.com</a> for assistance or deletion confirmation. Never send credentials.</p></div>`;

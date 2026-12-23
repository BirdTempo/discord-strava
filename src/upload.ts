import { button, card, type Args } from "./cards.ts";
import { Notice, validId } from "./core.ts";
import type { fitness } from "./fitness.ts";

type Upload = {
  id: string | number;
  activity_id?: number | string;
  error?: string;
};
const max = 5 * 1024 * 1024;
export async function upload(send: ReturnType<typeof fitness>, o: Args) {
  let result: Upload;
  if (o.id) {
    result = await send<Upload>("/uploads/" + validId(o.id));
  } else {
    const type = o.filename
      ?.toLowerCase()
      .match(/\.(fit|gpx|tcx)(\.gz)?$/)?.[0]
      .slice(1);
    if (!type || !(Number(o.size) > 0 && Number(o.size) <= max))
      throw new Notice("Attach a FIT, GPX or TCX file up to 5 MiB.");
    const url = new URL(o.url);
    if (
      url.origin !== "https://cdn.discordapp.com" ||
      !url.pathname.startsWith("/attachments/")
    )
      throw new Notice("Use a Discord attachment.");
    const file = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!file.ok || !file.body)
      throw new Notice("The attachment expired. Attach your file again.");
    const stream = file.body.getReader();
    const parts: Uint8Array<ArrayBuffer>[] = [];
    let length = 0;
    for (;;) {
      const { done, value } = await stream.read();
      if (done) break;
      length += value.length;
      if (length > max) {
        await stream.cancel();
        throw new Notice("The file exceeds 5 MiB.");
      }
      parts.push(new Uint8Array(value));
    }
    if (length !== Number(o.size))
      throw new Notice("Incomplete file. Attach the file again.");
    const form = new FormData();
    form.set("data_type", type);
    form.set("visibility", "only_me");
    form.set("file", new Blob(parts), "activity." + type);
    result = await send<Upload>("/uploads", "POST", form);
  }
  if (result.error)
    throw new Notice(
      "Strava rejected the file. Check for a duplicate or an invalid file.",
    );
  if (result.activity_id)
    return card(
      "Upload complete",
      "Check visibility on Strava.",
      [],
      "activities/" + validId(result.activity_id),
    );
  return card(
    "Upload in progress",
    "Strava has the file. Check its status in a few seconds.",
    [button("Check status", "upload-status:" + validId(result.id), 1)],
  );
}

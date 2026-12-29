/** Returns the link only if it is a well-formed https URL. Blocks javascript: links from user input. */
export function safeHttpsUrl(value: string | null | undefined): string | undefined {
  try {
    const url = new URL((value ?? "").trim());
    return url.protocol === "https:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

const YOUTUBE_HOSTS = ["youtube.com", "www.youtube.com", "m.youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com"];

/** The video ID of a YouTube link (watch, share, live, shorts or embed), if it is one. */
export function youTubeId(value: string | null | undefined): string | undefined {
  const href = safeHttpsUrl(value);
  if (!href) return undefined;
  const url = new URL(href);
  let id: string | null | undefined;
  if (url.hostname === "youtu.be") id = url.pathname.split("/")[1];
  else if (YOUTUBE_HOSTS.includes(url.hostname)) {
    id = url.searchParams.get("v") ?? url.pathname.match(/^\/(?:embed|live|shorts)\/([^/]+)/)?.[1];
  }
  return id && /^[\w-]{11}$/.test(id) ? id : undefined;
}

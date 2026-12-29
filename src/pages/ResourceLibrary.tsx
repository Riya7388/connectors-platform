import React, { useEffect, useState } from "react";
import { ArrowRight, BookOpen, ExternalLink, Loader2, Play, Search } from "lucide-react";
import { EmptyState, PageShell, Panel } from "../components/PageShell";
import { supabase } from "../supabase";
import { withFallback } from "../lib/compat";
import gate from "../assets/home/art-gate.webp";
import rings from "../assets/home/art-rings.webp";
import { safeHttpsUrl, youTubeId } from "../lib/links";

interface ResourceLibraryProps {
  setActiveTab: (tab: string) => void;
}

interface Video {
  id: string;
  title: string;
  url: string;
  description: string | null;
  speaker: string | null;
  date: string;
  image: string | null;
  isRecording: boolean;
}

const VideoCard: React.FC<{ video: Video }> = ({ video }) => {
  const [playing, setPlaying] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const youTube = youTubeId(video.url);
  const image = video.image || (youTube ? `https://i.ytimg.com/vi/${youTube}/hqdefault.jpg` : null);

  const cover = (
    <>
      {image && !imageFailed
        ? <img src={image} alt="" loading="lazy" onError={() => setImageFailed(true)} className="w-full h-full object-cover" />
        : <img src={video.isRecording ? gate : rings} alt="" loading="lazy" className="h-full w-full object-cover" />}
      <span className="absolute inset-0 flex items-center justify-center bg-black/25 group-hover:bg-black/10 transition-colors">
        <span className="w-14 h-14 rounded-full bg-black/70 flex items-center justify-center">
          {youTube ? <Play className="w-6 h-6 text-white fill-white ml-0.5" /> : <ExternalLink className="w-6 h-6 text-white" />}
        </span>
      </span>
    </>
  );

  return (
    <Panel as="article" className="flex h-full flex-col overflow-hidden">
      <div className="aspect-video relative bg-black">
        {playing && youTube ? (
          <iframe
            className="w-full h-full"
            src={`https://www.youtube-nocookie.com/embed/${youTube}?autoplay=1`}
            title={video.title}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
          />
        ) : youTube ? (
          <button type="button" onClick={() => setPlaying(true)} aria-label={`Play ${video.title}`} className="group w-full h-full relative block">{cover}</button>
        ) : (
          <a href={video.url} target="_blank" rel="noopener noreferrer" aria-label={`Watch ${video.title} (opens in a new tab)`} className="group w-full h-full relative block">{cover}</a>
        )}
      </div>
      <div className="relative flex flex-1 flex-col space-y-2 p-6">
        <h2 className="text-lg font-bold text-fg leading-snug">{video.title}</h2>
        <p className="text-sm text-muted">
          {[video.speaker, new Date(video.date).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }), video.isRecording && "Session recording"].filter(Boolean).join(" · ")}
        </p>
        {video.description && <p className="text-sm text-muted line-clamp-3">{video.description}</p>}
        <a href={video.url} target="_blank" rel="noopener noreferrer"
          className="mt-auto pt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-fg hover:underline w-fit">
          {youTube ? "Watch on YouTube" : "Open recording"} <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>
    </Panel>
  );
};

export const ResourceLibrary: React.FC<ResourceLibraryProps> = ({ setActiveTab }) => {
  const [videos, setVideos] = useState<Video[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState("");

  const load = async () => {
    setLoading(true);
    setFailed(false);
    const [recordings, extras] = await Promise.all([
      supabase.from("workshop_sessions")
        .select("id, title, description, session_date, cover_image_url, recording_url, speaker:speakers(full_name)")
        .not("recording_url", "is", null),
      withFallback(supabase.from("resource_videos")
        .select("id, title, url, description, speaker_name, created_at").eq("is_published", true), async () => ({ data: [], error: null })),
    ]);
    if (recordings.error || extras.error) {
      console.error("Error fetching resources:", recordings.error || extras.error);
      setFailed(true);
    }
    const all: Video[] = [
      ...(recordings.data || []).map((s: any) => ({
        id: s.id, title: s.title, url: s.recording_url, description: s.description,
        speaker: s.speaker?.full_name ?? null, date: s.session_date, image: s.cover_image_url, isRecording: true,
      })),
      ...(extras.data || []).map((v: any) => ({
        id: v.id, title: v.title, url: v.url, description: v.description,
        speaker: v.speaker_name, date: v.created_at, image: null, isRecording: false,
      })),
    ].flatMap((v) => {
      const url = safeHttpsUrl(v.url);
      return url ? [{ ...v, url }] : [];
    });
    setVideos(all.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()));
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const query = search.trim().toLowerCase();
  const shown = videos.filter((v) => [v.title, v.speaker, v.description].some((text) => text?.toLowerCase().includes(query)) || !query);

  return (
    <PageShell
      title="Resource Library"
      intro="Session recordings and videos picked by our team. Free to watch."
      extra={videos.length > 3 && (
        <label className="relative block w-full max-w-md">
          <span className="sr-only">Search videos</span>
          <Search size={17} aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 text-faint" />
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search videos" className="input-soft pl-11" />
        </label>
      )}
    >
      {loading ? (
        <div className="flex justify-center py-20" role="status" aria-label="Loading videos"><Loader2 className="h-8 w-8 animate-spin text-fg" /></div>
      ) : (
        <div className="space-y-8">
          {failed && (
            <div role="alert" className="mx-auto flex max-w-xl items-center justify-between gap-4 rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-sm">
              Some videos could not be loaded.
              <button onClick={load} className="font-bold underline">Retry</button>
            </div>
          )}
          {shown.length > 0 ? (
            <ul className="flex flex-wrap justify-center gap-6">
              {shown.map((video) => (
                <li key={video.id} className="w-full sm:w-[calc(50%-12px)] lg:w-[calc(33.333%-16px)]"><VideoCard video={video} /></li>
              ))}
            </ul>
          ) : query ? (
            <p className="py-16 text-center text-muted">No videos match "{search}".</p>
          ) : !failed && (
            <EmptyState icon={<BookOpen size={24} />} title="Recordings will appear here" text="We publish them after each session. Join the next one live in the meantime.">
              <button onClick={() => setActiveTab("sessions")} className="btn-main">
                See upcoming sessions <ArrowRight size={16} />
              </button>
            </EmptyState>
          )}
        </div>
      )}
    </PageShell>
  );
};

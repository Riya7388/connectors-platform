import React, { useEffect, useState } from "react";
import { ArrowRight, BookOpen, ExternalLink, Loader2, Play, Search } from "lucide-react";
import { supabase } from "../supabase";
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
        : <span className="block w-full h-full bg-gradient-to-br from-purple-900/60 to-indigo-900/60" />}
      <span className="absolute inset-0 flex items-center justify-center bg-black/25 group-hover:bg-black/10 transition-colors">
        <span className="w-14 h-14 rounded-full bg-black/70 flex items-center justify-center">
          {youTube ? <Play className="w-6 h-6 text-white fill-white ml-0.5" /> : <ExternalLink className="w-6 h-6 text-white" />}
        </span>
      </span>
    </>
  );

  return (
    <article className="bg-[#121217] border border-white/10 rounded-2xl overflow-hidden flex flex-col">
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
      <div className="p-5 space-y-2 flex-1 flex flex-col">
        <h2 className="text-lg font-bold text-white leading-snug">{video.title}</h2>
        <p className="text-sm text-[#A1A1AA]">
          {[video.speaker, new Date(video.date).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }), video.isRecording && "Session recording"].filter(Boolean).join(" · ")}
        </p>
        {video.description && <p className="text-sm text-[#A1A1AA] line-clamp-3">{video.description}</p>}
        <a href={video.url} target="_blank" rel="noopener noreferrer"
          className="mt-auto pt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-purple-300 hover:underline w-fit">
          {youTube ? "Watch on YouTube" : "Open recording"} <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>
    </article>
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
      supabase.from("resource_videos")
        .select("id, title, url, description, speaker_name, created_at").eq("is_published", true),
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
    <div className="min-h-screen bg-[#0B0B0E] text-white pt-16 pb-20 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto space-y-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">Resource Library</h1>
            <p className="mt-2 text-[#A1A1AA] max-w-2xl">Session recordings and videos picked by our team. Free to watch.</p>
          </div>
          {videos.length > 3 && (
            <label className="relative block md:w-72">
              <span className="sr-only">Search videos</span>
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#A1A1AA]" />
              <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search videos"
                className="w-full bg-[#18181C] border border-white/10 rounded-xl pl-9 pr-3 py-2.5 text-sm outline-none focus:border-purple-400" />
            </label>
          )}
        </div>

        {loading ? (
          <div className="flex justify-center py-20" role="status" aria-label="Loading videos"><Loader2 className="w-8 h-8 text-purple-400 animate-spin" /></div>
        ) : (
          <>
            {failed && (
              <div role="alert" className="border border-red-500/30 bg-red-500/10 rounded-xl p-4 text-sm flex items-center justify-between gap-4">
                Some videos could not be loaded.
                <button onClick={load} className="font-bold underline">Retry</button>
              </div>
            )}
            {shown.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {shown.map((video) => <VideoCard key={video.id} video={video} />)}
              </div>
            ) : query ? (
              <p className="text-center text-[#A1A1AA] py-16">No videos match "{search}".</p>
            ) : !failed && (
              <div className="bg-[#121217] border border-white/10 rounded-3xl p-12 text-center space-y-4 max-w-lg mx-auto">
                <BookOpen className="w-10 h-10 text-purple-400 mx-auto" />
                <h2 className="text-xl font-bold">Recordings will appear here</h2>
                <p className="text-sm text-[#A1A1AA]">We publish them after each session. Join the next one live in the meantime.</p>
                <button onClick={() => setActiveTab("sessions")} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white text-ink hover:bg-white/85 text-sm font-bold">
                  See upcoming sessions <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

import React, { useEffect, useState } from "react";
import { ExternalLink, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { supabase } from "../../supabase";
import { safeHttpsUrl } from "../../lib/links";

const EMPTY = { id: "", title: "", url: "", speaker_name: "", description: "", is_published: true };
const INPUT = "mt-1 w-full bg-[#1C1C21] border border-white/10 rounded-xl px-3 py-2.5 text-sm text-white outline-none focus:border-[#A855F7]";

/** Videos for the resource library. Workshop recordings appear there by themselves. */
export const AdminResources: React.FC = () => {
  const [videos, setVideos] = useState<any[]>([]);
  const [form, setForm] = useState<typeof EMPTY | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const load = async () => {
    const { data, error } = await supabase.from("resource_videos").select("*").order("created_at", { ascending: false });
    if (error) setError(error.message);
    setVideos(data || []);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const url = safeHttpsUrl(form.url);
    if (!url) return setError("Paste the full link, starting with https://");
    setSaving(true);
    setError("");
    const row = {
      title: form.title.trim(), url, speaker_name: form.speaker_name.trim() || null,
      description: form.description.trim() || null, is_published: form.is_published,
    };
    const { error } = form.id
      ? await supabase.from("resource_videos").update(row).eq("id", form.id)
      : await supabase.from("resource_videos").insert(row);
    setSaving(false);
    if (error) return setError(error.message);
    setForm(null);
    load();
  };

  const remove = async (id: string) => {
    const { error } = await supabase.from("resource_videos").delete().eq("id", id);
    setDeletingId(null);
    if (error) return setError(error.message);
    load();
  };

  return (
    <section className="space-y-5" aria-label="Resource library">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-sm text-[#A1A1AA] max-w-xl">
          Add YouTube videos or other links here. For a past workshop, edit the session and paste its recording link instead.
        </p>
        <button onClick={() => { setError(""); setForm(EMPTY); }} className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold bg-white text-black shrink-0">
          <Plus size={16} /> Add video
        </button>
      </div>
      {error && <p role="alert" className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-sm text-red-400">{error}</p>}

      {form && (
        <form onSubmit={save} className="bg-[#141417] border border-white/10 rounded-2xl p-5 grid sm:grid-cols-2 gap-4">
          <label className="text-sm text-[#A1A1AA]">Title
            <input required maxLength={200} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={INPUT} />
          </label>
          <label className="text-sm text-[#A1A1AA]">Video link
            <input required type="url" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://www.youtube.com/watch?v=..." className={INPUT} />
          </label>
          <label className="text-sm text-[#A1A1AA]">Speaker (optional)
            <input maxLength={200} value={form.speaker_name} onChange={(e) => setForm({ ...form, speaker_name: e.target.value })} className={INPUT} />
          </label>
          <label className="text-sm text-[#A1A1AA]">Description (optional)
            <textarea rows={2} maxLength={1000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className={INPUT} />
          </label>
          <label className="flex items-center gap-2 text-sm text-white">
            <input type="checkbox" checked={form.is_published} onChange={(e) => setForm({ ...form, is_published: e.target.checked })} /> Show in the library
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setForm(null)} className="px-4 py-2 text-sm font-bold text-[#A1A1AA]">Cancel</button>
            <button type="submit" disabled={saving} className="px-5 py-2 rounded-xl text-sm font-bold bg-[#A855F7] text-white disabled:opacity-50">{saving ? "Saving..." : "Save video"}</button>
          </div>
        </form>
      )}

      {loading ? <div className="py-12 flex justify-center"><Loader2 className="animate-spin text-[#A855F7]" /></div>
        : videos.length === 0 ? <p className="bg-[#141417] border border-white/10 rounded-2xl p-8 text-center text-sm text-[#A1A1AA]">No videos added yet.</p>
        : (
          <ul className="bg-[#141417] border border-white/10 rounded-2xl divide-y divide-white/5">
            {videos.map((v) => (
              <li key={v.id} className="p-4 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="font-semibold text-white truncate">{v.title} {!v.is_published && <span className="text-xs text-amber-400">(hidden)</span>}</p>
                  <a href={safeHttpsUrl(v.url)} target="_blank" rel="noopener noreferrer" className="text-xs text-[#C084FC] hover:underline inline-flex items-center gap-1 max-w-full"><span className="truncate">{v.url}</span> <ExternalLink size={11} className="shrink-0" /></a>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {deletingId === v.id ? (
                    <>
                      <button onClick={() => remove(v.id)} className="px-3 py-2 rounded-lg text-xs font-bold bg-red-500 text-white">Delete</button>
                      <button onClick={() => setDeletingId(null)} className="px-2 py-2 text-xs font-bold text-[#A1A1AA]">Cancel</button>
                    </>
                  ) : (
                    <>
                      <button aria-label={`Edit ${v.title}`} onClick={() => { setError(""); setForm({ ...EMPTY, ...v, speaker_name: v.speaker_name || "", description: v.description || "" }); }} className="p-2 rounded-lg bg-[#1C1C21] text-white"><Pencil size={14} /></button>
                      <button aria-label={`Delete ${v.title}`} onClick={() => setDeletingId(v.id)} className="p-2 rounded-lg bg-[#1C1C21] text-red-400"><Trash2 size={14} /></button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
    </section>
  );
};

import React, { useEffect, useState } from "react";
import { ArrowRight, GraduationCap, Star, Users } from "lucide-react";
import { supabase } from "../supabase";
import { getInitials, toTitleCase } from "../lib/formatters";

interface Mentor {
  id: string;
  full_name: string;
  profile_photo_url: string | null;
  college_name: string | null;
  current_organization: string | null;
  branch: string | null;
  exam_category: string | null;
  rating: number | null;
}

/** Real, approved mentors with a photo. Shows nothing invented when there are none. */
export const FeaturedMentors: React.FC<{ setActiveTab: (tab: string) => void }> = ({ setActiveTab }) => {
  const [mentors, setMentors] = useState<Mentor[]>([]);

  useEffect(() => {
    supabase
      .from("mentors_public")
      .select("id, full_name, profile_photo_url, college_name, current_organization, branch, exam_category, rating")
      .eq("is_archived", false)
      .not("profile_photo_url", "is", null)
      .neq("profile_photo_url", "")
      .order("rating", { ascending: false, nullsFirst: false })
      .limit(3)
      .then(({ data }) => setMentors((data as Mentor[]) || []));
  }, []);

  if (mentors.length === 0) {
    return (
      <div className="glass-card rounded-3xl border border-white/10 p-8 space-y-6">
        {[
          { icon: Users, title: "Talk to someone who has been there", text: "Seniors and professionals who recently took the path you're on." },
          { icon: GraduationCap, title: "Every mentor is reviewed", text: "Our team checks each application and proof before a profile goes live." },
        ].map(({ icon: Icon, title, text }) => (
          <div key={title} className="flex gap-4">
            <Icon className="text-primary shrink-0" size={28} />
            <div>
              <p className="font-bold text-on-surface">{title}</p>
              <p className="text-sm text-on-surface-variant">{text}</p>
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="glass-card rounded-3xl border border-white/10 p-4 sm:p-6">
      <h2 className="px-2 pb-3 font-bold text-on-surface">Meet some of our mentors</h2>
      <ul className="space-y-2">
        {mentors.map((mentor) => (
          <li key={mentor.id}>
            <button onClick={() => setActiveTab(`mentor-profile/${mentor.id}`)}
              className="w-full flex items-center gap-4 rounded-2xl p-3 text-left hover:bg-white/5 transition-colors group">
              <span className="relative w-14 h-14 shrink-0 rounded-full overflow-hidden bg-primary/20 text-primary font-bold flex items-center justify-center">
                {getInitials(mentor.full_name)}
                <img src={mentor.profile_photo_url!} alt="" onError={(e) => { e.currentTarget.hidden = true; }}
                  className="absolute inset-0 w-full h-full object-cover" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-bold text-on-surface truncate">{toTitleCase(mentor.full_name)}</span>
                <span className="block text-sm text-on-surface-variant truncate">
                  {[mentor.current_organization || mentor.college_name, mentor.branch || mentor.exam_category].filter(Boolean).join(" • ")}
                </span>
              </span>
              {mentor.rating ? (
                <span className="flex items-center gap-1 text-sm font-bold text-primary">
                  <Star size={14} className="fill-primary" /> {Number(mentor.rating).toFixed(1)}
                </span>
              ) : (
                <ArrowRight size={16} className="text-on-surface-variant group-hover:text-primary" />
              )}
            </button>
          </li>
        ))}
      </ul>
      <button onClick={() => setActiveTab("find-mentor")} className="mt-2 px-3 py-2 text-sm font-bold text-primary hover:underline">
        See all mentors
      </button>
    </div>
  );
};

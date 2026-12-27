import React, { useEffect, useState } from "react";
import { Star } from "lucide-react";
import { supabase } from "../supabase";
import { toTitleCase } from "../lib/formatters";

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

  if (mentors.length === 0) return null;

  return (
    <ul className="mt-14 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
      {mentors.map((mentor) => (
        <li key={mentor.id}>
          <button
            onClick={() => setActiveTab(`mentor-profile/${mentor.id}`)}
            className="group flex h-full w-full flex-col text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
          >
            <span className="relative block aspect-[4/3] w-full overflow-hidden brand-gradient-bg">
              <span aria-hidden="true" className="absolute bottom-0 left-5 text-[10rem] font-bold leading-[0.85] text-black/70">
                {mentor.full_name.trim().charAt(0).toUpperCase()}
              </span>
              <img
                src={mentor.profile_photo_url!}
                alt=""
                loading="lazy"
                onError={(e) => { e.currentTarget.hidden = true; }}
                className="absolute inset-0 h-full w-full object-cover object-top"
              />
            </span>
            <span className="mt-4 flex w-full flex-1 items-start justify-between gap-4 bg-white p-5 text-ink">
              <span className="min-w-0">
                <span className="block text-2xl font-medium tracking-[-0.02em] group-hover:underline underline-offset-4">
                  {toTitleCase(mentor.full_name)}
                </span>
                <span className="mt-2 block text-ink/70">{mentor.current_organization || mentor.college_name}</span>
                <span className="block text-ink/70">{mentor.branch || mentor.exam_category}</span>
              </span>
              {mentor.rating ? (
                <span className="flex shrink-0 items-center gap-1 pt-1.5 font-medium tabular-nums">
                  <Star size={15} className="fill-ink" aria-hidden="true" />
                  <span className="sr-only">Rated</span> {Number(mentor.rating).toFixed(1)}
                </span>
              ) : null}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
};

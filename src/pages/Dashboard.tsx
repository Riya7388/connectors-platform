import React, { useEffect, useState } from "react";
import { supabase } from "../supabase";
import { Loader2, MessageSquare } from "lucide-react";
import { BookingStatus, NextSteps, isExpired, type NextStep } from "../components/BookingParts";
import { needsOutcome } from "../lib/bookings";
import { queryBookings } from "../lib/compat";
import { formatDateTime, formatSlot, sessionEnd } from "../lib/schedule";

interface DashboardProps {
  setActiveTab: (tab: string) => void;
}

export const Dashboard: React.FC<DashboardProps> = ({ setActiveTab }) => {
  const [loading, setLoading] = useState(true);
  const [myRequests, setMyRequests] = useState<any[]>([]);
  const [error, setError] = useState("");
  const [ratedIds, setRatedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    fetchDashboardData();
  }, []);

  const fetchDashboardData = async () => {
    setLoading(true);
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      const { data: studentRequests, error: studentReqError } = await queryBookings((columns) => supabase
        .from("booking_requests")
        .select(columns)
        .eq("student_id", user.id)
        .order("created_at", { ascending: false }));

      if (studentReqError) {
        console.error("Error fetching student requests:", studentReqError);
        setError("Your requests could not be loaded. Please reload the page.");
      }

      const { data: ratings } = await supabase
        .from("session_ratings").select("booking_request_id").eq("rated_by", user.id);
      setRatedIds(new Set((ratings || []).map((r: any) => r.booking_request_id)));

      if (studentRequests && studentRequests.length > 0) {
        const mentorIds = [...new Set(studentRequests.map((req: any) => req.mentor_id))];
        const { data: mentorsData } = await supabase
          .from("mentors_public")
          .select("id, full_name, profile_photo_url")
          .in("id", mentorIds);
          
        const mentorsMap: Record<string, any> = {};
        if (mentorsData) {
          mentorsData.forEach(m => {
            mentorsMap[m.id] = m;
          });
        }
        
        const requestsWithMentors = studentRequests.map((req: any) => ({
          ...req,
          mentors: mentorsMap[req.mentor_id] || null
        }));
        
        setMyRequests(requestsWithMentors);
      } else if (studentRequests) {
        setMyRequests([]);
      }

    }
    setLoading(false);
  };

  const nextSteps: NextStep[] = myRequests.flatMap((booking) => {
    const who = booking.mentors?.full_name || "your mentor";
    const slot = formatSlot(booking.confirmed_date, booking.confirmed_time);
    const end = sessionEnd(booking.confirmed_date, booking.confirmed_time, booking.confirmed_duration_minutes);
    const step = (rank: number, title: string, detail: string, action: string) => [{ bookingId: booking.id, rank, title, detail, action, at: end?.getTime() ?? 0 }];
    if (needsOutcome(booking, false)) return step(1, `How was your session with ${who}?`, slot, "Rate it");
    if (booking.status === "completed" && !ratedIds.has(booking.id)) return step(3, `Rate your session with ${who}`, slot, "Rate it");
    if (booking.status !== "time_confirmed" || !end || end.getTime() < Date.now()) return [];
    if (booking.payment_status === "pending") {
      return step(0, `Pay ₹${booking.amount_due} to keep your slot with ${who}`,
        booking.payment_due_at ? `Pay by ${formatDateTime(booking.payment_due_at)}` : slot, "Pay now");
    }
    return step(2, `Upcoming session with ${who}`, slot, "Open");
  });

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 size={40} className="animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="min-h-[calc(100vh-80px)] bg-background p-6 max-w-5xl mx-auto space-y-12 animate-fade-in pb-20">
      <div className="pt-6 empty:hidden"><NextSteps steps={nextSteps} onOpen={(id) => setActiveTab(`chat/${id}`)} /></div>

      <div className="space-y-6 pt-6">
        <h2 className="text-2xl font-bold text-on-surface flex items-center gap-2">
          My Sent Requests
        </h2>
        {error ? (
          <p role="alert" className="rounded-xl border border-red-500/20 bg-red-500/10 p-4 text-sm text-red-400">{error}</p>
        ) : myRequests.length === 0 ? (
          <div className="glass-card p-10 rounded-3xl text-center border border-fg/5">
            <p className="text-on-surface-variant mb-4">You haven't sent any mentorship requests yet.</p>
            <button 
              onClick={() => setActiveTab("find-mentor")}
              className="px-6 py-2.5 rounded-full bg-primary/20 text-primary font-bold hover:bg-primary/30 transition-colors"
            >
              Browse Mentors
            </button>
          </div>
        ) : (
          <div className="grid gap-4">
            {myRequests.map((req) => {
              const expired = isExpired(req);
              return (
                <div key={req.id} className="bg-surface-container-low border border-fg/5 rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-all hover:border-fg/10">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-full overflow-hidden border-2 border-surface-container">
                      {req.mentors?.profile_photo_url ? (
                        <img src={req.mentors.profile_photo_url} alt="Mentor" className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full bg-primary/20 flex items-center justify-center font-bold text-primary">
                          {req.mentors?.full_name?.charAt(0) || "M"}
                        </div>
                      )}
                    </div>
                    <div>
                      <h3 className="font-bold text-lg text-on-surface">{req.mentors?.full_name || "Unknown Mentor"}</h3>
                      <p className="text-sm text-on-surface-variant">Sent {new Date(req.created_at).toLocaleDateString()}</p>
                    </div>
                  </div>
                  
                  <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
                    <BookingStatus booking={req} />

                    {(!expired && (req.status === "accepted" || req.status === "time_confirmed" || req.status === "completed")) && (
                      <button
                        onClick={() => setActiveTab(`chat/${req.id}`)}
                        className="flex items-center gap-2 px-4 py-2 bg-primary text-on-primary-fixed rounded-full font-bold text-sm hover:scale-105 transition-transform shadow-[0_0_15px_rgb(var(--fg)/0.3)]"
                      >
                        <MessageSquare size={16} /> {req.status !== "completed" ? "Chat" : ratedIds.has(req.id) ? "View" : "Rate"}
                      </button>
                    )}

                    {(expired || req.status === "not_held") && (
                      <button
                        onClick={() => setActiveTab(`mentor-profile/${req.mentor_id}`)}
                        className="flex items-center gap-2 px-4 py-2 bg-surface-container-high text-on-surface rounded-full font-semibold text-sm hover:bg-surface-container-highest transition-colors"
                      >
                        Try Again
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

    </div>
  );
};

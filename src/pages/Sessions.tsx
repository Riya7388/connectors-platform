import React, { useEffect, useState } from "react";
import { EmptyState, PageShell, Panel } from "../components/PageShell";
import gate from "../assets/home/art-gate.webp";
import { supabase } from "../supabase";
import { workshopCounts } from "../lib/compat";
import type { WorkshopSession, SessionRegistration } from "../types/workshop";
import { isNitEmail } from "../lib/nitEmail";
import { safeHttpsUrl } from "../lib/links";
import { sessionEnd } from "../lib/schedule";

// ---------------------------------------------------------------------------
// Razorpay global type (loaded via <script> in index.html)
// ---------------------------------------------------------------------------
declare global {
  interface Window {
    Razorpay: new (options: Record<string, unknown>) => {
      open(): void;
      on(event: string, handler: (...args: unknown[]) => void): void;
    };
  }
}

const RAZORPAY_KEY_ID = import.meta.env.VITE_RAZORPAY_KEY_ID as string;
import { 
  Calendar, 
  Clock, 
  Sparkles, 
  ArrowRight, 
  Loader2, 
  Mic2,
  CalendarDays,
  CheckCircle2,
  AlertCircle,
  X,
  Phone,
  User,
  HelpCircle,
  Share2
} from "lucide-react";

// The section is hidden until VITE_SPEAKER_FORM_URL is set.
const SPEAKER_FORM_URL = safeHttpsUrl(import.meta.env.VITE_SPEAKER_FORM_URL);

interface SessionsProps {
  setActiveTab: (tab: string) => void;
}

export const Sessions: React.FC<SessionsProps> = ({ setActiveTab }) => {
  const [sessions, setSessions] = useState<WorkshopSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // User auth and registrations state
  const [currentUser, setCurrentUser] = useState<any | null>(null);
  const [userRegistrations, setUserRegistrations] = useState<Record<string, SessionRegistration>>({});
  const [registrationCounts, setRegistrationCounts] = useState<Record<string, number>>({});

  // Registration Modal State
  const [selectedSession, setSelectedSession] = useState<WorkshopSession | null>(null);
  const [regName, setRegName] = useState("");
  const [regPhone, setRegPhone] = useState("");
  const [regQuestion, setRegQuestion] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  // Cancellation State (inline 2-step confirm modal)
  const [cancellingSession, setCancellingSession] = useState<WorkshopSession | null>(null);
  const [cancelLoading, setCancelLoading] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  // Payment state (Razorpay)
  const [paymentProcessing, setPaymentProcessing] = useState(false);

  // Toast / Status notification
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Speaker row guided hand hint (dismissed permanently on tap or close)
  const [showSpeakerHint, setShowSpeakerHint] = useState<boolean>(() => {
    try {
      return !localStorage.getItem("connectors_speaker_hint_seen");
    } catch {
      return true;
    }
  });

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((curr) => (curr === msg ? null : curr));
    }, 2500);
  };

  const dismissSpeakerHint = () => {
    setShowSpeakerHint(false);
    try {
      localStorage.setItem("connectors_speaker_hint_seen", "true");
    } catch {}
  };

  const handleSpeakerRowClick = (speakerId?: string) => {
    if (!speakerId) return;
    dismissSpeakerHint();
    setActiveTab(`speaker-profile/${speakerId}`);
  };

  const handleShareSpeaker = async (
    e: React.MouseEvent,
    speaker: { id: string; full_name: string }
  ) => {
    e.stopPropagation();
    e.preventDefault();

    const shareUrl = `${window.location.origin}/#speaker-profile/${speaker.id}`;
    const shareTitle = `${speaker.full_name} on Connectors`;

    if (navigator.share) {
      try {
        await navigator.share({
          title: shareTitle,
          text: shareTitle,
          url: shareUrl,
        });
        return;
      } catch (err: any) {
        if (err?.name === "AbortError") {
          return;
        }
      }
    }

    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      } else {
        const textArea = document.createElement("textarea");
        textArea.value = shareUrl;
        textArea.style.position = "fixed";
        textArea.style.opacity = "0";
        document.body.appendChild(textArea);
        textArea.select();
        document.execCommand("copy");
        document.body.removeChild(textArea);
      }
      showToast("Link copied");
    } catch (err) {
      console.error("Failed to copy link:", err);
    }
  };

  useEffect(() => {
    fetchUserDataAndSessions();
  }, []);

  const fetchUserDataAndSessions = async () => {
    setLoading(true);
    setError(null);
    try {
      // 1. Get current logged in user
      const { data: { user } } = await supabase.auth.getUser();
      setCurrentUser(user);

      // 2. Fetch all sessions
      const { data: sessionData, error: fetchError } = await supabase
        .from("workshop_sessions")
        .select(`
          id,
          title,
          description,
          speaker_id,
          session_date,
          start_time,
          duration_minutes,
          access_type,
          price_amount,
          capacity,
          cover_image_url,
          status,
          created_at,
          speaker:speakers(
            id,
            full_name,
            headline,
            photo_url,
            speaker_type,
            batch_year,
            branch,
            current_company
          )
        `)
        .order("session_date", { ascending: true })
        .order("start_time", { ascending: true });

      if (fetchError) throw fetchError;
      setSessions((sessionData as unknown as WorkshopSession[]) || []);

      // 3. Fetch registrations for current user if logged in
      if (user) {
        const { data: regData, error: regError } = await supabase
          .from("session_registrations")
          .select("*")
          .eq("user_id", user.id);

        if (!regError && regData) {
          const regMap: Record<string, SessionRegistration> = {};
          regData.forEach((r: SessionRegistration) => {
            regMap[r.session_id] = r;
          });
          setUserRegistrations(regMap);
        }
      }

      // 4. Fetch total registration counts per session (for capacity checking)
      const { data: countData } = await workshopCounts();
      if (countData) {
        setRegistrationCounts(Object.fromEntries(
          countData.map((r: { session_id: string; registered: number }) => [r.session_id, Number(r.registered)])
        ));
      }
    } catch (err: any) {
      console.error("Error fetching workshop sessions:", err);
      setError("Failed to load sessions. Please refresh the page.");
    } finally {
      setLoading(false);
    }
  };

  const handleOpenRegisterModal = (session: WorkshopSession) => {
    // Anon user — send to auth and remember where they were
    if (!currentUser) {
      const returnHash = window.location.hash || "#sessions";
      localStorage.setItem("auth_return_hash", returnHash);
      setActiveTab("auth");
      return;
    }
    setSelectedSession(session);
    setFormError(null);
    setFormSuccess(null);
    setRegQuestion("");
    // Pre-fill name from user profile metadata if available
    const meta = currentUser?.user_metadata;
    const name = meta?.full_name || meta?.name || meta?.display_name || "";
    setRegName(name);
    setRegPhone(meta?.phone || "");
  };

  const handleCloseRegisterModal = () => {
    setSelectedSession(null);
    setFormError(null);
    setFormSuccess(null);
    setSubmitting(false);
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSession || !currentUser) return;

    // Validate phone number: minimum 10 digits
    const cleanedPhone = regPhone.replace(/\D/g, "");
    if (cleanedPhone.length < 10) {
      setFormError("Please enter a valid 10-digit phone number.");
      return;
    }

    if (!regName.trim()) {
      setFormError("Please enter your full name.");
      return;
    }

    setSubmitting(true);
    setFormError(null);

    try {
      // An unpaid registration from an earlier attempt can still be paid for.
      let registration: SessionRegistration | undefined = userRegistrations[selectedSession.id];
      if (!registration) {
        const { data, error: insertError } = await supabase
          .from("session_registrations")
          .insert({
            session_id: selectedSession.id,
            user_id: currentUser.id,
            full_name: regName.trim(),
            email: currentUser.email,
            phone: regPhone.trim(),
            question_for_speaker: regQuestion.trim() || null,
          })
          .select()
          .single();

        if (insertError) {
          setFormError(insertError.code === "23505"
            ? "You're already registered for this session. Please refresh the page."
            : insertError.message || "Failed to complete registration.");
          return;
        }
        registration = data as SessionRegistration;
        setUserRegistrations((prev) => ({ ...prev, [selectedSession.id]: data as SessionRegistration }));
        setRegistrationCounts((prev) => ({ ...prev, [selectedSession.id]: (prev[selectedSession.id] || 0) + 1 }));
      }

      // The database decides who has to pay.
      if (registration.payment_status === "pending") {
        await payForRegistration(registration);
        return;
      }

      setToastMessage(`Registered successfully for "${selectedSession.title}"!`);
      setTimeout(() => setToastMessage(null), 5000);
      handleCloseRegisterModal();
    } catch (err: any) {
      console.error("Registration error:", err);
      setFormError(err.message || "An unexpected error occurred.");
    } finally {
      setSubmitting(false);
    }
  };

  /** Frees the seat held by an unpaid registration. */
  const releaseSeat = async (registration: SessionRegistration) => {
    const { data } = await supabase
      .from("session_registrations")
      .delete()
      .eq("id", registration.id)
      .eq("payment_status", "pending")
      .select("id");
    if (!data?.length) return;
    setUserRegistrations(({ [registration.session_id]: _, ...rest }) => rest);
    setRegistrationCounts((prev) => ({ ...prev, [registration.session_id]: Math.max(0, (prev[registration.session_id] || 1) - 1) }));
  };

  // ---------------------------------------------------------------------------
  // Payment (Razorpay) for a registration that is waiting for it
  // ---------------------------------------------------------------------------
  const payForRegistration = async (registration: SessionRegistration) => {
    if (!selectedSession || !currentUser) return;

    setPaymentProcessing(true);
    setFormError(null);
    // Once Razorpay reports success the seat must be kept, whatever happens next.
    let charged = false;

    try {
      // Step 3: Call create-razorpay-order edge function
      const { data: { session: authSession } } = await supabase.auth.getSession();
      const accessToken = authSession?.access_token;

      const orderRes = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/create-razorpay-order`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${accessToken}`,
            "apikey": import.meta.env.VITE_SUPABASE_ANON_KEY,
          },
          body: JSON.stringify({
            kind: "workshop_session",
            session_id: selectedSession.id,
            registration_id: registration.id,
          }),
        }
      );

      const orderData = await orderRes.json();

      // 409: Razorpay already has a payment for this registration, so it must stay.
      if (orderRes.status === 409) charged = true;
      if (!orderRes.ok || !orderData.order_id) {
        throw new Error(orderData.error || "Failed to create payment order.");
      }

      // Step 4: Open Razorpay checkout (single instance with handler + modal.ondismiss)
      await new Promise<void>((resolve, reject) => {
        const rzp = new window.Razorpay({
          key: RAZORPAY_KEY_ID || orderData.key_id,
          amount: orderData.amount,
          currency: orderData.currency || "INR",
          order_id: orderData.order_id,
          name: "Connectors",
          description: selectedSession.title,
          prefill: {
            name: regName.trim(),
            email: currentUser.email,
            contact: regPhone.trim(),
          },
          theme: { color: "#0F1011" },
          modal: {
            ondismiss: async () => {
              // User closed modal without paying — delete the pending row to free the seat
              if (!charged) await releaseSeat(registration);
              resolve(); // stop spinner without showing an error
            },
          },
          handler: async (response: Record<string, string>) => {
            charged = true;
            try {
              // Step 5: Verify payment server-side via edge function
              const verifyRes = await fetch(
                `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/verify-razorpay-payment`,
                {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${accessToken}`,
                    "apikey": import.meta.env.VITE_SUPABASE_ANON_KEY,
                  },
                  body: JSON.stringify({
                    kind: "workshop_session",
                    registration_id: registration.id,
                    razorpay_order_id: response.razorpay_order_id,
                    razorpay_payment_id: response.razorpay_payment_id,
                    razorpay_signature: response.razorpay_signature,
                  }),
                }
              );

              const verifyData = await verifyRes.json();

              if (!verifyRes.ok || !verifyData.success) {
                reject(new Error(verifyData.error || "We could not confirm your payment. Your seat is kept: please contact support."));
                return;
              }

              // Step 6: Update local state — mark registration as paid
              const paidReg: SessionRegistration = {
                ...registration,
                payment_status: "paid",
                razorpay_payment_id: response.razorpay_payment_id,
                amount_paid: selectedSession.price_amount || 0,
              };

              setUserRegistrations((prev) => ({
                ...prev,
                [selectedSession.id]: paidReg,
              }));
              setToastMessage(`Payment successful! You're registered for "${selectedSession.title}".`);
              setTimeout(() => setToastMessage(null), 6000);
              handleCloseRegisterModal();
              resolve();
            } catch (verifyErr: any) {
              reject(verifyErr);
            }
          },
        });

        // Razorpay lets people try another method in the same window, so a failed
        // attempt must not give the seat away. Closing the window does that.
        rzp.on("payment.failed", (resp: any) => {
          setFormError(resp?.error?.description || "Payment failed. Please try again.");
        });

        rzp.open();
      });
    } catch (err: any) {
      console.error("Paid registration error:", err);
      if (!charged) await releaseSeat(registration);
      setFormError(err.message || "Payment could not be completed. Please try again.");
    } finally {
      setPaymentProcessing(false);
    }
  };

  const handleCancelRegistration = async () => {
    if (!cancellingSession || !currentUser) return;
    setCancelLoading(true);
    setCancelError(null);

    try {
      const { data: removed, error: delError } = await supabase
        .from("session_registrations")
        .delete()
        .eq("session_id", cancellingSession.id)
        .eq("user_id", currentUser.id)
        .select("id");

      if (delError) throw delError;
      if (!removed?.length) throw new Error("This registration can't be cancelled here. Please contact support.");

      // Update local state without full reload
      setUserRegistrations((prev) => {
        const next = { ...prev };
        delete next[cancellingSession.id];
        return next;
      });
      setRegistrationCounts((prev) => ({
        ...prev,
        [cancellingSession.id]: Math.max(0, (prev[cancellingSession.id] || 1) - 1),
      }));

      setToastMessage(`Registration cancelled for "${cancellingSession.title}".`);
      setTimeout(() => setToastMessage(null), 5000);
      setCancellingSession(null);
    } catch (err: any) {
      console.error("Error cancelling registration:", err);
      setCancelError(err.message || "Failed to cancel registration.");
    } finally {
      setCancelLoading(false);
    }
  };

  const formatSessionDate = (dateStr: string) => {
    try {
      const date = new Date(dateStr + "T00:00:00");
      return date.toLocaleDateString("en-IN", {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
      });
    } catch {
      return dateStr;
    }
  };

  const formatSessionTime = (timeStr: string) => {
    try {
      const [hours, minutes] = timeStr.split(":");
      const h = parseInt(hours, 10);
      const m = minutes || "00";
      const ampm = h >= 12 ? "PM" : "AM";
      const formattedHour = h % 12 || 12;
      return `${formattedHour}:${m} ${ampm} IST`;
    } catch {
      return timeStr;
    }
  };

  const isPast = (session: WorkshopSession) => {
    if (session.status === "completed" || session.status === "cancelled") return true;
    const end = sessionEnd(session.session_date, session.start_time, session.duration_minutes);
    return end !== null && end.getTime() < Date.now();
  };

  const upcomingSessions = sessions.filter((s) => !isPast(s));
  const pastSessions = sessions.filter((s) => isPast(s));
  const firstSpeakerSessionId = upcomingSessions.find((s) => !!s.speaker)?.id || sessions.find((s) => !!s.speaker)?.id;

  const renderSessionCard = (session: WorkshopSession, isDimmed = false) => {
    const isFreeForAll = session.access_type === "free_for_all";
    const priceInRupees = Math.round((session.price_amount || 0) / 100);
    const isRegistered = !!userRegistrations[session.id];
    const sessionIsPast = isPast(session);
    const count = registrationCounts[session.id] || 0;
    const isFull = !!(session.capacity && count >= session.capacity);
    const isFirstCardWithSpeaker = session.id === firstSpeakerSessionId;

    return (
      <Panel
        as="article"
        key={session.id}
        className={`flex w-full flex-col justify-between overflow-hidden sm:w-[calc(50%-12px)] lg:w-[calc(33.333%-16px)] ${isDimmed ? "opacity-75 transition-opacity hover:opacity-100 focus-within:opacity-100" : ""}`}
      >
        <div>
          {/* Card Cover Image / Gradient Header */}
          <div className="relative h-44 w-full bg-inset overflow-hidden">
            {session.cover_image_url ? (
              <img
                src={session.cover_image_url}
                alt={session.title}
                className="w-full h-full object-cover"
              />
            ) : (
              <img src={gate} alt="" loading="lazy" className="h-full w-full object-cover" />
            )}

            {/* Access Badge (Top-Left) */}
            <div className="absolute top-3 left-3 flex flex-wrap gap-1.5">
              {isFreeForAll || (session.access_type === "nit_free_others_paid" && currentUser && isNitUser) ? (
                <span className="px-3 py-1 rounded-full text-xs font-extrabold uppercase tracking-wide bg-emerald-700 text-white shadow-md">
                  FREE
                </span>
              ) : (
                <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-card/90 text-fg border border-fg/30 backdrop-blur-md shadow-md">
                  ₹{priceInRupees}
                </span>
              )}
            </div>

            {/* Status Indicator (Top-Right) */}
            {session.status === "live" && (
              <div className="absolute top-3 right-3 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-red-500 text-white text-xs font-bold uppercase tracking-wider animate-pulse shadow-lg">
                <span className="w-2 h-2 rounded-full bg-white animate-ping" />
                <span>LIVE NOW</span>
              </div>
            )}
            {session.status === "cancelled" && (
              <div className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-zinc-800/90 text-zinc-200 text-xs font-bold uppercase tracking-wider border border-zinc-700">
                CANCELLED
              </div>
            )}
          </div>

          {/* Card Body */}
          <div className="relative space-y-4 p-6">
            {/* Title */}
            <h3 className="text-lg sm:text-xl font-bold text-fg line-clamp-2 leading-snug">
              {session.title}
            </h3>

            {/* Date & Time Info */}
            <div className="flex flex-wrap items-center gap-y-2 gap-x-4 text-xs font-medium text-muted">
              <div className="flex items-center gap-1.5">
                <Calendar size={14} className="text-fg" />
                <span>{formatSessionDate(session.session_date)}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Clock size={14} className="text-soft" />
                <span>{formatSessionTime(session.start_time)} ({session.duration_minutes}m)</span>
              </div>
            </div>

            {/* Speaker Mini Row */}
            {session.speaker ? (
              <div>
                <div
                  onClick={() => handleSpeakerRowClick(session.speaker?.id)}
                  className="flex items-center gap-3 rounded-full border border-fg/10 bg-fg/5 p-2 hover:border-fg/30 transition-all cursor-pointer group"
                >
                  <div 
                    className="w-10 h-10 rounded-full p-[1.5px] shrink-0"
                    style={{
                      background: "rgb(var(--fg))"
                    }}
                  >
                    <div className="w-full h-full rounded-full overflow-hidden bg-card flex items-center justify-center">
                      {session.speaker.photo_url ? (
                        <img
                          src={session.speaker.photo_url}
                          alt={session.speaker.full_name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="text-xs font-bold text-fg">
                          {session.speaker.full_name.charAt(0).toUpperCase()}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <h4 className="text-sm font-bold text-fg truncate group-hover:text-fg transition-colors">
                        {session.speaker.full_name}
                      </h4>
                    </div>
                    <p className="text-xs text-muted truncate">
                      {session.speaker.headline || session.speaker.current_company || "Speaker"}
                    </p>
                  </div>

                  {/* Share button */}
                  <button
                    type="button"
                    title="Share speaker profile"
                    aria-label={`Share ${session.speaker.full_name}'s profile`}
                    onClick={(e) => handleShareSpeaker(e, session.speaker!)}
                    className="p-2 rounded-lg text-muted hover:text-fg hover:bg-fg/[0.08] transition-colors shrink-0 cursor-pointer"
                  >
                    <Share2 size={16} />
                  </button>
                </div>

                {/* Hint below the speaker card, first card with speaker only */}
                {showSpeakerHint && isFirstCardWithSpeaker && (
                  <button
                    type="button"
                    onClick={() => handleSpeakerRowClick(session.speaker?.id)}
                    aria-label="See speaker profile"
                    className="mt-2 flex items-center gap-2 w-full cursor-pointer group select-none"
                  >
                    <span className="px-2 text-xs font-semibold text-muted underline-offset-4 transition-colors group-hover:text-fg group-hover:underline">
                      See speaker profile
                    </span>
                  </button>
                )}
              </div>
            ) : null}

            {/* Description Preview */}
            {session.description && (
              <p className="text-xs text-muted line-clamp-2 leading-relaxed">
                {session.description}
              </p>
            )}
          </div>
        </div>

        {/* Card Footer: Dynamic Register CTA */}
        <div className="relative p-6 pt-0">
          {sessionIsPast ? (
            <button
              type="button"
              disabled
              className="btn-soft w-full"
            >
              <span>Closed</span>
            </button>
          ) : userRegistrations[session.id]?.payment_status === "pending" ? (
            <div className="space-y-2 w-full">
              <button
                type="button"
                onClick={() => handleOpenRegisterModal(session)}
                className="w-full py-3 px-4 rounded-full text-sm font-bold text-black bg-amber-400 hover:bg-amber-300 transition-colors"
              >
                Complete payment
              </button>
              <button
                type="button"
                onClick={() => setCancellingSession(session)}
                className="w-full text-center text-xs text-muted hover:text-red-400 underline underline-offset-2"
              >
                Cancel registration
              </button>
            </div>
          ) : isRegistered ? (
            <div className="space-y-2 w-full">
              <div className="w-full py-3 px-4 rounded-full text-sm font-bold text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center gap-2">
                <CheckCircle2 size={16} />
                <span>Registered</span>
              </div>
              {userRegistrations[session.id].payment_status === "paid" ? (
                <p className="text-center text-xs text-muted">Paid. Contact support to cancel.</p>
              ) : <button
                type="button"
                onClick={() => setCancellingSession(session)}
                className="w-full text-center text-xs text-faint hover:text-red-400 transition-colors py-0.5 cursor-pointer underline underline-offset-2"
              >
                Cancel registration
              </button>}
            </div>
          ) : isFull ? (
            <button
              type="button"
              disabled
              className="btn-soft w-full"
            >
              <span>Session full</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleOpenRegisterModal(session)}
              className="btn-main w-full"
            >
              <span>Register for Session</span>
              <ArrowRight size={16} />
            </button>
          )}
        </div>
      </Panel>
    );
  };

  const isNitUser = isNitEmail(currentUser?.email);

  return (
    <PageShell
      title="Upcoming Workshops"
      intro="Learn live from senior alumni, industry leaders and technical specialists. Bring your questions."
    >
      <div className="space-y-14">
        {/* Toast Notification */}
        {toastMessage && (
          <div className="fixed top-6 right-6 z-50 p-4 rounded-2xl bg-card border border-emerald-500/40 text-fg shadow-2xl flex items-center gap-3 animate-fade-in max-w-md">
            <div className="w-8 h-8 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
              <CheckCircle2 size={18} />
            </div>
            <p className="text-xs sm:text-sm font-medium">{toastMessage}</p>
            <button
              onClick={() => setToastMessage(null)}
              className="text-faint hover:text-fg ml-auto"
            >
              <X size={16} />
            </button>
          </div>
        )}

        {/* Loading state */}
        {loading ? (
          <div className="py-24 flex flex-col items-center justify-center gap-3">
            <Loader2 className="w-8 h-8 animate-spin text-fg" />
            <p className="text-sm text-muted">Loading sessions...</p>
          </div>
        ) : error ? (
          <div className="p-6 rounded-2xl bg-red-500/10 border border-red-500/20 text-center space-y-3">
            <p className="text-red-400 text-sm font-medium">{error}</p>
            <button
              onClick={fetchUserDataAndSessions}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-inset border border-fg/[0.12] text-fg hover:bg-raised"
            >
              Retry
            </button>
          </div>
        ) : (
          <>
            {/* 2. Upcoming Sessions Section */}
            <div className="space-y-6">
              {upcomingSessions.length === 0 ? (
                <EmptyState icon={<Calendar size={24} />} title="No upcoming sessions right now" text="New workshops are added regularly, so check back soon." />
              ) : (
                <div className="flex flex-wrap justify-center gap-6">
                  {upcomingSessions.map((session) => renderSessionCard(session, false))}
                </div>
              )}
            </div>

            {/* 3. Past Sessions Section */}
            {pastSessions.length > 0 && (
              <div className="space-y-8 border-t border-fg/10 pt-12">
                <h2 className="text-center text-2xl font-extrabold tracking-tight text-fg">Past sessions</h2>

                <div className="flex flex-wrap justify-center gap-6">
                  {pastSessions.map((session) => renderSessionCard(session, true))}
                </div>
              </div>
            )}

            {/* 4. "Become a Speaker" CTA Card */}
            {SPEAKER_FORM_URL && (
            <Panel className="p-6 sm:p-10">
              <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
                <div className="flex items-start gap-4">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-fg/10 bg-fg/5 text-fg">
                    <Mic2 size={22} />
                  </div>

                  <div className="space-y-1">
                    <h3 className="text-xl sm:text-2xl font-bold text-fg">
                      Become a Speaker
                    </h3>
                    <p className="text-sm text-muted max-w-xl leading-relaxed">
                      Have lessons, engineering breakthroughs, or career insights from your journey? Inspire the next generation.
                    </p>
                  </div>
                </div>

                <a
                  href={SPEAKER_FORM_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-main shrink-0"
                >
                  <span>Share Your Journey</span>
                  <ArrowRight size={16} />
                </a>
              </div>
            </Panel>
            )}
          </>
        )}
      </div>

      {/* ===================================================================== */}
      {/* REGISTRATION MODAL */}
      {/* ===================================================================== */}
      {selectedSession && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto animate-fade-in">
          <div className="bg-card border border-fg/10 rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl my-8">
            {/* Modal Header */}
            <div className="p-6 border-b border-fg/[0.08] relative">
              <button
                type="button"
                onClick={handleCloseRegisterModal}
                className="absolute top-6 right-6 text-muted hover:text-fg transition-colors"
              >
                <X size={20} />
              </button>

              <div className="space-y-2">
                {/* Pill Indicator */}
                {selectedSession.access_type === "free_for_all" ? (
                  <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-extrabold uppercase tracking-wider bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                    LIMITED SEATS
                  </span>
                ) : selectedSession.access_type === "nit_free_others_paid" && isNitUser ? (
                  <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-extrabold uppercase tracking-wider bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                    FREE
                  </span>
                ) : (
                  <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-extrabold uppercase tracking-wider bg-amber-500/20 text-fg border border-amber-500/30">
                    ₹{Math.round((selectedSession.price_amount || 0) / 100)}
                  </span>
                )}

                {/* Heading */}
                <h2 className="text-xl sm:text-2xl font-bold text-fg">
                  {selectedSession.access_type === "free_for_all" || (selectedSession.access_type === "nit_free_others_paid" && isNitUser)
                    ? "Join this session — it's free"
                    : "Join this session"}
                </h2>

                <p className="text-xs text-muted">
                  Session link will be sent to your email before the start. Zero spam.
                </p>
              </div>

              {/* Session Mini Preview */}
              <div className="mt-4 px-5 py-3 rounded-2xl bg-inset border border-fg/[0.06] flex items-center justify-between gap-3 text-xs text-muted">
                <div className="truncate font-semibold text-fg">
                  {selectedSession.title}
                </div>
                <div className="shrink-0 text-fg font-medium">
                  {formatSessionDate(selectedSession.session_date)}
                </div>
              </div>
            </div>

            {/* Modal Body & Form */}
            <form onSubmit={handleRegisterSubmit} className="p-6 space-y-4">
              {formError && (
                <div className="p-3 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-400 text-xs flex items-center gap-2">
                  <AlertCircle size={15} className="shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {/* 1. Full Name */}
              <div>
                <label className="label-soft mb-2 flex items-center gap-1.5">
                  <User size={13} className="text-fg" />
                  <span>Full Name <span className="text-red-400">*</span></span>
                </label>
                <input
                  type="text"
                  required
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder="e.g. Rahul Sharma"
                  className="input-soft"
                />
              </div>

              {/* 2. Email (Read-only + disabled from Auth) */}
              <div>
                <label className="label-soft mb-2 block">
                  Account Email <span className="text-[11px] text-faint">(Logged-in Identity)</span>
                </label>
                <input
                  type="email"
                  readOnly
                  disabled
                  value={currentUser?.email || ""}
                  className="input-soft cursor-not-allowed opacity-60"
                />

                {selectedSession.access_type === "nit_free_others_paid" && isNitUser && (
                  <p className="flex items-center gap-1.5 text-xs text-emerald-400 font-medium mt-1.5">
                    <CheckCircle2 size={13} className="shrink-0" />
                    <span>NIT Raipur verified. This session is free for you</span>
                  </p>
                )}
              </div>

              {/* 3. Phone */}
              <div>
                <label className="label-soft mb-2 flex items-center gap-1.5">
                  <Phone size={13} className="text-fg" />
                  <span>WhatsApp / Phone <span className="text-red-400">*</span></span>
                </label>
                <input
                  type="tel"
                  required
                  value={regPhone}
                  onChange={(e) => setRegPhone(e.target.value)}
                  placeholder="10-digit mobile number"
                  className="input-soft"
                />
              </div>

              {/* 4. Question for Speaker */}
              <div>
                <label className="label-soft mb-2 flex items-center gap-1.5">
                  <HelpCircle size={13} className="text-soft" />
                  <span>Question for Speaker <span className="text-faint font-normal">(optional)</span></span>
                </label>
                <textarea
                  rows={2}
                  value={regQuestion}
                  onChange={(e) => setRegQuestion(e.target.value)}
                  placeholder="Anything specific you'd like the speaker to answer?"
                  className="input-soft resize-none"
                />
              </div>

              {/* Submit CTA */}
              <div className="pt-2">
                {selectedSession.access_type === "free_for_all" || (selectedSession.access_type === "nit_free_others_paid" && isNitUser) ? (
                  <button
                    type="submit"
                    disabled={submitting}
                    className="btn-main w-full"
                  >
                    {submitting ? (
                      <>
                        <Loader2 size={16} className="animate-spin" />
                        <span>Registering...</span>
                      </>
                    ) : (
                      <span>Register for Session</span>
                    )}
                  </button>
                ) : (
                  <div className="space-y-3">
                    <button
                      type="submit"
                      disabled={paymentProcessing || submitting}
                      className="btn-main w-full"
                    >
                      {paymentProcessing ? (
                        <>
                          <Loader2 size={16} className="animate-spin" />
                          <span>Opening Payment...</span>
                        </>
                      ) : (
                        <span>Pay ₹{Math.round((selectedSession.price_amount || 0) / 100)} &amp; Register</span>
                      )}
                    </button>
                    <p className="text-center text-[11px] text-faint">
                      Secure payment via Razorpay · UPI, Cards, Net Banking accepted
                    </p>
                  </div>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* CANCEL REGISTRATION CONFIRMATION MODAL (Inline 2-step confirm) */}
      {/* ===================================================================== */}
      {cancellingSession && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div className="bg-card border border-fg/10 rounded-3xl w-full max-w-md p-6 space-y-5 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-500/15 border border-red-500/30 text-red-400 flex items-center justify-center shrink-0">
                <AlertCircle size={20} />
              </div>
              <div>
                <h3 className="text-lg font-bold text-fg">Cancel Registration?</h3>
                <p className="text-xs text-muted">
                  Your seat will be released for others.
                </p>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-inset border border-fg/[0.08] space-y-1 text-xs">
              <div className="font-semibold text-fg truncate">
                {cancellingSession.title}
              </div>
              <div className="text-muted">
                {formatSessionDate(cancellingSession.session_date)} at {formatSessionTime(cancellingSession.start_time)}
              </div>
            </div>

            {cancelError && (
              <p className="text-xs text-red-400 bg-red-500/10 p-2.5 rounded-lg border border-red-500/20">
                {cancelError}
              </p>
            )}

            <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={cancelLoading}
                onClick={() => {
                  setCancellingSession(null);
                  setCancelError(null);
                }}
                className="btn-soft"
              >
                Keep Registration
              </button>
              <button
                type="button"
                disabled={cancelLoading}
                onClick={handleCancelRegistration}
                className="inline-flex items-center justify-center gap-1.5 rounded-full bg-red-600 px-7 py-3.5 text-sm font-bold text-white transition-colors hover:bg-red-700 disabled:opacity-50"
              >
                {cancelLoading ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    <span>Cancelling...</span>
                  </>
                ) : (
                  <span>Yes, Cancel</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Hand Hint Animation Styles */}
      <style>{`
        @keyframes speakerHandTap {
          0%, 100% {
            transform: translateY(0) scale(1);
          }
          50% {
            transform: translateY(2.5px) scale(0.96);
          }
        }
        .speaker-hand-tap {
          animation: speakerHandTap 1.2s ease-in-out infinite;
        }
        @media (prefers-reduced-motion: reduce) {
          .speaker-hand-tap {
            animation: none !important;
          }
        }
      `}</style>
    </PageShell>
  );
};

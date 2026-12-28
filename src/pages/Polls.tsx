import React, { useEffect, useState } from "react";
import { EmptyState, PageShell, Panel } from "../components/PageShell";
import { supabase } from "../supabase";
import type { Poll, PollOption, PollVote, TopicSuggestion } from "../types/polls";
import { isNitEmail } from "../lib/nitEmail";
import { 
  Vote, 
  CheckCircle2, 
  AlertCircle, 
  Clock, 
  Sparkles, 
  Lightbulb, 
  Send, 
  Loader2, 
  Lock, 
  Trophy, 
  ChevronRight, 
  HelpCircle,
  GraduationCap,
  Layers,
  ArrowRight,
  ShieldCheck,
  X
} from "lucide-react";

interface PollsProps {
  setActiveTab: (tab: string) => void;
}

interface PollWithOptions extends Poll {
  options: PollOption[];
}

export const Polls: React.FC<PollsProps> = ({ setActiveTab }) => {
  const [polls, setPolls] = useState<PollWithOptions[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // User auth state
  const [currentUser, setCurrentUser] = useState<any | null>(null);
  const [isNitUser, setIsNitUser] = useState(false);

  // Votes state
  const [allVotes, setAllVotes] = useState<PollVote[]>([]);
  const [userVotes, setUserVotes] = useState<Record<string, string>>({}); // poll_id -> option_id
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>({}); // poll_id -> selected option_id
  const [changingVotePollId, setChangingVotePollId] = useState<string | null>(null);
  const [voteSubmitting, setVoteSubmitting] = useState<Record<string, boolean>>({});

  // Suggestion form state
  const [suggestionTitle, setSuggestionTitle] = useState("");
  const [suggestionCategory, setSuggestionCategory] = useState("System Design");
  const [suggestionWhy, setSuggestionWhy] = useState("");
  const [suggestionLoading, setSuggestionLoading] = useState(false);
  const [suggestionSuccess, setSuggestionSuccess] = useState<string | null>(null);
  const [suggestionError, setSuggestionError] = useState<string | null>(null);
  const [userPendingSuggestionsCount, setUserPendingSuggestionsCount] = useState(0);

  // Active view tab
  const [activeView, setActiveView] = useState<"active" | "past" | "suggest">("active");

  const categories = [
    "System Design",
    "DSA & Interview Prep",
    "AI & Machine Learning",
    "Full-Stack Web / Mobile",
    "Cloud & DevOps",
    "Career & Placements",
    "Open Source & Hackathons",
    "Other"
  ];

  // ---------------------------------------------------------------------------
  // Data Fetching
  // ---------------------------------------------------------------------------
  const fetchData = async () => {
    try {
      setLoading(true);
      setError(null);

      // 1. Get current authenticated user
      const { data: { user } } = await supabase.auth.getUser();
      setCurrentUser(user);
      if (user?.email) {
        setIsNitUser(isNitEmail(user.email));
      }

      // 2. Fetch active and closed polls
      const { data: pollsData, error: pollsErr } = await supabase
        .from("polls")
        .select("*")
        .in("status", ["active", "closed"])
        .order("created_at", { ascending: false });

      if (pollsErr) throw pollsErr;

      // 3. Fetch all options for these polls
      const pollIds = (pollsData || []).map((p) => p.id);
      let optionsData: PollOption[] = [];
      if (pollIds.length > 0) {
        const { data: opts, error: optsErr } = await supabase
          .from("poll_options")
          .select("*")
          .in("poll_id", pollIds)
          .order("sort_order", { ascending: true });

        if (optsErr) throw optsErr;
        optionsData = opts || [];
      }

      // 4. Fetch all votes to calculate totals
      const { data: votesData, error: votesErr } = await supabase
        .from("poll_votes")
        .select("id, poll_id, option_id, user_id, created_at");

      if (votesErr) throw votesErr;
      setAllVotes(votesData || []);

      // Build user votes map
      if (user && votesData) {
        const myVotes: Record<string, string> = {};
        votesData.forEach((v) => {
          if (v.user_id === user.id) {
            myVotes[v.poll_id] = v.option_id;
          }
        });
        setUserVotes(myVotes);
      }

      // 5. Fetch user pending suggestions count
      if (user) {
        const { count, error: countErr } = await supabase
          .from("topic_suggestions")
          .select("id", { count: "exact", head: true })
          .eq("user_id", user.id)
          .eq("status", "new");

        if (!countErr && count !== null) {
          setUserPendingSuggestionsCount(count);
        }
      }

      // Combine polls with options
      const combinedPolls: PollWithOptions[] = (pollsData || []).map((p) => ({
        ...p,
        options: optionsData.filter((opt) => opt.poll_id === p.id),
      }));

      setPolls(combinedPolls);
    } catch (err: any) {
      console.error("Error loading polls data:", err);
      setError(err.message || "Failed to load community polls.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // ---------------------------------------------------------------------------
  // Voting Handlers
  // ---------------------------------------------------------------------------
  const handleVoteSubmit = async (poll: PollWithOptions) => {
    if (!currentUser) {
      const returnHash = window.location.hash || "#polls";
      localStorage.setItem("auth_return_hash", returnHash);
      setActiveTab("auth");
      return;
    }

    const selectedOptionId = selectedOptions[poll.id];
    if (!selectedOptionId) {
      setError("Please select an option before submitting.");
      return;
    }

    if (poll.nit_only && !isNitUser) {
      setError("This poll is restricted to NIT Raipur students.");
      return;
    }

    setVoteSubmitting((prev) => ({ ...prev, [poll.id]: true }));
    setError(null);

    try {
      const isUpdating = !!userVotes[poll.id];

      if (isUpdating) {
        // Update existing vote
        const { error: updateErr } = await supabase
          .from("poll_votes")
          .update({ option_id: selectedOptionId })
          .eq("poll_id", poll.id)
          .eq("user_id", currentUser.id);

        if (updateErr) throw updateErr;
      } else {
        // Cast new vote
        const { error: insertErr } = await supabase
          .from("poll_votes")
          .insert({
            poll_id: poll.id,
            option_id: selectedOptionId,
            user_id: currentUser.id,
          });

        if (insertErr) throw insertErr;
      }

      // Refresh votes locally without full reload
      const { data: updatedVotes, error: votesErr } = await supabase
        .from("poll_votes")
        .select("id, poll_id, option_id, user_id, created_at");

      if (!votesErr && updatedVotes) {
        setAllVotes(updatedVotes);
        const myVotes: Record<string, string> = {};
        updatedVotes.forEach((v) => {
          if (v.user_id === currentUser.id) {
            myVotes[v.poll_id] = v.option_id;
          }
        });
        setUserVotes(myVotes);
      }

      setChangingVotePollId(null);
    } catch (err: any) {
      console.error("Vote error:", err);
      setError(err.message || "Failed to cast vote. Please try again.");
    } finally {
      setVoteSubmitting((prev) => ({ ...prev, [poll.id]: false }));
    }
  };

  // ---------------------------------------------------------------------------
  // Topic Suggestion Handler
  // ---------------------------------------------------------------------------
  const handleSuggestionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      const returnHash = window.location.hash || "#polls";
      localStorage.setItem("auth_return_hash", returnHash);
      setActiveTab("auth");
      return;
    }

    if (!suggestionTitle.trim()) {
      setSuggestionError("Please enter a topic title.");
      return;
    }

    if (userPendingSuggestionsCount >= 3) {
      setSuggestionError("You already have 3 pending suggestions under review. Thank you for your contributions!");
      return;
    }

    setSuggestionLoading(true);
    setSuggestionError(null);
    setSuggestionSuccess(null);

    try {
      const { error: insertErr } = await supabase
        .from("topic_suggestions")
        .insert({
          user_id: currentUser.id,
          email: currentUser.email,
          title: suggestionTitle.trim(),
          category: suggestionCategory,
          why_helpful: suggestionWhy.trim() || null,
          status: "new",
        });

      if (insertErr) throw insertErr;

      setSuggestionSuccess("Topic suggestion submitted! Our team and mentors will review it.");
      setSuggestionTitle("");
      setSuggestionWhy("");
      setUserPendingSuggestionsCount((c) => c + 1);
    } catch (err: any) {
      console.error("Suggestion error:", err);
      setSuggestionError(err.message || "Failed to submit topic suggestion.");
    } finally {
      setSuggestionLoading(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------
  const getPollVoteCount = (pollId: string, optionId?: string) => {
    if (optionId) {
      return allVotes.filter((v) => v.poll_id === pollId && v.option_id === optionId).length;
    }
    return allVotes.filter((v) => v.poll_id === pollId).length;
  };

  const getOptionPercentage = (pollId: string, optionId: string) => {
    const total = getPollVoteCount(pollId);
    if (total === 0) return 0;
    const optionVotes = getPollVoteCount(pollId, optionId);
    return Math.round((optionVotes / total) * 100);
  };

  const isPollExpired = (closesAt?: string | null) => {
    if (!closesAt) return false;
    return new Date(closesAt).getTime() < Date.now();
  };

  const activePolls = polls.filter((p) => p.status === "active" && !isPollExpired(p.closes_at));
  const pastPolls = polls.filter((p) => p.status === "closed" || isPollExpired(p.closes_at));

  const views = [
    { id: "active", label: `Active (${activePolls.length})`, icon: <Vote size={16} /> },
    { id: "suggest", label: "Suggest", icon: <Lightbulb size={16} /> },
    { id: "past", label: `Results (${pastPolls.length})`, icon: <Trophy size={16} /> },
  ] as const;

  return (
    <PageShell
      title="What should we talk about next?"
      intro="Vote on upcoming masterclass topics, request technologies, and influence which industry leaders and alumni we invite."
      extra={
        <div role="group" aria-label="Show" className="inline-flex rounded-full border border-fg/10 bg-card/75 p-1.5">
          {views.map((view) => (
            <button key={view.id} aria-pressed={activeView === view.id} onClick={() => setActiveView(view.id)} className="tab-soft">
              {view.icon} {view.label}
            </button>
          ))}
        </div>
      }
    >
      <div className="space-y-8">
        {currentUser && (
          <p className="flex items-center justify-center gap-2 text-center text-xs text-muted">
            {isNitUser ? <GraduationCap size={15} className="shrink-0 text-emerald-400" /> : <ShieldCheck size={15} className="shrink-0" />}
            <span>{isNitUser ? "Verified NIT Raipur student" : "Signed in as"} <span className="font-semibold text-fg">{currentUser.email}</span></span>
          </p>
        )}

        {error && (
          <div role="alert" className="mx-auto flex max-w-xl items-center justify-between gap-3 rounded-2xl border border-red-500/20 bg-red-500/10 p-4 text-sm text-red-400">
            <span className="flex items-center gap-2"><AlertCircle size={18} className="shrink-0" /> {error}</span>
            <button onClick={() => setError(null)} aria-label="Dismiss"><X size={16} /></button>
          </div>
        )}

        {/* ========================================================================= */}
        {/* ACTIVE POLLS SECTION */}
        {/* ========================================================================= */}
        {activeView === "active" && (
          <div className="space-y-6">
            {loading ? (
              <div className="py-20 flex flex-col items-center justify-center gap-3">
                <Loader2 className="w-8 h-8 animate-spin text-fg" />
                <p className="text-sm text-muted">Loading active polls...</p>
              </div>
            ) : activePolls.length === 0 ? (
              <EmptyState icon={<Vote size={24} />} title="No active polls right now" text="Have a great idea you'd like us to cover next? Tell us and it could become the next poll.">
                <button onClick={() => setActiveView("suggest")} className="btn-main"><Lightbulb size={16} /> Suggest a topic</button>
              </EmptyState>
            ) : (
              <div className="flex flex-wrap justify-center gap-6">
                {activePolls.map((poll) => {
                  const hasVoted = !!userVotes[poll.id];
                  const isChangingVote = changingVotePollId === poll.id;
                  const totalVotes = getPollVoteCount(poll.id);
                  const isRestrictedNonNit = poll.nit_only && !isNitUser;
                  const isSubmitting = voteSubmitting[poll.id];

                  return (
                    <Panel
                      key={poll.id}
                      className="flex w-full flex-col justify-between space-y-6 p-6 sm:p-8 lg:w-[calc(50%-12px)]"
                    >
                      {/* Poll Header */}
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2">
                            <span className="px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                              Active Poll
                            </span>
                            {poll.nit_only && (
                              <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-fg/10 text-fg border border-fg/25 flex items-center gap-1">
                                <GraduationCap size={12} /> NIT Raipur Only
                              </span>
                            )}
                          </div>

                          {poll.closes_at && (
                            <span className="text-xs text-faint flex items-center gap-1">
                              <Clock size={13} />
                              Closes {new Date(poll.closes_at).toLocaleDateString("en-IN", { month: "short", day: "numeric" })}
                            </span>
                          )}
                        </div>

                        <h3 className="text-xl sm:text-2xl font-extrabold text-fg tracking-tight">
                          {poll.question}
                        </h3>

                        {poll.subtitle && (
                          <p className="text-sm text-muted">{poll.subtitle}</p>
                        )}
                      </div>

                      {/* Poll Body: Voting Mode vs Results Mode */}
                      {(!hasVoted || isChangingVote) && !isRestrictedNonNit ? (
                        /* ---- VOTING MODE ---- */
                        <div className="space-y-4">
                          <div className="space-y-2.5">
                            {poll.options.map((opt) => {
                              const isSelected = (selectedOptions[poll.id] || userVotes[poll.id]) === opt.id;
                              return (
                                <label
                                  key={opt.id}
                                  onClick={() => setSelectedOptions((prev) => ({ ...prev, [poll.id]: opt.id }))}
                                  className={`flex items-center justify-between p-4 rounded-2xl border cursor-pointer transition-all ${
                                    isSelected
                                      ? "bg-fg/10 border-fg text-fg"
                                      : "bg-inset border-fg/[0.08] text-muted hover:text-fg hover:border-fg/20"
                                  }`}
                                >
                                  <div className="flex items-center gap-3">
                                    <div className={`w-5 h-5 rounded-full border flex items-center justify-center transition-all ${
                                      isSelected ? "border-fg bg-fg" : "border-fg/30"
                                    }`}>
                                      {isSelected && <div className="w-2 h-2 rounded-full bg-on-fg" />}
                                    </div>
                                    <span className="text-sm font-semibold text-fg">{opt.label}</span>
                                  </div>
                                </label>
                              );
                            })}
                          </div>

                          <div className="flex items-center gap-3 pt-2">
                            <button
                              onClick={() => handleVoteSubmit(poll)}
                              disabled={isSubmitting || !(selectedOptions[poll.id] || userVotes[poll.id])}
                              className="btn-main flex-1"
                            >
                              {isSubmitting ? (
                                <Loader2 size={16} className="animate-spin" />
                              ) : (
                                <Vote size={16} />
                              )}
                              {hasVoted ? "Update My Vote" : "Submit My Vote"}
                            </button>

                            {isChangingVote && (
                              <button
                                onClick={() => setChangingVotePollId(null)}
                                className="btn-soft"
                              >
                                Cancel
                              </button>
                            )}
                          </div>
                        </div>
                      ) : isRestrictedNonNit ? (
                        /* ---- NON-NIT RESTRICTION BANNER ---- */
                        <div className="p-6 rounded-2xl bg-inset border border-amber-500/20 text-center space-y-3">
                          <div className="w-10 h-10 rounded-full bg-amber-500/10 text-amber-400 flex items-center justify-center mx-auto">
                            <Lock size={18} />
                          </div>
                          <h4 className="text-sm font-bold text-fg">Exclusive to NIT Raipur Students</h4>
                          <p className="text-xs text-muted max-w-sm mx-auto">
                            This poll is restricted to students with an official <code className="text-fg">@nitrr.ac.in</code> email account. You can view the final poll results once voting concludes!
                          </p>
                        </div>
                      ) : (
                        /* ---- RESULTS VIEW (USER HAS VOTED) ---- */
                        <div className="space-y-4">
                          <div className="space-y-3">
                            {poll.options.map((opt) => {
                              const pct = getOptionPercentage(poll.id, opt.id);
                              const count = getPollVoteCount(poll.id, opt.id);
                              const isMyVote = userVotes[poll.id] === opt.id;

                              return (
                                <div key={opt.id} className="space-y-1.5">
                                  <div className="flex items-center justify-between text-xs font-semibold">
                                    <span className="flex items-center gap-2 text-fg">
                                      {opt.label}
                                      {isMyVote && (
                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                                          Your Choice
                                        </span>
                                      )}
                                    </span>
                                    <span className="text-muted">
                                      {pct}% ({count})
                                    </span>
                                  </div>

                                  {/* Progress bar */}
                                  <div className="h-3 w-full bg-inset rounded-full overflow-hidden border border-fg/[0.06] relative">
                                    <div
                                      className="h-full rounded-full transition-all duration-500"
                                      style={{
                                        width: `${pct}%`,
                                        background: isMyVote
                                          ? "rgb(var(--fg))"
                                          : "rgb(var(--fg) / 0.35)"
                                      }}
                                    />
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          {/* Footer / Change Vote */}
                          <div className="pt-3 border-t border-fg/[0.08] flex items-center justify-between">
                            <span className="text-xs text-faint">
                              Total {totalVotes} {totalVotes === 1 ? "vote" : "votes"}
                            </span>

                            <button
                              onClick={() => {
                                setSelectedOptions((prev) => ({ ...prev, [poll.id]: userVotes[poll.id] }));
                                setChangingVotePollId(poll.id);
                              }}
                              className="text-xs font-semibold text-fg hover:text-soft transition-colors"
                            >
                              Change My Vote
                            </button>
                          </div>
                        </div>
                      )}
                    </Panel>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ========================================================================= */}
        {/* TOPIC SUGGESTION FORM SECTION */}
        {/* ========================================================================= */}
        {activeView === "suggest" && (
          <Panel className="mx-auto max-w-lg space-y-6 p-6 sm:p-8">
            <div className="text-center">
              <h2 className="text-2xl font-extrabold tracking-tight text-fg">Suggest a workshop topic</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                Tell us what you want to learn. We find mentors, alumni and engineers to run sessions on what students ask for.
              </p>
            </div>

            {suggestionSuccess && (
              <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-sm flex items-center gap-3">
                <CheckCircle2 size={18} className="shrink-0" />
                <span>{suggestionSuccess}</span>
              </div>
            )}

            {suggestionError && (
              <div className="p-4 rounded-2xl bg-red-500/10 border border-red-500/30 text-red-400 text-sm flex items-center gap-3">
                <AlertCircle size={18} className="shrink-0" />
                <span>{suggestionError}</span>
              </div>
            )}

            {userPendingSuggestionsCount >= 3 ? (
              <div className="p-5 rounded-2xl bg-inset border border-fg/10 text-center space-y-2">
                <p className="text-sm font-bold text-fg">Rate Limit Reached</p>
                <p className="text-xs text-muted">
                  You currently have 3 suggestions pending review. Once our team evaluates them, you can submit more!
                </p>
              </div>
            ) : (
              <form onSubmit={handleSuggestionSubmit} className="space-y-5">
                {/* User Email (Read-Only) */}
                <div className="space-y-1.5">
                  <label className="label-soft flex items-center justify-between">
                    <span>Your Account Email</span>
                    <span className="flex items-center gap-1 text-[11px] font-medium normal-case tracking-normal text-faint">
                      <Lock size={10} /> Read-only
                    </span>
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={currentUser?.email || "Not signed in"}
                    className="input-soft cursor-not-allowed text-muted"
                  />
                </div>

                {/* Topic Title */}
                <div className="space-y-1.5">
                  <label className="label-soft">
                    Topic Title <span className="text-red-400">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={suggestionTitle}
                    onChange={(e) => setSuggestionTitle(e.target.value)}
                    placeholder="e.g. Distributed Caching & Redis Under the Hood"
                    className="input-soft"
                  />
                </div>

                {/* Category */}
                <div className="space-y-1.5">
                  <label className="label-soft">
                    Domain / Category
                  </label>
                  <select
                    value={suggestionCategory}
                    onChange={(e) => setSuggestionCategory(e.target.value)}
                    className="input-soft"
                  >
                    {categories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Why it would be helpful */}
                <div className="space-y-1.5">
                  <label className="label-soft">
                    Why would this workshop be helpful? (Optional)
                  </label>
                  <textarea
                    rows={3}
                    value={suggestionWhy}
                    onChange={(e) => setSuggestionWhy(e.target.value)}
                    placeholder="e.g. Many students are preparing for backend interviews where high-scale caching questions are asked frequently..."
                    className="input-soft resize-none"
                  />
                </div>

                {/* Submit button */}
                <button
                  type="submit"
                  disabled={suggestionLoading || !currentUser}
                  className="btn-main w-full"
                >
                  {suggestionLoading ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <Send size={16} />
                  )}
                  Submit Suggestion
                </button>
              </form>
            )}
          </Panel>
        )}

        {/* ========================================================================= */}
        {/* PAST POLLS & RESULTS SECTION */}
        {/* ========================================================================= */}
        {activeView === "past" && (
          <div className="space-y-6">
            {pastPolls.length === 0 ? (
              <EmptyState icon={<Trophy size={24} />} title="No results yet" text="Once a poll closes, its final votes will appear here." />
            ) : (
              <div className="flex flex-wrap justify-center gap-6">
                {pastPolls.map((poll) => {
                  const totalVotes = getPollVoteCount(poll.id);
                  
                  // Find winner option
                  let maxVotes = -1;
                  let winnerOptionId = "";
                  poll.options.forEach((opt) => {
                    const c = getPollVoteCount(poll.id, opt.id);
                    if (c > maxVotes) {
                      maxVotes = c;
                      winnerOptionId = opt.id;
                    }
                  });

                  return (
                    <Panel
                      key={poll.id}
                      className="w-full space-y-6 p-6 sm:p-8 lg:w-[calc(50%-12px)]"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-zinc-500/10 text-zinc-400 border border-zinc-500/20">
                            Concluded Poll
                          </span>
                          <span className="text-xs text-faint">
                            Total {totalVotes} {totalVotes === 1 ? "vote" : "votes"}
                          </span>
                        </div>

                        <h3 className="text-xl font-bold text-fg">{poll.question}</h3>
                        {poll.subtitle && (
                          <p className="text-xs text-muted">{poll.subtitle}</p>
                        )}
                      </div>

                      <div className="space-y-3">
                        {poll.options.map((opt) => {
                          const pct = getOptionPercentage(poll.id, opt.id);
                          const count = getPollVoteCount(poll.id, opt.id);
                          const isWinner = opt.id === winnerOptionId && maxVotes > 0;

                          return (
                            <div key={opt.id} className="space-y-1.5">
                              <div className="flex items-center justify-between text-xs font-semibold">
                                <span className="flex items-center gap-1.5 text-fg">
                                  {isWinner && <Trophy size={13} className="text-fg" />}
                                  {opt.label}
                                  {isWinner && (
                                    <span className="text-[10px] font-bold text-fg uppercase">
                                      (Winner)
                                    </span>
                                  )}
                                </span>
                                <span className="text-muted">
                                  {pct}% ({count})
                                </span>
                              </div>

                              <div className="h-2.5 w-full bg-inset rounded-full overflow-hidden border border-fg/[0.06]">
                                <div
                                  className="h-full rounded-full"
                                  style={{
                                    width: `${pct}%`,
                                    background: isWinner
                                      ? "rgb(var(--fg))"
                                      : "rgb(var(--fg) / 0.25)"
                                  }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </Panel>
                  );
                })}
              </div>
            )}
          </div>
        )}

      </div>
    </PageShell>
  );
};

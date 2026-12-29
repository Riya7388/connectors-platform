import React, { useState, useEffect, useRef } from "react";
import { Sun, Moon, Menu, X, LogOut, ChevronDown, GraduationCap, LayoutDashboard, ShieldAlert } from "lucide-react";
import { supabase } from "../supabase";
import { forgetSession } from "../lib/personalData";

interface NavbarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  darkMode: boolean;
  setDarkMode: (dark: boolean) => void;
  isAdmin?: boolean;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  setActiveTab,
  darkMode,
  setDarkMode,
  isAdmin = false,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [user, setUser] = useState<any>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [mentorProfile, setMentorProfile] = useState<any>(null);
  const [mentorApplicationStatus, setMentorApplicationStatus] = useState<string | null>(null);
  const [pendingRequestsCount, setPendingRequestsCount] = useState<number>(0);
  const [hidden, setHidden] = useState(false);

  // The header slides away while reading down and returns on the way up
  useEffect(() => {
    let last = window.scrollY;
    let moved = 0;
    const onScroll = () => {
      const y = window.scrollY;
      moved = Math.sign(y - last) === Math.sign(moved) ? moved + y - last : y - last;
      last = y;
      if (y < 100 || moved < -40) setHidden(false);
      else if (moved > 40) setHidden(true);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    // Get initial session
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user || null);
    });

    // Listen for auth changes
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user || null);
    });

    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!user) {
      setMentorProfile(null);
      setPendingRequestsCount(0);
      setMentorApplicationStatus(null);
      return;
    }

    const checkMentorStatus = async () => {
      const { data: mentorProfiles } = await supabase
        .from("mentors")
        .select("*")
        .eq("user_id", user.id);

      if (mentorProfiles && mentorProfiles.length > 0) {
        const approvedMentor = mentorProfiles.find(m => m.application_status === "approved");
        const mentor = approvedMentor || mentorProfiles[0];
        setMentorApplicationStatus(mentor.application_status);

        if (approvedMentor) {
          setMentorProfile(approvedMentor);

          // Fetch pending requests count cheaply for mentor
          const { count } = await supabase
            .from("booking_requests")
            .select("id", { count: "exact", head: true })
            .eq("mentor_id", approvedMentor.id)
            .eq("status", "pending");
          setPendingRequestsCount(count || 0);
        } else {
          setMentorProfile(null);
          setPendingRequestsCount(0);
        }
      } else {
        setMentorApplicationStatus(null);
        setMentorProfile(null);
        setPendingRequestsCount(0);
      }
    };

    checkMentorStatus();
  }, [user]);

  // Realtime updates for pending requests count
  useEffect(() => {
    if (!mentorProfile?.id) return;

    const channel = supabase
      .channel(`mentor_pending_requests_${mentorProfile.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'booking_requests',
          filter: `mentor_id=eq.${mentorProfile.id}`
        },
        async () => {
          const { count } = await supabase
            .from("booking_requests")
            .select("id", { count: "exact", head: true })
            .eq("mentor_id", mentorProfile.id)
            .eq("status", "pending");
          setPendingRequestsCount(count || 0);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [mentorProfile?.id]);

  useEffect(() => {
    if (!user) {
      setUnreadCount(0);
      return;
    }

    const fetchUnreadCount = async () => {
      const { count } = await supabase
        .from("chat_messages")
        .select("*", { count: "exact", head: true })
        .is("read_at", null)
        .neq("sender_id", user.id);
      
      setUnreadCount(count || 0);
    };

    fetchUnreadCount();

    const channel = supabase
      .channel('unread_messages')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'chat_messages' },
        () => {
          fetchUnreadCount();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user]);

  // Close profile dropdown on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const handleSignOut = async () => {
    setProfileOpen(false);
    setMobileMenuOpen(false);
    const { error } = await supabase.auth.signOut();
    if (error) forgetSession();
    // App.tsx session guard handles redirect automatically
  };

  // Mentors get their own page, applicants their application, everybody else the way in.
  const mentorLink = mentorApplicationStatus === "approved" ? { id: "mentor", label: "Mentor page" }
    : { id: "become-mentor", label: mentorApplicationStatus ? "My Application" : "Become Mentor" };

  const navLinks = [
    { id: "home", label: "Home" },
    { id: "sessions", label: "Sessions" },
    { id: "resources", label: "Resources" },
    { id: "polls", label: "Polls" },
    { id: "find-mentor", label: "Mentors" },
    ...(user ? [{ id: "dashboard", label: "Dashboard" }] : []),
    mentorLink,
    ...(isAdmin ? [{ id: "admin", label: "Admin" }] : []),
  ];

  const displayName = user?.user_metadata?.full_name || user?.email?.split("@")[0] || "Account";
  const avatarLetter = displayName.charAt(0).toUpperCase();

  return (
    <>
    <nav className={`sticky top-0 z-50 w-full border-b border-line bg-card text-fg transition-transform duration-300 ease-out focus-within:translate-y-0 motion-reduce:transition-none ${hidden && !mobileMenuOpen && !profileOpen ? "-translate-y-full" : ""}`}>
      <div className="flex h-[68px] w-full items-center justify-between px-4 sm:px-6">
        {/* Logo */}
        <button onClick={() => setActiveTab("home")} aria-label="Connectors home" className="text-xl font-black tracking-[-0.05em]">
          connectors
        </button>

        {/* Desktop Navigation Links */}
        <div className="ml-auto mr-5 hidden items-center gap-5 lg:flex xl:mr-7 xl:gap-7">
          {navLinks.map((link) => {
            const isActive = activeTab === link.id;
            return (
              <button
                key={link.id}
                onClick={() => setActiveTab(link.id)}
                aria-current={isActive ? "page" : undefined}
                className={`flex items-center gap-1.5 whitespace-nowrap py-2 text-xs font-medium uppercase tracking-[0.08em] underline-offset-8 decoration-2 hover:underline ${isActive ? "underline" : ""}`}
              >
                <span>{link.label}</span>
                {link.id === "mentor" && pendingRequestsCount > 0 && (
                  <span className="bg-amber-500 text-black text-[10px] font-extrabold px-1.5 py-0.2 rounded-full leading-tight">
                    {pendingRequestsCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-3">
          {/* Dark mode toggle */}
          <button
            onClick={() => setDarkMode(!darkMode)}
            className="p-2 text-fg hover:bg-background"
            aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
            title={darkMode ? "Light mode" : "Dark mode"}
          >
            {darkMode ? <Sun size={20} /> : <Moon size={20} />}
          </button>

          {user ? (
            /* ---- Authenticated: Profile Dropdown ---- */
            <div ref={profileRef} className="relative hidden lg:block">
              <button
                type="button"
                onClick={() => setProfileOpen((v) => !v)}
                className="group flex items-center gap-2 border border-line py-1 pl-1 pr-3 hover:border-fg"
              >
                {/* Avatar circle */}
                <div className="relative flex h-8 w-8 items-center justify-center bg-fg text-sm font-semibold text-on-fg">
                  {avatarLetter}
                  {unreadCount > 0 && (
                    <div className="absolute -top-1 -right-1 w-4 h-4 bg-red-500 rounded-full border-2 border-card flex items-center justify-center text-[10px] font-bold text-white shadow-sm">
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </div>
                  )}
                </div>
                <span className="text-sm font-semibold text-fg truncate max-w-[100px]">
                  {displayName}
                </span>
                <ChevronDown
                  size={14}
                  className={`text-fg/70 transition-transform duration-200 ${
                    profileOpen ? "rotate-180" : ""
                  }`}
                />
              </button>

              {/* Dropdown */}
              {profileOpen && (
                <div className="absolute right-0 mt-2 w-60 border border-fg bg-card overflow-hidden z-50 animate-fade-in">
                  {/* User info header */}
                  <div className="px-4 py-3 border-b border-line">
                    <p className="label text-fg/70">
                      Signed in as
                    </p>
                    <p className="text-sm font-semibold text-fg truncate mt-0.5">
                      {user.email}
                    </p>
                  </div>

                  {/* Menu items */}
                  <div className="py-1.5">
                    <button
                      onClick={() => {
                        setActiveTab("dashboard");
                        setProfileOpen(false);
                      }}
                      className="w-full flex items-center justify-between px-4 py-2.5 text-sm text-fg hover:bg-background transition-colors duration-150 text-left group"
                    >
                      <div className="flex items-center gap-3">
                        <LayoutDashboard size={15} className="text-fg/70 transition-colors" />
                        Dashboard
                      </div>
                      <div className="flex items-center gap-1.5">
                        {unreadCount > 0 && (
                          <div className="bg-red-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full">
                            {unreadCount}
                          </div>
                        )}
                      </div>
                    </button>

                    <button
                      onClick={() => {
                        setActiveTab(mentorLink.id);
                        setProfileOpen(false);
                      }}
                      className="w-full flex items-center justify-between px-4 py-2.5 text-sm text-fg hover:bg-background transition-colors duration-150 text-left"
                    >
                      <span className="flex items-center gap-3">
                        <GraduationCap size={15} className="text-fg/70" />
                        {mentorLink.label}
                      </span>
                      {pendingRequestsCount > 0 && (
                        <span className="bg-amber-500 text-black text-[10px] font-extrabold px-1.5 py-0.5 rounded-full">{pendingRequestsCount} new</span>
                      )}
                    </button>

                    {isAdmin && (
                      <button
                        onClick={() => {
                          setActiveTab("admin");
                          setProfileOpen(false);
                        }}
                        className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-fg hover:bg-background transition-colors duration-150 text-left group font-semibold"
                      >
                        <ShieldAlert size={15} className="text-fg" />
                        Admin Console
                      </button>
                    )}
                  </div>

                  <div className="border-t border-line py-1.5">
                    <button
                      onClick={handleSignOut}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-red-700 hover:bg-red-50 transition-colors duration-150 text-left"
                    >
                      <LogOut size={15} />
                      Sign Out
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* ---- Unauthenticated: Login / Sign-up ---- */
            <>
              <button onClick={() => setActiveTab("auth")} className="hidden px-2 py-2 text-xs font-medium uppercase tracking-[0.08em] underline-offset-8 decoration-2 hover:underline lg:block">
                Login
              </button>
              <button onClick={() => setActiveTab("auth")} className="btn-square hidden min-h-11 bg-fg py-2 text-on-fg hover:bg-fg/80 lg:inline-flex">
                Sign up
              </button>
            </>
          )}

          {/* Mobile Menu Toggle */}
          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="flex h-10 w-10 items-center justify-center bg-fg text-on-fg lg:hidden"
            aria-label="Toggle menu"
            aria-expanded={mobileMenuOpen}
          >
            {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="absolute left-0 top-[68px] z-40 flex max-h-[calc(100dvh-68px)] w-full flex-col gap-1 overflow-y-auto border-b border-line bg-card p-4 lg:hidden">
          {navLinks.map((link) => {
            const isActive = activeTab === link.id;
            return (
              <button
                key={link.id}
                onClick={() => {
                  setMobileMenuOpen(false);
                  setActiveTab(link.id);
                }}
                aria-current={isActive ? "page" : undefined}
                className={`flex items-center justify-between py-2 text-left text-3xl font-medium tracking-[-0.04em] ${isActive ? "underline decoration-2 underline-offset-4" : ""}`}
              >
                <span>{link.label}</span>
                {link.id === "mentor" && pendingRequestsCount > 0 && (
                  <span className="bg-amber-500 text-black text-xs font-extrabold px-2 py-0.5 rounded-full">
                    {pendingRequestsCount} pending
                  </span>
                )}
              </button>
            );
          })}

          <hr className="my-3 border-line" />

          <div className="flex flex-col gap-3 pt-1">
            {user ? (
              <>
                {/* Mobile: user info */}
                <div className="flex items-center gap-3 px-3 py-2.5 border border-line">
                  <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center bg-fg text-sm font-semibold text-on-fg">
                    {avatarLetter}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-fg truncate">{displayName}</p>
                    <p className="text-xs text-fg/70 truncate">{user.email}</p>
                  </div>
                </div>

                <button
                  onClick={handleSignOut}
                  className="btn-square w-full gap-2 bg-red-50 text-red-700 hover:bg-red-100"
                >
                  <LogOut size={16} /> Sign Out
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={() => {
                    setActiveTab("auth");
                    setMobileMenuOpen(false);
                  }}
                  className="btn-square w-full border border-fg hover:bg-background"
                >
                  Login
                </button>
                <button
                  onClick={() => {
                    setActiveTab("auth");
                    setMobileMenuOpen(false);
                  }}
                  className="btn-square w-full bg-fg text-on-fg hover:bg-fg/80"
                >
                  Sign up
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </nav>

    </>
  );
};

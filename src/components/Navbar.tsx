import React, { useState, useEffect, useRef } from "react";
import { Sun, Moon, Menu, X, LogOut, User, ChevronDown, LayoutDashboard, ShieldAlert } from "lucide-react";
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
  const [isMentor, setIsMentor] = useState(false);
  const [mentorProfile, setMentorProfile] = useState<any>(null);
  const [hasMentorRow, setHasMentorRow] = useState(false);
  const [mentorApplicationStatus, setMentorApplicationStatus] = useState<string | null>(null);
  const [noticePopupOpen, setNoticePopupOpen] = useState(false);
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
      setIsMentor(false);
      setMentorProfile(null);
      setHasMentorRow(false);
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
        setHasMentorRow(true);
        setMentorApplicationStatus(mentor.application_status);

        if (approvedMentor) {
          setIsMentor(true);
          setMentorProfile(approvedMentor);

          // Fetch pending requests count cheaply for mentor
          const { count } = await supabase
            .from("booking_requests")
            .select("id", { count: "exact", head: true })
            .eq("mentor_id", approvedMentor.id)
            .eq("status", "pending");
          setPendingRequestsCount(count || 0);
        } else {
          setIsMentor(false);
          setMentorProfile(null);
          setPendingRequestsCount(0);
        }
      } else {
        setHasMentorRow(false);
        setMentorApplicationStatus(null);
        setIsMentor(false);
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

  const handleToggleOnline = async (checked: boolean) => {
    if (!mentorProfile) return;
    const nowStr = new Date().toISOString();
    
    // Optimistic UI update
    setMentorProfile((prev: any) => prev ? { ...prev, is_online: checked, last_online_at: nowStr } : null);

    const { data, error } = await supabase
      .from("mentors")
      .update({
        is_online: checked,
        last_online_at: nowStr
      })
      .eq("id", mentorProfile.id)
      .select()
      .single();

    if (error) {
      console.error("Error updating online status:", error);
      alert("Failed to update status.");
      // Rollback
      setMentorProfile((prev: any) => prev ? { ...prev, is_online: !checked } : null);
    } else if (data) {
      setMentorProfile(data);
    }
  };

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

  const navLinks = [
    { id: "home", label: "Home" },
    { id: "sessions", label: "Sessions" },
    { id: "resources", label: "Resources" },
    { id: "polls", label: "Polls" },
    { id: "find-mentor", label: "Mentors" },
    ...(user ? [{ id: "dashboard", label: "Dashboard" }] : []),
    { id: "become-mentor", label: hasMentorRow ? "Edit Profile" : "Become Mentor" },
    ...(isAdmin ? [{ id: "admin", label: "Admin" }] : []),
  ];

  const handleNavClick = (tabId: string) => {
    if (tabId === "become-mentor" && hasMentorRow) {
      setNoticePopupOpen(true);
    } else {
      setActiveTab(tabId);
    }
  };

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
                onClick={() => handleNavClick(link.id)}
                aria-current={isActive ? "page" : undefined}
                className={`flex items-center gap-1.5 whitespace-nowrap py-2 text-xs font-medium uppercase tracking-[0.08em] underline-offset-8 decoration-2 hover:underline ${isActive ? "underline" : ""}`}
              >
                <span>{link.label}</span>
                {link.id === "dashboard" && isMentor && pendingRequestsCount > 0 && (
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

          {/* Mentor Availability Toggle (Desktop/Tablet) */}
          {user && isMentor && mentorProfile && (
            <div className="hidden items-center gap-2 border border-line px-3 py-1.5 text-xs font-medium lg:flex">
              <span className={`w-2 h-2 rounded-full ${mentorProfile.is_online ? 'bg-green-500 animate-pulse' : 'bg-fg/40'}`}></span>
              <span className="hidden select-none xl:inline-block">
                {mentorProfile.is_online ? "Available" : "Offline"}
              </span>
              <label className="relative inline-flex items-center cursor-pointer ml-1">
                <input 
                  type="checkbox" 
                  checked={!!mentorProfile.is_online}
                  onChange={(e) => handleToggleOnline(e.target.checked)}
                  className="sr-only peer" 
                />
                <div className="w-9 h-5 bg-fg/20 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-green-500"></div>
              </label>
            </div>
          )}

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
                    {hasMentorRow ? (
                      <button
                        onClick={() => {
                          setProfileOpen(false);
                          setNoticePopupOpen(true);
                        }}
                        className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-fg hover:bg-background transition-colors duration-150 text-left group font-semibold"
                      >
                        <User size={15} className="text-fg/70 transition-colors" />
                        Edit Profile
                      </button>
                    ) : (
                      <button
                        onClick={() => {
                          setActiveTab("home");
                          setProfileOpen(false);
                        }}
                        className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-fg hover:bg-background transition-colors duration-150 text-left group"
                      >
                        <User size={15} className="text-fg/70 transition-colors" />
                        My Profile
                      </button>
                    )}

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
                        {isMentor && pendingRequestsCount > 0 && (
                          <div className="bg-amber-500 text-black text-[10px] font-extrabold px-1.5 py-0.5 rounded-full">
                            {pendingRequestsCount} new
                          </div>
                        )}
                        {unreadCount > 0 && (
                          <div className="bg-red-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full">
                            {unreadCount}
                          </div>
                        )}
                      </div>
                    </button>

                    {!hasMentorRow && (
                      <button
                        onClick={() => {
                          setActiveTab("become-mentor");
                          setProfileOpen(false);
                        }}
                        className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-fg hover:bg-background transition-colors duration-150 text-left group"
                      >
                        <LayoutDashboard size={15} className="text-fg/70 transition-colors" />
                        Become Mentor
                      </button>
                    )}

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
                  handleNavClick(link.id);
                }}
                aria-current={isActive ? "page" : undefined}
                className={`flex items-center justify-between py-2 text-left text-3xl font-medium tracking-[-0.04em] ${isActive ? "underline decoration-2 underline-offset-4" : ""}`}
              >
                <span>{link.label}</span>
                {link.id === "dashboard" && isMentor && pendingRequestsCount > 0 && (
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

                {/* Mobile availability toggle */}
                {isMentor && mentorProfile && (
                  <div className="flex items-center justify-between px-3 py-2.5 border border-line">
                    <div className="flex items-center gap-2">
                      <span className={`w-2 h-2 rounded-full ${mentorProfile.is_online ? 'bg-green-500 animate-pulse' : 'bg-fg/40'}`}></span>
                      <span className="text-sm font-semibold text-fg">
                        {mentorProfile.is_online ? "I'm Available Now" : "I'm Offline"}
                      </span>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input 
                        type="checkbox" 
                        checked={!!mentorProfile.is_online}
                        onChange={(e) => handleToggleOnline(e.target.checked)}
                        className="sr-only peer" 
                      />
                      <div className="w-9 h-5 bg-fg/20 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-green-500"></div>
                    </label>
                  </div>
                )}

                {hasMentorRow ? (
                  <button
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setNoticePopupOpen(true);
                    }}
                    className="flex items-center gap-2 text-sm font-semibold text-fg py-2 transition-colors duration-200"
                  >
                    <User size={16} className="text-fg/70" />
                    Edit Profile
                  </button>
                ) : (
                  <button
                    onClick={() => {
                      setActiveTab("become-mentor");
                      setMobileMenuOpen(false);
                    }}
                    className="flex items-center gap-2 text-sm font-semibold text-fg py-2 transition-colors duration-200"
                  >
                    <LayoutDashboard size={16} className="text-fg/70" />
                    Become Mentor
                  </button>
                )}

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

      {/* Notice Popup: Before you edit */}
      {noticePopupOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
          <div className="bg-card border border-fg/[0.12] p-6 rounded-2xl max-w-md w-full shadow-2xl space-y-5 text-on-surface">
            <div className="flex items-center justify-between pb-3 border-b border-fg/[0.08]">
              <h3 className="font-extrabold text-lg text-fg">Before you edit</h3>
              <button
                type="button"
                onClick={() => setNoticePopupOpen(false)}
                className="text-on-surface-variant hover:text-fg transition-colors p-1 rounded-lg"
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>
            <p className="text-sm text-muted leading-relaxed">
              {mentorApplicationStatus === "approved"
                ? "You can update your achievements, photo, bio and other details. Your college, ID proof and LinkedIn are locked because they were verified. Please do not try to change them. If something there is wrong, contact support."
                : "You can update any detail of your application until it is reviewed."}
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => {
                  setNoticePopupOpen(false);
                  setActiveTab("become-mentor");
                }}
                className="w-full brand-gradient-bg py-2.5 px-6 rounded-xl font-bold text-sm text-on-fg hover:scale-[1.02] active:scale-[0.98] transition-all shadow-md shadow-primary/20"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}

    </>
  );
};

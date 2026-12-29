import { lazy, Suspense, useState, useEffect } from "react";
import { Navbar } from "./components/Navbar";
import { Footer } from "./components/Footer";
import { MentorGenieChat } from "./components/MentorGenieChat";
import { Home } from "./pages/Home";
import { FindMentor } from "./pages/FindMentor";
import { BecomeMentor } from "./pages/BecomeMentor";
import { MentorProfile } from "./pages/MentorProfile";
import { Auth } from "./pages/Auth";
import { Dashboard } from "./pages/Dashboard";
import { Chat } from "./pages/Chat";
import { Terms } from "./pages/Terms";
import { FAQ } from "./pages/FAQ";
import { SpeakerProfile } from "./pages/SpeakerProfile";
import { Sessions } from "./pages/Sessions";
import { Polls } from "./pages/Polls";
import { ResourceLibrary } from "./pages/ResourceLibrary";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { supabase } from "./supabase";
import { clearPersonalData } from "./lib/personalData";
import "./App.css";

// Only downloaded by the people who can use them
const Admin = lazy(() => import("./pages/Admin").then((m) => ({ default: m.Admin })));
const MentorHub = lazy(() => import("./pages/MentorHub").then((m) => ({ default: m.MentorHub })));

type Session = Awaited<ReturnType<typeof supabase.auth.getSession>>["data"]["session"];

const PAGES = ["find-mentor", "become-mentor", "terms", "faq", "dashboard", "mentor", "sessions", "polls", "resources", "admin", "mentor-profile", "speaker-profile", "chat"];

function App() {
  const [activeTab, setActiveTab] = useState(() => {
    const hash = window.location.hash.replace(/^#\/?/, "");
    if (hash) return hash;
    return localStorage.getItem("active_tab") || "home";
  });
  const [darkMode, setDarkMode] = useState(() => document.documentElement.classList.contains("dark"));
  const [session, setSession] = useState<Session | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  // Whose rights were looked up last, so that a new sign-in never sees an old answer
  const [checked, setChecked] = useState<{ userId?: string; admin: boolean }>({ admin: false });
  const isAdmin = checked.admin && checked.userId === session?.user.id;
  const adminKnown = checked.userId === session?.user.id;
  const [genieKey, setGenieKey] = useState(0);

  // Sync activeTab changes to localStorage and hash
  const handleSetActiveTab = (tab: string) => {
    setActiveTab(tab);
    localStorage.setItem("active_tab", tab);
    if (window.location.hash !== `#${tab}`) {
      window.location.hash = tab;
    }
  };

  // Synchronize hash changes with activeTab state
  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash.replace(/^#\/?/, "");
      if (hash && hash !== activeTab) {
        setActiveTab(hash);
        localStorage.setItem("active_tab", hash);
      }
    };
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, [activeTab]);

  // public/theme.js applies the saved choice on the next visit
  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
    try {
      localStorage.setItem("theme", darkMode ? "dark" : "light");
    } catch {
      // Storage is blocked: the choice lasts until the page is closed
    }
  }, [darkMode]);

  // Reset window scroll on page change, so a new route opens at the top
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [activeTab]);

  const checkAdminStatus = async (userId?: string) => {
    if (!userId) {
      setChecked({ admin: false });
      return;
    }
    try {
      const { data, error } = await supabase
        .from("admins")
        .select("user_id")
        .eq("user_id", userId)
        .maybeSingle();

      if (error) throw error;
      setChecked({ userId, admin: !!data });
    } catch {
      // A lost connection must not throw an admin out of a half-filled form
      setChecked((prev) => ({ userId, admin: prev.userId === userId && prev.admin }));
    }
  };

  // Auth guard — session state drives everything
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setSessionLoading(false);
      checkAdminStatus(session?.user?.id);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (event, session) => {
      setSession(session);
      setSessionLoading(false);
      checkAdminStatus(session?.user?.id);
      if (event === "SIGNED_OUT") {
        clearPersonalData();
        setGenieKey((k) => k + 1); // its messages are also in memory
      }

      // Post-login redirect on explicit sign-in event only (do not disrupt reloaded/resumed tabs on INITIAL_SESSION)
      if (event === "SIGNED_IN" && session?.user) {
        // If the user was redirected here from a public page action, send them back
        const returnHash = localStorage.getItem("auth_return_hash");
        if (returnHash) {
          localStorage.removeItem("auth_return_hash");
          const tab = returnHash.replace(/^#\/?/, "");
          if (tab) {
            handleSetActiveTab(tab);
            return;
          }
        }

        const { data: mentors } = await supabase
          .from("mentors")
          .select("application_status")
          .eq("user_id", session.user.id);

        const mentor = mentors?.find(m => m.application_status === "approved") || mentors?.[0] || null;

        if (mentor && mentor.application_status !== "approved") {
          // In-progress mentor application → resume
          handleSetActiveTab("become-mentor");
        }
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  // Visitors who choose something that needs an account come back to it after signing in.
  const needsAccount = ["become-mentor", "dashboard", "mentor", "admin"].includes(activeTab);
  useEffect(() => {
    if (!sessionLoading && !session && needsAccount) localStorage.setItem("auth_return_hash", `#${activeTab}`);
  }, [activeTab, session, sessionLoading, needsAccount]);

  // The admin side does not exist for anybody else. The database refuses them as well.
  const notForYou = activeTab === "admin" && !!session && adminKnown && !isAdmin;
  useEffect(() => {
    if (notForYou) handleSetActiveTab("home");
  }, [notForYou]);

  // Addresses that match nothing fall back to the landing page
  const isHome = !PAGES.includes(activeTab.split("/")[0]);

  const loadingPage = (
    <div className="flex min-h-[60vh] items-center justify-center" role="status" aria-label="Loading">
      <div className="h-10 w-10 animate-spin rounded-full border-2 border-primary border-t-transparent" />
    </div>
  );

  const renderActivePage = () => {
    switch (activeTab) {
      case "home":
        return <Home setActiveTab={handleSetActiveTab} />;
      case "find-mentor":
        return <FindMentor setActiveTab={handleSetActiveTab} />;
      case "become-mentor":
        return <BecomeMentor />;
      case "terms":
        return <Terms setActiveTab={handleSetActiveTab} />;
      case "faq":
        return <FAQ setActiveTab={handleSetActiveTab} />;
      case "dashboard":
        return <Dashboard setActiveTab={handleSetActiveTab} />;
      case "sessions":
        return <Sessions setActiveTab={handleSetActiveTab} />;
      case "polls":
        return <Polls setActiveTab={handleSetActiveTab} />;
      case "resources":
        return <ResourceLibrary setActiveTab={handleSetActiveTab} />;
      case "admin":
        return isAdmin ? <Admin setActiveTab={handleSetActiveTab} isAdmin={isAdmin} /> : loadingPage;
      case "mentor":
        return <MentorHub setActiveTab={handleSetActiveTab} />;
      default:
        if (activeTab.startsWith("mentor-profile/")) {
          const id = activeTab.split("mentor-profile/")[1];
          return <MentorProfile id={id} setActiveTab={handleSetActiveTab} />;
        }
        if (activeTab.startsWith("speaker-profile/")) {
          const id = activeTab.split("speaker-profile/")[1];
          return <SpeakerProfile id={id} setActiveTab={handleSetActiveTab} />;
        }
        if (activeTab.startsWith("chat/")) {
          const id = activeTab.split("chat/")[1];
          return <Chat id={id} setActiveTab={handleSetActiveTab} />;
        }
        return <Home setActiveTab={handleSetActiveTab} />;
    }
  };

  // While checking session — blank screen to avoid flash
  if (sessionLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="w-10 h-10 rounded-full border-2 border-primary border-t-transparent animate-spin" />
      </div>
    );
  }

  // Public routes accessible without session (view-only)
  const isPublicRoute =
    activeTab === "home" ||
    activeTab === "sessions" ||
    activeTab === "polls" ||
    activeTab === "terms" ||
    activeTab === "faq" ||
    activeTab === "resources" ||
    activeTab === "find-mentor" ||
    activeTab.startsWith("mentor-profile/") ||
    activeTab.startsWith("speaker-profile/");

  // The landing page runs edge to edge and brings its own footer; every other page keeps a centred column
  const pageWidth = isHome ? "flex-1 w-full" : "flex-1 w-full max-w-7xl mx-auto px-0";

  // Messages, meeting links, contact details and long reading stay copyable
  const copyable = ["admin", "dashboard", "mentor", "terms", "faq"].includes(activeTab) || /^(chat|mentor-profile|speaker-profile)\//.test(activeTab);
  const pageClass = `${pageWidth} ${copyable ? "select-text" : ""}`;

  // No session → if viewing a public route, render public shell; otherwise full-screen auth
  if (!session) {
    if (isPublicRoute) {
      return (
        <div className="min-h-screen bg-background text-on-surface flex flex-col font-sans transition-colors duration-300">
          <Navbar
            activeTab={activeTab}
            setActiveTab={handleSetActiveTab}
            darkMode={darkMode}
            setDarkMode={setDarkMode}
            isAdmin={isAdmin}
          />
          <div className={pageClass}>
            <ErrorBoundary key={activeTab}><Suspense fallback={loadingPage}>{renderActivePage()}</Suspense></ErrorBoundary>
          </div>
          {!isHome && <Footer setActiveTab={handleSetActiveTab} />}
        </div>
      );
    }

    return (
      <div className="min-h-screen bg-background text-on-surface font-sans transition-colors duration-300">
        <Auth
          setActiveTab={handleSetActiveTab}
          reason={activeTab === "become-mentor" ? "Create an account or sign in to apply as a mentor." : undefined}
        />
      </div>
    );
  }

  // Authenticated → normal app shell
  return (
    <div className="min-h-screen bg-background text-on-surface flex flex-col font-sans transition-colors duration-300">
      {/* Navigation Header */}
      <Navbar
        activeTab={activeTab}
        setActiveTab={handleSetActiveTab}
        darkMode={darkMode}
        setDarkMode={setDarkMode}
        isAdmin={isAdmin}
      />

      {/* Main Page Layout Wrapper */}
      <div className={pageClass}>
        <ErrorBoundary key={activeTab}><Suspense fallback={loadingPage}>{renderActivePage()}</Suspense></ErrorBoundary>
      </div>

      {/* Footer layout */}
      {!isHome && <Footer setActiveTab={handleSetActiveTab} />}

      {/* AI Assistant Chatbot */}
      <ErrorBoundary quiet key={genieKey}>
        <MentorGenieChat setActiveTab={handleSetActiveTab} />
      </ErrorBoundary>
    </div>
  );
}

export default App;

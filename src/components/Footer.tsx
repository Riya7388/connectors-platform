import React, { useState, useEffect } from "react";
import { Mail, Copy, Check, ExternalLink, X } from "lucide-react";
import { SUPPORT_EMAIL } from "../lib/legal";

interface FooterProps {
  setActiveTab: (tab: string) => void;
  /** Adds the closing invitation above the links, for the landing page */
  callToAction?: boolean;
}

const FEEDBACK_FORM = "https://docs.google.com/forms/d/e/1FAIpQLSdBPsSL8NW7jvUWrzpD9-BSDsOLNjLKucc9Z5fTUDmUbkl6oA/viewform";

export const Footer: React.FC<FooterProps> = ({ setActiveTab, callToAction = false }) => {
  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  // Close on Escape key
  useEffect(() => {
    if (!contactModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setContactModalOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [contactModalOpen]);

  const handleCopyEmail = async () => {
    try {
      await navigator.clipboard.writeText(SUPPORT_EMAIL);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error("Failed to copy email: ", err);
    }
  };

  return (
    <>
      <footer className="w-full bg-white text-ink">
        {callToAction && (
          <div className="px-4 pt-20 sm:px-8 lg:pt-24">
            <p className="label">Been through it already?</p>
            <h2 className="display-2 mt-7 max-w-5xl">Someone is standing where you stood. Show them the way.</h2>
            <button onClick={() => setActiveTab("become-mentor")} className="btn-square mt-7 bg-ink text-white hover:bg-ink/80">
              Become a mentor
            </button>
          </div>
        )}
        <div className={`px-4 pb-8 sm:px-8 ${callToAction ? "pt-16 lg:pt-20" : "pt-8"}`}>
          <div className={`flex flex-col justify-between gap-5 text-sm lg:flex-row lg:items-center ${callToAction ? "border-t border-[#e8e8e8] pt-7" : ""}`}>
            <p className="text-ink/70">© 2026 Connectors. Built for students chasing their next big goal.</p>
            <ul className="flex flex-wrap gap-x-6 gap-y-3 font-medium">
              {[["Find mentors", "find-mentor"], ["Become a mentor", "become-mentor"], ["FAQ", "faq"], ["Terms", "terms"]].map(([label, tab]) => (
                <li key={tab}>
                  <button onClick={() => setActiveTab(tab)} className="underline-offset-4 hover:underline">{label}</button>
                </li>
              ))}
              <li>
                <a href={FEEDBACK_FORM} target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:underline">Share feedback</a>
              </li>
              <li>
                <button type="button" onClick={() => setContactModalOpen(true)} className="underline-offset-4 hover:underline">Contact us</button>
              </li>
            </ul>
          </div>
        </div>
      </footer>

      {/* Contact us modal */}
      {contactModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in"
          onClick={(e) => {
            if (e.target === e.currentTarget) setContactModalOpen(false);
          }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="contact-modal-title"
        >
          <div className="glass-card w-full max-w-md p-6 sm:p-7 rounded-3xl border border-white/15 bg-surface-container-low/95 shadow-2xl relative overflow-hidden">

            {/* Modal Header */}
            <div className="flex items-center justify-between mb-4 relative z-10">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-primary/10 text-primary">
                  <Mail size={20} />
                </div>
                <h3 id="contact-modal-title" className="text-xl font-bold text-on-surface">
                  Contact us
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setContactModalOpen(false)}
                className="p-1.5 rounded-full text-on-surface-variant hover:text-on-surface hover:bg-white/10 transition-colors"
                aria-label="Close modal"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="relative z-10 space-y-4">
              <p className="text-sm text-on-surface-variant leading-relaxed">
                Have a question, a concern, or want to report something? Write to us:
              </p>

              {/* Email Address Display */}
              <div className="flex items-center justify-between p-3.5 rounded-xl bg-surface-container-lowest border border-white/10 text-on-surface text-sm font-medium">
                <span className="truncate mr-2 font-mono text-xs sm:text-sm text-primary">
                  {SUPPORT_EMAIL}
                </span>
                <span className="text-xs text-on-surface-variant/60 flex-shrink-0">
                  Official Support
                </span>
              </div>

              {/* Action Buttons */}
              <div className="space-y-2.5 pt-2">
                {/* 1. Send email */}
                <a
                  href={`mailto:${SUPPORT_EMAIL}?subject=Connectors%20-%20Question`}
                  className="w-full kinetic-gradient text-ink font-semibold text-sm px-4 py-3 rounded-xl hover:scale-[1.01] active:scale-[0.99] transition-all duration-200 flex items-center justify-center gap-2 shadow-lg shadow-primary/25"
                >
                  <Mail size={16} />
                  Send email
                </a>

                {/* 2. Open in Gmail */}
                <a
                  href={`https://mail.google.com/mail/?view=cm&to=${encodeURIComponent(
                    SUPPORT_EMAIL
                  )}&su=Connectors%20-%20Question`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full border border-white/15 bg-white/5 hover:bg-white/10 hover:border-white/25 text-on-surface font-semibold text-sm px-4 py-3 rounded-xl transition-all duration-200 flex items-center justify-center gap-2"
                >
                  <ExternalLink size={16} className="text-primary" />
                  Open in Gmail
                </a>

                {/* 3. Copy email */}
                <button
                  type="button"
                  onClick={handleCopyEmail}
                  className="w-full border border-white/10 bg-transparent hover:bg-white/5 text-on-surface-variant hover:text-on-surface font-medium text-sm px-4 py-2.5 rounded-xl transition-all duration-200 flex items-center justify-center gap-2 cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check size={16} className="text-green-400" />
                      <span className="text-green-400 font-semibold">Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy size={16} />
                      <span>Copy email</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

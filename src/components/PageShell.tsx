import React from "react";

interface PageShellProps {
  title: React.ReactNode;
  intro?: React.ReactNode;
  /** Anything that belongs under the introduction, such as tabs or a search field */
  extra?: React.ReactNode;
  children: React.ReactNode;
}

/** Soft light behind the content, a centred heading, then the page. */
export const PageShell: React.FC<PageShellProps> = ({ title, intro, extra, children }) => (
  <main className="relative min-h-[calc(100vh-69px)] overflow-x-clip px-4 pb-24 pt-14 sm:px-6 sm:pt-20">
    <PageGlow />
    <div className="relative mx-auto max-w-6xl">
      <header className="mx-auto mb-10 max-w-2xl text-center sm:mb-12">
        <h1 className="text-balance text-3xl font-extrabold tracking-tight text-fg sm:text-4xl">{title}</h1>
        {intro && <p className="mx-auto mt-3 max-w-xl text-pretty text-sm leading-relaxed text-muted sm:text-base">{intro}</p>}
        {extra && <div className="mt-7 flex justify-center">{extra}</div>}
      </header>
      {children}
    </div>
  </main>
);

export const PageGlow: React.FC = () => (
  <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
    <div className="absolute left-1/4 top-0 h-[500px] w-[500px] rounded-full bg-fg/[0.06] blur-[120px] dark:bg-fg/10" />
    <div className="absolute right-1/4 top-[420px] h-[400px] w-[400px] rounded-full bg-raised/30 blur-[100px]" />
  </div>
);

interface PanelProps extends React.HTMLAttributes<HTMLElement> {
  as?: "div" | "section" | "article";
}

/** The glass card, lit from two corners. The light has its own layer so menus can open past the edge. */
export const Panel: React.FC<PanelProps> = ({ as: Tag = "div", className = "p-6 sm:p-8", children, ...rest }) => (
  <Tag {...rest} className={`glass-panel relative ${className}`}>
    {children}
    <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 !m-0 overflow-hidden rounded-[inherit]">
      <span className="absolute -right-16 -top-16 h-36 w-36 rounded-full bg-fg/[0.05] dark:bg-fg/15 blur-2xl" />
      <span className="absolute -bottom-16 -left-16 h-36 w-36 rounded-full bg-raised/40 blur-2xl" />
    </span>
  </Tag>
);

interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  text: string;
  children?: React.ReactNode;
}

export const EmptyState: React.FC<EmptyStateProps> = ({ icon, title, text, children }) => (
  <Panel className="mx-auto max-w-md p-8 text-center sm:p-10">
    <div className="relative">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-fg/10 bg-fg/5 text-fg">{icon}</div>
      <h2 className="mt-5 text-xl font-extrabold tracking-tight text-fg">{title}</h2>
      <p className="mt-2 text-sm leading-relaxed text-muted">{text}</p>
      {children && <div className="mt-6">{children}</div>}
    </div>
  </Panel>
);

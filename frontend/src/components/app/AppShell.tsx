import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { TrendingUp } from 'lucide-react';

interface AppShellProps {
  nav?: ReactNode;
  children: ReactNode;
}

export function AppShell({ nav, children }: AppShellProps) {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="sticky top-0 z-40 h-14 border-b bg-surface/95 backdrop-blur supports-[backdrop-filter]:bg-surface/80">
        <div className="mx-auto flex h-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link
            to="/"
            className="flex items-center gap-2 rounded-md text-[15px] font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <TrendingUp className="h-5 w-5 text-primary" aria-hidden="true" />
            Portfolio Navigator
          </Link>
          {nav && <nav className="flex items-center gap-1">{nav}</nav>}
        </div>
      </header>
      <main className="flex-1">{children}</main>
    </div>
  );
}

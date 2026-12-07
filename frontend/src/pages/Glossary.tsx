import { useState, useMemo } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, BookOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FINANCE_GLOSSARY } from "@/lib/finance-glossary";
import { AppShell } from "@/components/app/AppShell";

const entries = Object.entries(FINANCE_GLOSSARY).sort(([, a], [, b]) =>
  a.title.localeCompare(b.title),
);

const letterOf = (title: string) => {
  const c = title.trim().charAt(0).toUpperCase();
  return /[A-Z]/.test(c) ? c : "#";
};

export default function Glossary() {
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    if (!search.trim()) return entries;
    const q = search.trim().toLowerCase();
    return entries.filter(
      ([, v]) =>
        v.title.toLowerCase().includes(q) ||
        v.description.toLowerCase().includes(q)
    );
  }, [search]);

  const groups = useMemo(() => {
    const m = new Map<string, typeof entries>();
    for (const e of filtered) {
      const l = letterOf(e[1].title);
      m.set(l, [...(m.get(l) ?? []), e]);
    }
    return [...m.entries()];
  }, [filtered]);

  return (
    <AppShell>
      <div className="max-w-2xl mx-auto px-4 md:px-6 py-6">
        <div className="flex items-center gap-4 mb-6">
          <Button variant="ghost" size="sm" asChild>
            <Link to="/" className="flex items-center gap-2">
              <ArrowLeft className="h-4 w-4" />
              Back to wizard
            </Link>
          </Button>
        </div>
        <div className="flex items-center gap-2 mb-4">
          <BookOpen className="h-6 w-6 text-primary" />
          <h1 className="text-2xl font-bold text-foreground">
            Finance terms glossary
          </h1>
        </div>
        <p className="text-sm text-muted-foreground mb-4">
          Plain-language definitions for terms used in the portfolio wizard.
        </p>
        <Input
          type="search"
          placeholder="Search terms..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="mb-4"
          aria-label="Search glossary"
        />
        {groups.length > 1 && (
          <nav aria-label="Jump to letter" className="mb-6 flex flex-wrap gap-1">
            {groups.map(([letter]) => (
              <a
                key={letter}
                href={`#glossary-${letter}`}
                className="inline-flex h-8 min-w-8 items-center justify-center rounded-md border border-border px-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {letter}
              </a>
            ))}
          </nav>
        )}
        {filtered.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No terms match your search.
          </p>
        ) : (
          <div className="space-y-6">
            {groups.map(([letter, items]) => (
              <section key={letter} id={`glossary-${letter}`} className="scroll-mt-20">
                <h2 className="mb-2 text-sm font-semibold text-muted-foreground">{letter}</h2>
                <ul className="space-y-3">
                  {items.map(([key, { title, description }]) => (
                    <li
                      key={key}
                      className="rounded-lg border border-border bg-card p-4 shadow-sm"
                    >
                      <h3 className="font-semibold text-foreground mb-1">{title}</h3>
                      <p className="text-sm text-muted-foreground leading-relaxed">{description}</p>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}

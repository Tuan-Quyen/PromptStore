import { useState } from "react";
import { Link } from "react-router";
import { CORE_SLUG, type Dictionary } from "@shared/dictionary";
import { Icon } from "@/components/Icon";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { groupDomains, keywordCount } from "./model";

/**
 * Left pane: domains by group; Core technical first in Technical, tinted. The open domain is `aria-current`.
 * Small screens: only the open domain's group shows; the others sit under an "All domains" disclosure.
 */
export function DomainList({
  dict,
  current,
}: {
  dict: Dictionary;
  current: string | null;
}) {
  const [showAll, setShowAll] = useState(false);
  const groups = groupDomains(dict);
  const openGroup =
    groups.find((g) => g.domains.some((d) => d.slug === current))?.name ??
    groups[0]?.name;
  return (
    <nav aria-label="Domains" className="flex flex-col gap-4">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="self-start md:hidden"
        aria-expanded={showAll}
        aria-controls="all-domains"
        onClick={() => setShowAll((v) => !v)}
      >
        All domains
        <Icon
          name={showAll ? "chevron-up" : "chevron-down"}
          aria-hidden="true"
        />
      </Button>
      <div id="all-domains" className="contents">
        {groups.map((g) => (
          <div
            key={g.name}
            className={cn(
              "flex flex-col gap-1",
              g.name !== openGroup && !showAll && "hidden md:flex",
            )}
          >
            <h2 className="px-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              {g.name}
            </h2>
            <ul className="flex flex-col gap-0.5">
              {g.domains.map((d) => (
                <li key={d.slug}>
                  <Link
                    to={`/dictionary?domain=${d.slug}`}
                    replace
                    aria-current={current === d.slug ? "page" : undefined}
                    className={cn(
                      "flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:bg-accent aria-[current=page]:font-medium",
                      d.slug === CORE_SLUG && "bg-secondary/60",
                    )}
                  >
                    <span className="min-w-0">
                      <span className="block truncate">{d.name}</span>
                      {d.slug === CORE_SLUG && (
                        <span className="block truncate text-xs font-normal text-muted-foreground">
                          Shared by every technical domain
                        </span>
                      )}
                    </span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {keywordCount(d)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );
}

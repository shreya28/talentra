"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { Bell, CheckCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, EmptyState, Skeleton } from "@/components/ui/surface";
import { api } from "@/lib/api/client";
import { cn } from "@/lib/utils";

type Item = { id: string; type: string; title: string; body: string; link: string | null; readAt: string | null; createdAt: string };
type Page = { data: Item[]; meta: { nextCursor: string | null } };

async function fetchPage(filter: string, cursor?: string): Promise<Page> {
  const params = new URLSearchParams({ filter, limit: "20", ...(cursor ? { cursor } : {}) });
  const res = await fetch(`/api/notifications?${params}`, { credentials: "same-origin" });
  if (!res.ok) throw new Error("Failed to load notifications");
  return res.json();
}

export function NotificationCenter() {
  const router = useRouter();
  const qc = useQueryClient();
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const query = useInfiniteQuery({
    queryKey: ["notifications", filter],
    queryFn: ({ pageParam }) => fetchPage(filter, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.meta.nextCursor ?? undefined,
  });
  const mark = useMutation({
    mutationFn: (body: { ids: string[] } | { all: true }) => api<{ updated: number }>("/api/notifications", { method: "PATCH", body }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["notifications"] });
      router.refresh(); // updates the unread badge in the header
    },
    onError: () => toast.error("Could not update notifications"),
  });

  const items = query.data?.pages.flatMap((p) => p.data) ?? [];

  return (
    <Card>
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
        <div role="tablist" aria-label="Filter notifications" className="flex gap-1">
          {(["all", "unread"] as const).map((f) => (
            <button
              key={f}
              role="tab"
              aria-selected={filter === f}
              onClick={() => setFilter(f)}
              className={cn("rounded-md px-2.5 py-1 text-[13px] font-medium capitalize", filter === f ? "bg-ink-100 text-fg" : "text-fg-muted hover:text-fg")}
            >
              {f}
            </button>
          ))}
        </div>
        <Button variant="ghost" size="sm" onClick={() => mark.mutate({ all: true })} loading={mark.isPending}>
          <CheckCheck /> Mark all read
        </Button>
      </div>

      {query.isPending ? (
        <div className="space-y-3 p-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-14" />)}</div>
      ) : query.isError ? (
        <EmptyState title="Couldn't load notifications" description="Check your connection and try again." action={<Button size="sm" variant="secondary" onClick={() => query.refetch()}>Retry</Button>} />
      ) : items.length === 0 ? (
        <EmptyState icon={<Bell />} title={filter === "unread" ? "You're all caught up" : "No notifications yet"} description="We'll let you know when something needs your attention." />
      ) : (
        <ul className="divide-y divide-line">
          {items.map((n) => {
            const content = (
              <>
                <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.readAt ? "bg-transparent" : "bg-brand-600")} aria-label={n.readAt ? undefined : "Unread"} />
                <div className="min-w-0 flex-1">
                  <p className={cn("text-sm", n.readAt ? "text-ink-700" : "font-medium text-fg")}>{n.title}</p>
                  <p className="mt-0.5 text-[13px] text-fg-muted">{n.body}</p>
                </div>
                <time className="shrink-0 text-xs text-fg-subtle" dateTime={n.createdAt}>
                  {formatDistanceToNow(new Date(n.createdAt), { addSuffix: true })}
                </time>
              </>
            );
            const cls = "flex items-start gap-3 px-4 py-3.5 transition-colors hover:bg-ink-50";
            const onOpen = () => !n.readAt && mark.mutate({ ids: [n.id] });
            return (
              <li key={n.id}>
                {n.link ? (
                  <Link href={n.link} className={cls} onClick={onOpen}>{content}</Link>
                ) : (
                  <button className={cn(cls, "w-full text-left")} onClick={onOpen}>{content}</button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {query.hasNextPage && (
        <div className="border-t border-line p-3 text-center">
          <Button variant="secondary" size="sm" onClick={() => query.fetchNextPage()} loading={query.isFetchingNextPage}>Load more</Button>
        </div>
      )}
    </Card>
  );
}

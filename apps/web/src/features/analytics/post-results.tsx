"use client";

import type { PostResult } from "@acc/contracts";
import { ExternalLink } from "lucide-react";
import { Async, Card, CardHeader, EmptyState } from "@/components/ui";
import { useQuery } from "@/hooks/use-query";
import { formatDateTime, num, relative } from "@/lib/format";

const SLOT = { "1h": "After 1 hour", "24h": "After 1 day", "7d": "After 1 week" } as const;

function Slots({ post }: { post: PostResult }) {
  if (post.slots.length === 0) {
    return (
      <p className="text-xs text-subtle">
        Results are read from X about an hour after posting, again after a day and a week.
      </p>
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[420px] text-left text-xs">
        <thead>
          <tr className="text-subtle">
            <th scope="col" className="py-1 pr-3 font-medium">
              When
            </th>
            <th scope="col" className="px-2 py-1 text-right font-medium">
              Views
            </th>
            <th scope="col" className="px-2 py-1 text-right font-medium">
              Likes
            </th>
            <th scope="col" className="px-2 py-1 text-right font-medium">
              Reposts
            </th>
            <th scope="col" className="px-2 py-1 text-right font-medium">
              Replies
            </th>
          </tr>
        </thead>
        <tbody className="font-mono tabular-nums">
          {post.slots.map((s) => (
            <tr key={s.slot} className="border-t border-line">
              <th scope="row" className="py-1.5 pr-3 font-sans font-normal text-muted">
                {SLOT[s.slot]}
              </th>
              {s.error ? (
                <td colSpan={4} className="px-2 py-1.5 font-sans text-subtle">
                  {s.error}
                </td>
              ) : (
                <>
                  <td className="px-2 py-1.5 text-right">{num(s.impressions ?? 0)}</td>
                  <td className="px-2 py-1.5 text-right">{num(s.likes ?? 0)}</td>
                  <td className="px-2 py-1.5 text-right">
                    {num((s.reposts ?? 0) + (s.quotes ?? 0))}
                  </td>
                  <td className="px-2 py-1.5 text-right">{num(s.replies ?? 0)}</td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** What X reported about each published post. */
export function PostResults() {
  const q = useQuery((r) => r.analytics.posts(), []);
  return (
    <Card aria-labelledby="results-h">
      <CardHeader id="results-h" title="Post results" />
      <Async
        query={q}
        rows={3}
        empty={
          q.data?.length === 0 ? (
            <EmptyState
              title="No posts yet"
              description="Once a post goes out, its views, likes and reposts appear here."
            />
          ) : undefined
        }
      >
        <ul className="divide-y divide-line">
          {q.data?.map((p) => (
            <li key={p.draftId} className="space-y-2 p-4">
              <p className="whitespace-pre-wrap break-words text-sm">{p.text}</p>
              <p className="flex flex-wrap items-center gap-x-3 text-xs text-subtle">
                {p.publishedAt && (
                  <time dateTime={p.publishedAt} title={formatDateTime(p.publishedAt)}>
                    Posted {relative(p.publishedAt)}
                  </time>
                )}
                {p.url && (
                  <a
                    href={p.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="inline-flex items-center gap-1 text-accent hover:underline"
                  >
                    View on X <ExternalLink aria-hidden className="size-3" />
                  </a>
                )}
              </p>
              <Slots post={p} />
            </li>
          ))}
        </ul>
      </Async>
    </Card>
  );
}

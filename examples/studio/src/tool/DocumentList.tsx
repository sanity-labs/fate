import { Box, Card, Flex, Spinner, Stack, Text } from "@sanity/ui";
import { useEffect, useRef } from "react";
import { useLiveListView, useLiveView, useRequest, type ViewRef } from "react-fate";
import { AuthorConnectionView, AuthorRowView, PostConnectionView, PostRowView } from "./views.ts";

type ListProps = {
  onSelect: (id: string) => void;
  selectedId: string | null;
};

/**
 * Live document lists: `useRequest` + `useLiveListView` keep membership in
 * sync through the transport's `client.listen` connection events, every row
 * is itself live through `useLiveView`, and an IntersectionObserver sentinel
 * drives auto load-more pagination through `loadNext`.
 */
export function PostList({ onSelect, selectedId }: ListProps) {
  const { posts } = useRequest({ posts: { list: PostConnectionView } });
  const [items, loadNext] = useLiveListView(PostConnectionView, posts);

  return (
    <Stack padding={2} space={1}>
      {items?.map(({ node }) => (
        <PostRow key={node.id} onSelect={onSelect} postRef={node} selectedId={selectedId} />
      ))}
      <LoadMoreSentinel count={items?.length ?? 0} loadNext={loadNext} />
    </Stack>
  );
}

export function AuthorList({ onSelect, selectedId }: ListProps) {
  const { authors } = useRequest({ authors: { list: AuthorConnectionView } });
  const [items, loadNext] = useLiveListView(AuthorConnectionView, authors);

  return (
    <Stack padding={2} space={1}>
      {items?.map(({ node }) => (
        <AuthorRow key={node.id} authorRef={node} onSelect={onSelect} selectedId={selectedId} />
      ))}
      <LoadMoreSentinel count={items?.length ?? 0} loadNext={loadNext} />
    </Stack>
  );
}

function PostRow({
  onSelect,
  postRef,
  selectedId,
}: {
  onSelect: (id: string) => void;
  postRef: ViewRef<"post">;
  selectedId: string | null;
}) {
  // Every visible row is live: remote edits stream in through the shared
  // listener and only re-render rows whose selected fields changed.
  const post = useLiveView(PostRowView, postRef);
  const selected = post._id === selectedId;

  return (
    <Card
      as="button"
      onClick={() => onSelect(post._id)}
      padding={3}
      radius={2}
      tone={selected ? "primary" : "default"}
    >
      <Stack space={2}>
        <Text size={1} textOverflow="ellipsis" weight="semibold">
          {post.title || "Untitled"}
        </Text>
        <Text muted size={1} textOverflow="ellipsis">
          {post.author?.name ?? "No author"} · {formatDate(post.publishedAt ?? post._createdAt)}
        </Text>
      </Stack>
    </Card>
  );
}

function AuthorRow({
  authorRef,
  onSelect,
  selectedId,
}: {
  authorRef: ViewRef<"author">;
  onSelect: (id: string) => void;
  selectedId: string | null;
}) {
  const author = useLiveView(AuthorRowView, authorRef);
  const selected = author._id === selectedId;

  return (
    <Card
      as="button"
      onClick={() => onSelect(author._id)}
      padding={3}
      radius={2}
      tone={selected ? "primary" : "default"}
    >
      <Stack space={2}>
        <Text size={1} textOverflow="ellipsis" weight="semibold">
          {author.name || "Unnamed"}
        </Text>
        <Text muted size={1} textOverflow="ellipsis">
          {author.bio || "No bio"}
        </Text>
      </Stack>
    </Card>
  );
}

/**
 * Fires `loadNext` when scrolled into view. `loadNext` is `null` once the
 * list is exhausted; its identity changes per page, re-arming the observer.
 */
function LoadMoreSentinel({
  count,
  loadNext,
}: {
  count: number;
  loadNext: (() => Promise<unknown>) | null;
}) {
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const element = sentinelRef.current;
    if (!element || !loadNext) {
      return;
    }

    let fired = false;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!fired && entries.some((entry) => entry.isIntersecting)) {
          fired = true;
          void loadNext();
        }
      },
      { rootMargin: "300px" },
    );

    observer.observe(element);
    return () => observer.disconnect();
  }, [loadNext]);

  if (!loadNext) {
    return (
      <Box padding={3}>
        <Text align="center" muted size={1}>
          {count === 0 ? "No documents yet" : `All ${count} documents loaded`}
        </Text>
      </Box>
    );
  }

  return (
    <div ref={sentinelRef}>
      <Flex justify="center" padding={3}>
        <Spinner muted />
      </Flex>
    </div>
  );
}

const dateFormat = new Intl.DateTimeFormat("en-US", {
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  month: "short",
});

function formatDate(value: string | undefined): string {
  if (!value) {
    return "–";
  }
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? value : dateFormat.format(parsed);
}

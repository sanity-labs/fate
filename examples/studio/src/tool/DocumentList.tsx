import { Box, Card, Flex, Spinner, Stack, Text } from "@sanity/ui";
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { useFateClient, useLiveListView, useLiveView, useRequest, type ViewRef } from "react-fate";
import {
  AuthorConnectionView,
  AuthorEditView,
  AuthorPickerConnectionView,
  AuthorRowView,
  PostConnectionView,
  PostEditView,
  PostRowView,
} from "./views.ts";

type ListProps = {
  onSelect: (id: string) => void;
  selectedId: string | null;
};

/**
 * Arrow-key navigation between rows: focusing the next row selects it and the
 * browser scrolls it into view, which in turn drives the auto load-more
 * sentinel at the bottom of the list.
 */
function navigateRows(event: KeyboardEvent<HTMLDivElement>) {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
    return;
  }

  const current = (event.target as HTMLElement).closest("button[data-list-index]");
  if (!current) {
    return;
  }

  const index = Number(current.getAttribute("data-list-index"));
  const nextIndex = index + (event.key === "ArrowDown" ? 1 : -1);
  const next = event.currentTarget.querySelector<HTMLButtonElement>(
    `button[data-list-index="${nextIndex}"]`,
  );
  if (next) {
    event.preventDefault();
    next.focus();
    next.click();
  }
}

function ListStack({ children }: { children: ReactNode }) {
  return (
    <Stack onKeyDown={navigateRows} padding={2} space={1}>
      {children}
    </Stack>
  );
}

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
    <ListStack>
      {items?.map(({ node }, index) => (
        <PostRow
          index={index}
          key={node.id}
          onSelect={onSelect}
          post={node}
          selectedId={selectedId}
        />
      ))}
      <LoadMoreSentinel count={items?.length ?? 0} loadNext={loadNext} />
    </ListStack>
  );
}

export function AuthorList({ onSelect, selectedId }: ListProps) {
  const { authors } = useRequest({ authors: { list: AuthorConnectionView } });
  const [items, loadNext] = useLiveListView(AuthorConnectionView, authors);

  return (
    <ListStack>
      {items?.map(({ node }, index) => (
        <AuthorRow
          author={node}
          index={index}
          key={node.id}
          onSelect={onSelect}
          selectedId={selectedId}
        />
      ))}
      <LoadMoreSentinel count={items?.length ?? 0} loadNext={loadNext} />
    </ListStack>
  );
}

function PostRow({
  index,
  onSelect,
  post: postRef,
  selectedId,
}: {
  index: number;
  onSelect: (id: string) => void;
  post: ViewRef<"post">;
  selectedId: string | null;
}) {
  const fate = useFateClient();
  // Every visible row is live: remote edits stream in through the shared
  // listener and only re-render rows whose selected fields changed.
  const post = useLiveView(PostRowView, postRef);
  const selected = post._id === selectedId;

  // Prefetch on hover/focus: fire the exact request the editor will make so
  // its `useRequest` resolves from the request cache and the pane opens
  // without suspending. fate dedupes by request identity, so repeat hovers
  // are no-ops; failures are dropped and the click fetches normally.
  const prefetch = () => {
    void fate.request({ post: { id: post._id, view: PostEditView } }).catch(() => {});
    void fate.request({ authors: { list: AuthorPickerConnectionView } }).catch(() => {});
  };

  return (
    <Card
      as="button"
      data-list-index={index}
      onClick={() => onSelect(post._id)}
      onFocus={prefetch}
      onPointerEnter={prefetch}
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
  author: authorRef,
  index,
  onSelect,
  selectedId,
}: {
  author: ViewRef<"author">;
  index: number;
  onSelect: (id: string) => void;
  selectedId: string | null;
}) {
  const fate = useFateClient();
  const author = useLiveView(AuthorRowView, authorRef);
  const selected = author._id === selectedId;

  const prefetch = () => {
    void fate.request({ author: { id: author._id, view: AuthorEditView } }).catch(() => {});
  };

  return (
    <Card
      as="button"
      data-list-index={index}
      onClick={() => onSelect(author._id)}
      onFocus={prefetch}
      onPointerEnter={prefetch}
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
 * Finds the ancestor that actually scrolls the list (scrollable overflow
 * styles AND real overflowing content) so the IntersectionObserver measures
 * against the correct clip rect. Falls back to the viewport.
 */
function getScrollParent(element: HTMLElement): HTMLElement | null {
  let node = element.parentElement;
  while (node) {
    const { overflowY } = getComputedStyle(node);
    if (
      (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") &&
      node.scrollHeight > node.clientHeight
    ) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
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
      { root: getScrollParent(element), rootMargin: "100px" },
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
      <Card as="button" onClick={() => void loadNext()} padding={3} radius={2} tone="transparent">
        <Flex align="center" gap={3} justify="center">
          <Spinner muted />
          <Text muted size={1}>
            Loading more…
          </Text>
        </Flex>
      </Card>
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

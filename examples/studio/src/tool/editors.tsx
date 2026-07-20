import { createBatchedUpdate } from "@sanity-labs/fate";
import { TrashIcon } from "@sanity/icons/Trash";
import { Badge, Box, Button, Card, Flex, Select, Stack, Text, TextInput } from "@sanity/ui";
import { startTransition, useActionState, useMemo, type ReactNode } from "react";
import {
  useFateClient,
  useListView,
  useLiveView,
  useRequest,
  useView,
  type ViewRef,
} from "react-fate";
import type { PostAttributes } from "../fate/mapping.ts";
import { FateTextArea, FateTextInput } from "./inputs.tsx";
import {
  AuthorEditView,
  AuthorPickerConnectionView,
  AuthorPickerView,
  PostEditView,
} from "./views.ts";

/** Fields the text inputs batch into shared `set` patches. */
type PostTextAttributes = Pick<PostAttributes, "body" | "slug" | "title">;
type AuthorTextAttributes = { bio?: string; name?: string };

function Field({ children, title }: { children: ReactNode; title: string }) {
  return (
    <Stack space={2}>
      <Text muted size={1} weight="semibold">
        {title}
      </Text>
      {children}
    </Stack>
  );
}

function EditorShell({
  children,
  error,
  meta,
  onDelete,
  saving,
  title,
}: {
  children: ReactNode;
  error: Error | undefined;
  meta: string;
  onDelete: () => void;
  saving: boolean;
  title: string;
}) {
  return (
    <Box padding={4}>
      <Stack space={4}>
        <Flex align="center" justify="space-between">
          <Stack space={2}>
            <Text size={2} weight="semibold">
              {title}
            </Text>
            <Text muted size={1}>
              {meta}
            </Text>
          </Stack>
          <Flex align="center" gap={2}>
            <Badge tone={saving ? "caution" : "positive"}>{saving ? "Saving…" : "Live"}</Badge>
            <Button
              icon={TrashIcon}
              mode="ghost"
              onClick={onDelete}
              text="Delete"
              tone="critical"
            />
          </Flex>
        </Flex>
        {error ? (
          <Card padding={3} radius={2} tone="critical">
            <Text size={1}>{error.message}</Text>
          </Card>
        ) : null}
        {children}
      </Stack>
    </Box>
  );
}

/**
 * Studio-style auto-save on modern React primitives: the fields render the
 * live cache value (`useLiveView`) and `<FateTextInput>` overlays the typed
 * text through `useOptimistic` while the action queue drains. Each keystroke
 * pushes its field patch into a shared batch (newest value per field wins —
 * the `@sanity/mutate` squashing idea) and dispatches one serialized `flush`
 * action; keystrokes that arrive while a commit is in flight merge into the
 * next one, so sustained typing costs one round-trip per round-trip-time
 * instead of one per keystroke. No Save button, no local draft state.
 */
export function PostEditor({ id, onDeleted }: { id: string; onDeleted: () => void }) {
  const fate = useFateClient();
  const { post: postRef } = useRequest({ post: { id, view: PostEditView } });
  const post = useLiveView(PostEditView, postRef);

  const batch = useMemo(
    () =>
      createBatchedUpdate<PostTextAttributes>((set) =>
        fate.mutations.post.update({ input: { _id: id, set }, optimistic: { _id: id, ...set } }),
      ),
    [fate, id],
  );
  const [flushState, flush, isSaving] = useActionState(() => batch.flush(), null);
  const [, updateAuthor] = useActionState(fate.actions.post.update, null);
  const [, deletePost] = useActionState(fate.actions.post.delete, null);

  const remove = () => {
    onDeleted();
    startTransition(() => {
      // Intentionally without `delete: true`: fate's synchronous cache
      // eviction can crash components that are still rendering the entity
      // (react-fate's `useView` loops on pending reads — upstream issue).
      // The row is pruned moments later by the listener's `disappear` →
      // `deleteEdge` event instead.
      void deletePost({ input: { _id: id } });
    });
  };

  return (
    <EditorShell
      error={flushState?.error}
      meta={`${post._id} · updated ${formatDateTime(post._updatedAt)}`}
      onDelete={remove}
      saving={isSaving}
      title={post.title || "Untitled"}
    >
      <Field title="Title">
        <FateTextInput
          action={(title) => {
            batch.push({ title });
            return flush();
          }}
          value={post.title ?? ""}
        />
      </Field>
      <Field title="Slug">
        <FateTextInput
          action={(current) => {
            batch.push({ slug: { _type: "slug", current } });
            return flush();
          }}
          value={post.slug?.current ?? ""}
        />
      </Field>
      <Field title="Author">
        <AuthorPicker
          onChange={(authorId) =>
            startTransition(() => {
              void updateAuthor({
                input: {
                  _id: id,
                  set: { author: authorId ? { _ref: authorId, _type: "reference" } : null },
                },
                optimistic: { _id: id, author: authorId ? { _id: authorId } : null },
              });
            })
          }
          value={post.author?._id ?? ""}
        />
      </Field>
      <Field title="Published at">
        <TextInput readOnly value={formatDateTime(post.publishedAt)} />
      </Field>
      <Field title="Body">
        <FateTextArea
          action={(body) => {
            batch.push({ body });
            return flush();
          }}
          rows={10}
          value={post.body ?? ""}
        />
      </Field>
    </EditorShell>
  );
}

export function AuthorEditor({ id, onDeleted }: { id: string; onDeleted: () => void }) {
  const fate = useFateClient();
  const { author: authorRef } = useRequest({ author: { id, view: AuthorEditView } });
  const author = useLiveView(AuthorEditView, authorRef);

  const batch = useMemo(
    () =>
      createBatchedUpdate<AuthorTextAttributes>((set) =>
        fate.mutations.author.update({ input: { _id: id, set }, optimistic: { _id: id, ...set } }),
      ),
    [fate, id],
  );
  const [flushState, flush, isSaving] = useActionState(() => batch.flush(), null);
  const [, deleteAuthor] = useActionState(fate.actions.author.delete, null);

  const remove = () => {
    onDeleted();
    startTransition(() => {
      // See PostEditor.remove: deletion is reconciled through the listener
      // instead of fate's synchronous optimistic eviction.
      void deleteAuthor({ input: { _id: id } });
    });
  };

  return (
    <EditorShell
      error={flushState?.error}
      meta={`${author._id} · updated ${formatDateTime(author._updatedAt)}`}
      onDelete={remove}
      saving={isSaving}
      title={author.name || "Unnamed"}
    >
      <Field title="Name">
        <FateTextInput
          action={(name) => {
            batch.push({ name });
            return flush();
          }}
          value={author.name ?? ""}
        />
      </Field>
      <Field title="Bio">
        <FateTextArea
          action={(bio) => {
            batch.push({ bio });
            return flush();
          }}
          rows={6}
          value={author.bio ?? ""}
        />
      </Field>
    </EditorShell>
  );
}

/**
 * Reference editing: picks an author for `post.author`. The options render
 * from the same normalized cache as everything else, so names stay current
 * here too.
 */
function AuthorPicker({
  onChange,
  value,
}: {
  onChange: (authorId: string | null) => void;
  value: string;
}) {
  const { authors } = useRequest({ authors: { list: AuthorPickerConnectionView } });
  const [items] = useListView(AuthorPickerConnectionView, authors);

  return (
    <Select onChange={(event) => onChange(event.currentTarget.value || null)} value={value}>
      <option value="">No author</option>
      {items?.map(({ node }) => (
        <AuthorOption author={node} key={node.id} />
      ))}
    </Select>
  );
}

function AuthorOption({ author: authorRef }: { author: ViewRef<"author"> }) {
  const author = useView(AuthorPickerView, authorRef);
  return <option value={author._id}>{author.name || "Unnamed"}</option>;
}

const dateTimeFormat = new Intl.DateTimeFormat("en-US", {
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  month: "short",
  second: "2-digit",
  year: "numeric",
});

function formatDateTime(value: string | undefined): string {
  if (!value) {
    return "–";
  }
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? value : dateTimeFormat.format(parsed);
}

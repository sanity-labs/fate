import { TrashIcon } from "@sanity/icons/Trash";
import { Badge, Box, Button, Card, Flex, Select, Stack, Text, TextInput } from "@sanity/ui";
import { startTransition, useActionState, type ReactNode } from "react";
import {
  useFateClient,
  useListView,
  useLiveView,
  useRequest,
  useView,
  type ViewRef,
} from "react-fate";
import { FateTextArea, FateTextInput } from "./inputs.tsx";
import {
  AuthorEditView,
  AuthorPickerConnectionView,
  AuthorPickerView,
  PostEditView,
} from "./views.ts";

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
 * live cache value (`useLiveView`), each keystroke dispatches one serialized
 * `fate.actions.post.update` with a fate `optimistic` payload (list rows and
 * other views track the keyboard), and `<FateTextInput>` overlays the typed
 * text through `useOptimistic` while the action queue drains. No Save button,
 * no local draft state.
 */
export function PostEditor({ id, onDeleted }: { id: string; onDeleted: () => void }) {
  const fate = useFateClient();
  const { post: postRef } = useRequest({ post: { id, view: PostEditView } });
  const post = useLiveView(PostEditView, postRef);

  const [updateState, update, isSaving] = useActionState(fate.actions.post.update, null);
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
      error={updateState?.error}
      meta={`${post._id} · updated ${formatDateTime(post._updatedAt)}`}
      onDelete={remove}
      saving={isSaving}
      title={post.title || "Untitled"}
    >
      <Field title="Title">
        <FateTextInput
          action={(title) =>
            update({ input: { _id: id, set: { title } }, optimistic: { _id: id, title } })
          }
          value={post.title ?? ""}
        />
      </Field>
      <Field title="Slug">
        <FateTextInput
          action={(current) =>
            update({
              input: { _id: id, set: { slug: { _type: "slug", current } } },
              optimistic: { _id: id, slug: { current } },
            })
          }
          value={post.slug?.current ?? ""}
        />
      </Field>
      <Field title="Author">
        <AuthorPicker
          onChange={(authorId) =>
            startTransition(() => {
              void update({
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
          action={(body) =>
            update({ input: { _id: id, set: { body } }, optimistic: { _id: id, body } })
          }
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

  const [updateState, update, isSaving] = useActionState(fate.actions.author.update, null);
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
      error={updateState?.error}
      meta={`${author._id} · updated ${formatDateTime(author._updatedAt)}`}
      onDelete={remove}
      saving={isSaving}
      title={author.name || "Unnamed"}
    >
      <Field title="Name">
        <FateTextInput
          action={(name) =>
            update({ input: { _id: id, set: { name } }, optimistic: { _id: id, name } })
          }
          value={author.name ?? ""}
        />
      </Field>
      <Field title="Bio">
        <FateTextArea
          action={(bio) =>
            update({ input: { _id: id, set: { bio } }, optimistic: { _id: id, bio } })
          }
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

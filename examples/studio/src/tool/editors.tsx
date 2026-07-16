import { TrashIcon } from "@sanity/icons/Trash";
import {
  Badge,
  Box,
  Button,
  Card,
  Flex,
  Select,
  Stack,
  Text,
  TextArea,
  TextInput,
} from "@sanity/ui";
import { startTransition, useActionState, useState, type ReactNode } from "react";
import {
  useFateClient,
  useListView,
  useLiveView,
  useRequest,
  useView,
  type ViewRef,
} from "react-fate";
import type { PostAttributes } from "../fate/mapping.ts";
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
  onSubmit,
  pending,
  title,
}: {
  children: ReactNode;
  error: Error | undefined;
  meta: string;
  onDelete: () => void;
  onSubmit: () => void;
  pending: boolean;
  title: string;
}) {
  return (
    <Box padding={4}>
      <form action={onSubmit}>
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
              <Badge tone="positive">Live</Badge>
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
          <Flex justify="flex-end">
            <Button
              disabled={pending}
              text={pending ? "Saving…" : "Save"}
              tone="primary"
              type="submit"
            />
          </Flex>
        </Stack>
      </form>
    </Box>
  );
}

/**
 * Edits a post through fate actions, the way fate intends with Async React:
 * plain controlled inputs, a form `action` wired to `useActionState`, and an
 * `optimistic` payload so the save is reflected everywhere instantly (list
 * rows included) with automatic rollback on failure.
 *
 * Documents use `liveEdit` semantics: saves patch the published document
 * directly. Only fields the user actually changed (relative to what they saw
 * when the editor opened) are included in the `set` patch.
 */
export function PostEditor({ id, onDeleted }: { id: string; onDeleted: () => void }) {
  const fate = useFateClient();
  const { post: postRef } = useRequest({ post: { id, view: PostEditView } });
  const post = useLiveView(PostEditView, postRef);

  // The editor remounts per document (keyed by id upstream), so lazy
  // `useState` initializers capture the values the user started editing from.
  const [initial] = useState(() => ({
    body: post.body ?? "",
    slug: post.slug?.current ?? "",
    title: post.title ?? "",
  }));
  const [title, setTitle] = useState(initial.title);
  const [slug, setSlug] = useState(initial.slug);
  const [body, setBody] = useState(initial.body);

  const [saveState, save, isSaving] = useActionState(async () => {
    const set: Partial<PostAttributes> = {};
    const optimistic: { _id: string; body?: string; slug?: { current: string }; title?: string } = {
      _id: id,
    };
    if (title !== initial.title) {
      set.title = title;
      optimistic.title = title;
    }
    if (slug !== initial.slug) {
      set.slug = { _type: "slug", current: slug };
      optimistic.slug = { current: slug };
    }
    if (body !== initial.body) {
      set.body = body;
      optimistic.body = body;
    }

    if (Object.keys(set).length === 0) {
      return null;
    }

    return await fate.mutations.post.update({
      input: { _id: id, set },
      optimistic,
    });
  }, null);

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
      error={saveState?.error}
      meta={`${post._id} · updated ${formatDateTime(post._updatedAt)}`}
      onDelete={remove}
      onSubmit={save}
      pending={isSaving}
      title={post.title || "Untitled"}
    >
      <Field title="Title">
        <TextInput onChange={(event) => setTitle(event.currentTarget.value)} value={title} />
      </Field>
      <Field title="Slug">
        <TextInput onChange={(event) => setSlug(event.currentTarget.value)} value={slug} />
      </Field>
      <Field title="Author">
        <AuthorPicker
          onChange={(authorId) =>
            // Discrete widget: commit immediately through a fate action with
            // an optimistic reference swap, like the docs' Like button.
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
        <TextArea onChange={(event) => setBody(event.currentTarget.value)} rows={10} value={body} />
      </Field>
    </EditorShell>
  );
}

export function AuthorEditor({ id, onDeleted }: { id: string; onDeleted: () => void }) {
  const fate = useFateClient();
  const { author: authorRef } = useRequest({ author: { id, view: AuthorEditView } });
  const author = useLiveView(AuthorEditView, authorRef);

  const [initial] = useState(() => ({ bio: author.bio ?? "", name: author.name ?? "" }));
  const [name, setName] = useState(initial.name);
  const [bio, setBio] = useState(initial.bio);

  const [saveState, save, isSaving] = useActionState(async () => {
    const set: { bio?: string; name?: string } = {};
    if (name !== initial.name) {
      set.name = name;
    }
    if (bio !== initial.bio) {
      set.bio = bio;
    }

    if (Object.keys(set).length === 0) {
      return null;
    }

    return await fate.mutations.author.update({
      input: { _id: id, set },
      optimistic: { _id: id, ...set },
    });
  }, null);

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
      error={saveState?.error}
      meta={`${author._id} · updated ${formatDateTime(author._updatedAt)}`}
      onDelete={remove}
      onSubmit={save}
      pending={isSaving}
      title={author.name || "Unnamed"}
    >
      <Field title="Name">
        <TextInput onChange={(event) => setName(event.currentTarget.value)} value={name} />
      </Field>
      <Field title="Bio">
        <TextArea onChange={(event) => setBio(event.currentTarget.value)} rows={6} value={bio} />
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
        <AuthorOption authorRef={node} key={node.id} />
      ))}
    </Select>
  );
}

function AuthorOption({ authorRef }: { authorRef: ViewRef<"author"> }) {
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

import { TrashIcon } from "@sanity/icons/Trash";
import {
  Badge,
  Box,
  Card,
  Button,
  Flex,
  Select,
  Stack,
  Text,
  TextArea,
  TextInput,
} from "@sanity/ui";
import { startTransition, useActionState, useRef, useState, type ReactNode } from "react";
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

type AutoSaveState<Values> = {
  error: Error | undefined;
  saved: Values;
};

/**
 * Sanity Studio has no Save button — documents auto-save while typing. This
 * mirrors that with Async React alone: every keystroke updates the controlled
 * values and dispatches the save action. `useActionState` serializes the
 * dispatches, and because each run reads the *latest* values and diffs them
 * against the last-saved state, queued-up runs behind an in-flight request
 * collapse into no-ops. Sustained typing therefore settles into one `set`
 * patch per request round-trip (much like the studio's own patch cadence) —
 * no timers, no debounce, no effects.
 *
 * Each patch carries an `optimistic` payload, so the fate cache — and with it
 * the list rows — tracks the keyboard while the request is still in flight,
 * with automatic rollback if a patch fails. Failed changes stay "dirty"
 * (their values still differ from `saved`) and retry on the next keystroke.
 */
function useAutoSave<Values extends Record<string, string>>(
  initial: Values,
  save: (changed: Partial<Values>) => Promise<{ error: Error | undefined }>,
): {
  error: Error | undefined;
  isSaving: boolean;
  update: (patch: Partial<Values>) => void;
  values: Values;
} {
  const [values, setValues] = useState(initial);
  // Latest-value handoff between the input handlers and the queued action
  // runs; written only from event handlers.
  const latest = useRef(values);

  const [state, flush, isSaving] = useActionState<AutoSaveState<Values>>(
    async (previous) => {
      const next = latest.current;
      const changed: Partial<Values> = {};
      for (const key of Object.keys(next) as Array<keyof Values>) {
        if (next[key] !== previous.saved[key]) {
          changed[key] = next[key];
        }
      }

      if (Object.keys(changed).length === 0) {
        return previous;
      }

      const { error } = await save(changed);
      return error ? { ...previous, error } : { error: undefined, saved: next };
    },
    { error: undefined, saved: initial },
  );

  const update = (patch: Partial<Values>) => {
    latest.current = { ...latest.current, ...patch };
    setValues(latest.current);
    startTransition(flush);
  };

  return { error: state.error, isSaving, update, values };
}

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
 * Edits a post with studio-style auto-save: fields commit while typing
 * through the collapsed action queue, each patch optimistic so list rows
 * follow the keyboard. `liveEdit` semantics — patches land directly on the
 * published document.
 */
export function PostEditor({ id, onDeleted }: { id: string; onDeleted: () => void }) {
  const fate = useFateClient();
  const { post: postRef } = useRequest({ post: { id, view: PostEditView } });
  const post = useLiveView(PostEditView, postRef);

  // The editor remounts per document (keyed by id upstream), so the lazy
  // initializer captures the values the user started editing from.
  const [initial] = useState(() => ({
    body: post.body ?? "",
    slug: post.slug?.current ?? "",
    title: post.title ?? "",
  }));

  const { error, isSaving, update, values } = useAutoSave(initial, (changed) => {
    const set: Partial<PostAttributes> = {};
    const optimistic: { _id: string; body?: string; slug?: { current: string }; title?: string } = {
      _id: id,
    };
    if (changed.title !== undefined) {
      set.title = changed.title;
      optimistic.title = changed.title;
    }
    if (changed.slug !== undefined) {
      set.slug = { _type: "slug", current: changed.slug };
      optimistic.slug = { current: changed.slug };
    }
    if (changed.body !== undefined) {
      set.body = changed.body;
      optimistic.body = changed.body;
    }

    return fate.mutations.post.update({ input: { _id: id, set }, optimistic });
  });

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
      error={error}
      meta={`${post._id} · updated ${formatDateTime(post._updatedAt)}`}
      onDelete={remove}
      saving={isSaving}
      title={post.title || "Untitled"}
    >
      <Field title="Title">
        <TextInput
          onChange={(event) => update({ title: event.currentTarget.value })}
          value={values.title}
        />
      </Field>
      <Field title="Slug">
        <TextInput
          onChange={(event) => update({ slug: event.currentTarget.value })}
          value={values.slug}
        />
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
        <TextArea
          onChange={(event) => update({ body: event.currentTarget.value })}
          rows={10}
          value={values.body}
        />
      </Field>
    </EditorShell>
  );
}

export function AuthorEditor({ id, onDeleted }: { id: string; onDeleted: () => void }) {
  const fate = useFateClient();
  const { author: authorRef } = useRequest({ author: { id, view: AuthorEditView } });
  const author = useLiveView(AuthorEditView, authorRef);

  const [initial] = useState(() => ({ bio: author.bio ?? "", name: author.name ?? "" }));

  const { error, isSaving, update, values } = useAutoSave(initial, (changed) =>
    fate.mutations.author.update({
      input: { _id: id, set: changed },
      optimistic: { _id: id, ...changed },
    }),
  );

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
      error={error}
      meta={`${author._id} · updated ${formatDateTime(author._updatedAt)}`}
      onDelete={remove}
      saving={isSaving}
      title={author.name || "Unnamed"}
    >
      <Field title="Name">
        <TextInput
          onChange={(event) => update({ name: event.currentTarget.value })}
          value={values.name}
        />
      </Field>
      <Field title="Bio">
        <TextArea
          onChange={(event) => update({ bio: event.currentTarget.value })}
          rows={6}
          value={values.bio}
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

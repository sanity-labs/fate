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
import {
  startTransition,
  useActionState,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  useFateClient,
  useListView,
  useLiveView,
  useRequest,
  useView,
  type ViewRef,
} from "react-fate";
import {
  AuthorEditView,
  AuthorPickerConnectionView,
  AuthorPickerView,
  PostEditView,
} from "./views.ts";

const COMMIT_DEBOUNCE_MS = 400;

/**
 * Debounced draft state for one field: the input shows the local draft while
 * typing, commits through an optimistic fate action after the debounce, and
 * hands back to the (optimistically updated) live value once the cache
 * reflects the draft.
 */
function useDraftField(
  liveValue: string,
  commit: (value: string) => void,
): [string, (value: string) => void] {
  const [draft, setDraft] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (draft !== null && draft === liveValue) {
      setDraft(null);
    }
  }, [draft, liveValue]);

  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
      }
    },
    [],
  );

  const onChange = (value: string) => {
    setDraft(value);
    if (timer.current) {
      clearTimeout(timer.current);
    }
    timer.current = setTimeout(() => commit(value), COMMIT_DEBOUNCE_MS);
  };

  return [draft ?? liveValue, onChange];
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
  pending,
  title,
}: {
  children: ReactNode;
  error: Error | undefined;
  meta: string;
  onDelete: () => void;
  pending: boolean;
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
            <Badge tone={pending ? "caution" : "positive"}>{pending ? "Saving…" : "Live"}</Badge>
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
 * Edits a post through fate actions with optimistic updates: every debounced
 * field commit patches the published document directly (`liveEdit`
 * semantics) and rolls back automatically if the mutation fails.
 */
export function PostEditor({ id, onDeleted }: { id: string; onDeleted: () => void }) {
  const fate = useFateClient();
  const { post: postRef } = useRequest({ post: { id, view: PostEditView } });
  const post = useLiveView(PostEditView, postRef);

  const [updateState, update, updatePending] = useActionState(fate.actions.post.update, null);
  const [, deletePost] = useActionState(fate.actions.post.delete, null);

  const commitTitle = (title: string) =>
    startTransition(() => {
      void update({ input: { _id: id, set: { title } }, optimistic: { _id: id, title } });
    });
  const commitSlug = (current: string) =>
    startTransition(() => {
      void update({
        input: { _id: id, set: { slug: { _type: "slug", current } } },
        optimistic: { _id: id, slug: { current } },
      });
    });
  const commitBody = (body: string) =>
    startTransition(() => {
      void update({ input: { _id: id, set: { body } }, optimistic: { _id: id, body } });
    });
  const commitAuthor = (authorId: string | null) =>
    startTransition(() => {
      void update({
        input: {
          _id: id,
          set: { author: authorId ? { _ref: authorId, _type: "reference" } : null },
        },
        optimistic: { _id: id, author: authorId ? { _id: authorId } : null },
      });
    });

  const [title, onTitleChange] = useDraftField(post.title ?? "", commitTitle);
  const [slug, onSlugChange] = useDraftField(post.slug?.current ?? "", commitSlug);
  const [body, onBodyChange] = useDraftField(post.body ?? "", commitBody);

  const remove = () => {
    onDeleted();
    startTransition(() => {
      void deletePost({ delete: true, input: { _id: id } });
    });
  };

  return (
    <EditorShell
      error={updateState?.error}
      meta={`${post._id} · updated ${formatDateTime(post._updatedAt)}`}
      onDelete={remove}
      pending={updatePending}
      title={post.title || "Untitled"}
    >
      <Field title="Title">
        <TextInput onChange={(event) => onTitleChange(event.currentTarget.value)} value={title} />
      </Field>
      <Field title="Slug">
        <TextInput onChange={(event) => onSlugChange(event.currentTarget.value)} value={slug} />
      </Field>
      <Field title="Author">
        <AuthorPicker onChange={commitAuthor} value={post.author?._id ?? ""} />
      </Field>
      <Field title="Published at">
        <TextInput readOnly value={formatDateTime(post.publishedAt)} />
      </Field>
      <Field title="Body">
        <TextArea
          onChange={(event) => onBodyChange(event.currentTarget.value)}
          rows={10}
          value={body}
        />
      </Field>
    </EditorShell>
  );
}

export function AuthorEditor({ id, onDeleted }: { id: string; onDeleted: () => void }) {
  const fate = useFateClient();
  const { author: authorRef } = useRequest({ author: { id, view: AuthorEditView } });
  const author = useLiveView(AuthorEditView, authorRef);

  const [updateState, update, updatePending] = useActionState(fate.actions.author.update, null);
  const [, deleteAuthor] = useActionState(fate.actions.author.delete, null);

  const commitName = (name: string) =>
    startTransition(() => {
      void update({ input: { _id: id, set: { name } }, optimistic: { _id: id, name } });
    });
  const commitBio = (bio: string) =>
    startTransition(() => {
      void update({ input: { _id: id, set: { bio } }, optimistic: { _id: id, bio } });
    });

  const [name, onNameChange] = useDraftField(author.name ?? "", commitName);
  const [bio, onBioChange] = useDraftField(author.bio ?? "", commitBio);

  const remove = () => {
    onDeleted();
    startTransition(() => {
      void deleteAuthor({ delete: true, input: { _id: id } });
    });
  };

  return (
    <EditorShell
      error={updateState?.error}
      meta={`${author._id} · updated ${formatDateTime(author._updatedAt)}`}
      onDelete={remove}
      pending={updatePending}
      title={author.name || "Unnamed"}
    >
      <Field title="Name">
        <TextInput onChange={(event) => onNameChange(event.currentTarget.value)} value={name} />
      </Field>
      <Field title="Bio">
        <TextArea
          onChange={(event) => onBioChange(event.currentTarget.value)}
          rows={6}
          value={bio}
        />
      </Field>
    </EditorShell>
  );
}

/**
 * Reference editing: picks an author for `post.author`. The list comes from
 * the same normalized cache, so names stay live here too.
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
  // `useView` reads from the normalized cache and re-renders on any cache
  // write, so option labels update when authors are renamed elsewhere.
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

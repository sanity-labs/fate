import { AddIcon } from "@sanity/icons/Add";
import { Box, Button, Card, Flex, Inline, Spinner, Stack, Text } from "@sanity/ui";
import { startTransition, Suspense, useActionState } from "react";
import { useFateClient } from "react-fate";
import { useRouter } from "sanity/router";
import { AuthorList, PostList } from "./DocumentList.tsx";
import { AuthorEditor, PostEditor } from "./editors.tsx";
import { PostRowView } from "./views.ts";

type DocumentType = "author" | "post";

/**
 * Master/detail layout in the spirit of `sanity/structure`: a type switcher,
 * a live document list with auto load-more, and a detail pane that edits the
 * selected document with optimistic updates.
 *
 * Navigation state lives in the studio router
 * (`/fate/:documentType/:documentId`), so the selected document survives
 * page reloads and back/forward works.
 */
export function MasterDetail() {
  const { navigate, state } = useRouter();

  const documentType: DocumentType = state["documentType"] === "author" ? "author" : "post";
  const selectedId = typeof state["documentId"] === "string" ? state["documentId"] : null;

  const setDocumentType = (type: DocumentType) => navigate({ documentType: type });
  const select = (id: string | null) =>
    navigate(id ? { documentId: id, documentType } : { documentType });

  return (
    <Flex height="fill" overflow="hidden">
      <Card borderRight display="flex" overflow="hidden" style={{ minWidth: 320, width: 360 }}>
        <Flex direction="column" flex={1} height="fill" style={{ minHeight: 0 }}>
          <Card borderBottom padding={3}>
            <Flex align="center" justify="space-between">
              <Inline space={1}>
                <Button
                  mode={documentType === "post" ? "default" : "bleed"}
                  onClick={() => setDocumentType("post")}
                  text="Posts"
                />
                <Button
                  mode={documentType === "author" ? "default" : "bleed"}
                  onClick={() => setDocumentType("author")}
                  text="Authors"
                />
              </Inline>
              <CreateDocumentButton documentType={documentType} onCreated={select} />
            </Flex>
          </Card>
          {/* `minHeight: 0` lets this flex child shrink below its content so it
              becomes the scroll container for the list. */}
          <Box flex={1} overflow="auto" style={{ minHeight: 0 }}>
            <Suspense fallback={<PaneSpinner />}>
              {documentType === "post" ? (
                <PostList onSelect={select} selectedId={selectedId} />
              ) : (
                <AuthorList onSelect={select} selectedId={selectedId} />
              )}
            </Suspense>
          </Box>
        </Flex>
      </Card>
      <Box flex={1} overflow="auto" style={{ minWidth: 0 }}>
        {selectedId ? (
          <Suspense fallback={<PaneSpinner />} key={`${documentType}:${selectedId}`}>
            {documentType === "post" ? (
              <PostEditor id={selectedId} onDeleted={() => select(null)} />
            ) : (
              <AuthorEditor id={selectedId} onDeleted={() => select(null)} />
            )}
          </Suspense>
        ) : (
          <EmptyState documentType={documentType} />
        )}
      </Box>
    </Flex>
  );
}

/**
 * Creates a document with a client-generated `_id` and an optimistic record
 * inserted at the top of the list (`insert: 'before'` for newest-first
 * ordering), then selects it once the mutation resolves — the same
 * `useActionState` + `fate.mutations` pattern as fate's `CreatePost` example.
 */
function CreateDocumentButton({
  documentType,
  onCreated,
}: {
  documentType: DocumentType;
  onCreated: (id: string) => void;
}) {
  const fate = useFateClient();

  const [, create, isPending] = useActionState(async () => {
    const _id = crypto.randomUUID();
    const _createdAt = new Date().toISOString();

    const result =
      documentType === "post"
        ? await fate.mutations.post.create({
            input: { _id, publishedAt: _createdAt, title: "Untitled post" },
            insert: "before",
            optimistic: { _createdAt, _id, publishedAt: _createdAt, title: "Untitled post" },
            view: PostRowView,
          })
        : await fate.mutations.author.create({
            input: { _id, name: "New author" },
            insert: "before",
            optimistic: { _createdAt, _id, name: "New author" },
          });

    if (!result.error) {
      onCreated(_id);
    }

    return result;
  }, null);

  return (
    <Button
      disabled={isPending}
      icon={AddIcon}
      mode="ghost"
      onClick={() => startTransition(create)}
      text="New"
      tone="primary"
    />
  );
}

function PaneSpinner() {
  return (
    <Flex align="center" justify="center" padding={5}>
      <Spinner muted />
    </Flex>
  );
}

function EmptyState({ documentType }: { documentType: DocumentType }) {
  return (
    <Flex align="center" height="fill" justify="center" padding={5}>
      <Stack space={3} style={{ textAlign: "center" }}>
        <Text muted size={1}>
          Select a {documentType} from the list to edit it,
        </Text>
        <Text muted size={1}>
          or create a new one. Everything on this screen is live.
        </Text>
      </Stack>
    </Flex>
  );
}

import { Card, Flex, Spinner } from "@sanity/ui";
import { Suspense, useMemo } from "react";
import { FateClient } from "react-fate";
import { useClient } from "sanity";
import { createFateClient } from "../fate/client.ts";
import { MasterDetail } from "./MasterDetail.tsx";
import { ToolErrorBoundary } from "./ToolErrorBoundary.tsx";

const API_VERSION = "2025-02-19";

/**
 * Root of the fate tool: builds a fate client on top of the studio's own
 * authenticated `@sanity/client` (via `useClient`) so queries, mutations, and
 * the shared `client.listen` stream all run with the signed-in user.
 */
export default function FateTool() {
  const client = useClient({ apiVersion: API_VERSION });
  const fate = useMemo(
    () =>
      createFateClient({
        client,
        onLiveError: (error) => {
          console.error("[fate] live subscription error", error);
        },
      }),
    [client],
  );

  return (
    <FateClient client={fate}>
      <ToolErrorBoundary>
        <Suspense
          fallback={
            <Card height="fill">
              <Flex align="center" height="fill" justify="center">
                <Spinner muted />
              </Flex>
            </Card>
          }
        >
          <MasterDetail />
        </Suspense>
      </ToolErrorBoundary>
    </FateClient>
  );
}

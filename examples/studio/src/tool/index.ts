import { BoltIcon } from "@sanity/icons/Bolt";
import { lazy } from "react";
import type { Tool } from "sanity";
import { route } from "sanity/router";

/**
 * A full-screen studio tool that renders `post` and `author` documents
 * through fate: master/detail navigation, live lists with auto load-more
 * pagination, and optimistic document editing.
 *
 * Navigation state lives in the studio router (`/fate/:documentType/:documentId`),
 * so the open document survives reloads and URLs are shareable.
 */
export function fateTool(): Tool {
  return {
    component: lazy(() => import("./FateTool.tsx")),
    icon: BoltIcon,
    name: "fate",
    router: route.create("/", [route.create("/:documentType", [route.create("/:documentId")])]),
    title: "fate",
  };
}

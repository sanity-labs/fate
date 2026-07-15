import { BoltIcon } from "@sanity/icons/Bolt";
import { lazy } from "react";
import type { Tool } from "sanity";

/**
 * A full-screen studio tool that renders `post` and `author` documents
 * through fate: master/detail navigation, live lists with auto load-more
 * pagination, and optimistic document editing.
 */
export function fateTool(): Tool {
  return {
    component: lazy(() => import("./FateTool.tsx")),
    icon: BoltIcon,
    name: "fate",
    title: "fate",
  };
}

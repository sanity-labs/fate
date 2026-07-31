/**
 * The hand-written equivalent of what fate's Vite codegen would emit for a
 * `sanity` transport: typed mutation definitions, typed roots, and a
 * `createFateClient` factory — built exclusively from fate's public API.
 *
 * The `declare module "react-fate/client"` augmentation at the bottom makes
 * `useRequest`, `useFateClient`, and `fate.actions` fully typed across the
 * studio tool without fate's Vite plugin.
 */
import {
  createSanityTransport,
  toFateTypes,
  type SanityCreateInput,
  type SanityDeleteInput,
  type SanityDeleteResult,
  type SanityUpdateInput,
} from "@sanity-labs/fate";
import type { SanityClient } from "@sanity/client";
import type { MutationInput, MutationResult } from "@nkzw/fate";
import { clientRoot, createClient, mutation } from "react-fate";
import {
  sanityMutations,
  sanityRoots,
  sanityTypes,
  type AuthorAttributes,
  type AuthorEntity,
  type PostAttributes,
  type PostEntity,
  type SanityConnection,
} from "./mapping.ts";

const mutations = {
  "author.create": mutation<AuthorEntity, SanityCreateInput<AuthorAttributes>, AuthorEntity>(
    "author",
  ),
  "author.delete": mutation<AuthorEntity, SanityDeleteInput, SanityDeleteResult>("author"),
  "author.update": mutation<AuthorEntity, SanityUpdateInput<AuthorAttributes>, AuthorEntity>(
    "author",
  ),
  "post.create": mutation<PostEntity, SanityCreateInput<PostAttributes>, PostEntity>("post"),
  "post.delete": mutation<PostEntity, SanityDeleteInput, SanityDeleteResult>("post"),
  "post.update": mutation<PostEntity, SanityUpdateInput<PostAttributes>, PostEntity>("post"),
} as const;

/**
 * Root definitions: `post`/`author` serve by-id requests, `posts`/`authors`
 * serve cursor-paginated list requests. The explicit annotation keeps the
 * inferred types portable (fate's `RootDefinition` is not exported directly).
 */
type Root<Result, Type extends string> = ReturnType<typeof clientRoot<Result, Type>>;

const roots: {
  author: Root<Array<AuthorEntity>, "author">;
  authors: Root<SanityConnection<AuthorEntity>, "author">;
  post: Root<Array<PostEntity>, "post">;
  posts: Root<SanityConnection<PostEntity>, "post">;
} = {
  author: clientRoot<Array<AuthorEntity>, "author">("author"),
  authors: clientRoot<SanityConnection<AuthorEntity>, "author">("author"),
  post: clientRoot<Array<PostEntity>, "post">("post"),
  posts: clientRoot<SanityConnection<PostEntity>, "post">("post"),
};

export type GeneratedClientMutations = typeof mutations;
export type GeneratedClientRoots = typeof roots;

type TransportMutations = {
  [K in keyof GeneratedClientMutations]: {
    input: MutationInput<GeneratedClientMutations[K]>;
    output: MutationResult<GeneratedClientMutations[K]>;
  };
};

export const createFateClient = (options: {
  /**
   * An authenticated `@sanity/client` — inside the studio, the one returned
   * by `useClient({apiVersion})`.
   */
  client: SanityClient;
  onLiveError?: (error: unknown) => void;
}) =>
  createClient<[GeneratedClientRoots, GeneratedClientMutations]>({
    mutations,
    onLiveError: options.onLiveError,
    roots,
    transport: createSanityTransport<TransportMutations>({
      client: options.client,
      mutations: sanityMutations,
      roots: sanityRoots,
      types: sanityTypes,
    }),
    types: toFateTypes(sanityTypes),
  });

type GeneratedCreateFateClient = typeof createFateClient;

/* eslint-disable no-shadow, no-unused-vars -- this augmentation mirrors what fate's codegen emits: it merges into react-fate's empty `ClientMutations`/`ClientRoots` interfaces to type `useRequest`, `useFateClient`, and `fate.actions` app-wide. */
declare module "react-fate/client" {
  interface ClientMutations extends GeneratedClientMutations {}
  interface ClientRoots extends GeneratedClientRoots {}

  export function createFateClient(
    ...args: Parameters<GeneratedCreateFateClient>
  ): ReturnType<GeneratedCreateFateClient>;
}

import { ComposeIcon } from "@sanity/icons/Compose";
import { defineField, defineType } from "sanity";

/**
 * Plain fields only, so the fate evaluation stays focused on data fetching,
 * live updates, and mutations rather than input abstractions.
 *
 * `liveEdit: true` — no drafts, no versions. All documents are always
 * published and mutations apply directly to the published document.
 */
export const postType = defineType({
  fields: [
    defineField({
      name: "title",
      title: "Title",
      type: "string",
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: "slug",
      options: { source: "title" },
      title: "Slug",
      type: "slug",
    }),
    defineField({
      name: "publishedAt",
      title: "Published at",
      type: "datetime",
    }),
    defineField({
      name: "author",
      title: "Author",
      to: [{ type: "author" }],
      type: "reference",
    }),
    defineField({
      name: "body",
      rows: 8,
      title: "Body",
      type: "text",
    }),
  ],
  icon: ComposeIcon,
  liveEdit: true,
  name: "post",
  title: "Post",
  type: "document",
});

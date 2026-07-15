import { UserIcon } from "@sanity/icons/User";
import { defineField, defineType } from "sanity";

/**
 * `liveEdit: true` — no drafts, no versions. All documents are always
 * published and mutations apply directly to the published document, which is
 * what the fate transport expects.
 */
export const authorType = defineType({
  fields: [
    defineField({
      name: "name",
      title: "Name",
      type: "string",
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: "bio",
      rows: 3,
      title: "Bio",
      type: "text",
    }),
  ],
  icon: UserIcon,
  liveEdit: true,
  name: "author",
  title: "Author",
  type: "document",
});

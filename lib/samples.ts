import gallery from "@/samples/gallery.json";

/** A form people can try without having one at hand. The list is written by scripts/build-samples.ts. */
export type Sample = {
  file: string;
  thumbnail: string;
  title: string;
  about: string;
  /** Page pictures of a PDF, drawn once, so that everyone sends the same bytes. */
  pages?: string[];
};

export const SAMPLES: readonly Sample[] = gallery;

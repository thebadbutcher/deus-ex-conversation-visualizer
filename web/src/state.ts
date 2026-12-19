import type { Conv, ViewNode } from "./types";

/** What is on screen right now. */
export const state = {
  conv: null as Conv | null,
  /** zoom factor of the tree */
  scale: 1,
  /** size of the laid-out tree, in tree pixels */
  width: 0,
  height: 0,
  /** the boxes drawn on screen, by their own id (copies of a shared line have their own) */
  cards: {} as Record<string, ViewNode>,
  /** the arrows drawn on screen: box id -> the boxes it leads to */
  arrows: {} as Record<string, string[]>,
};

export function currentConv(): Conv {
  if (!state.conv) throw new Error("No conversation open");
  return state.conv;
}

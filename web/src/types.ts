// Shapes of the conversation data written by conversation_tools/build_all.py (js/conversations.js).

export type NodeKind = "speech" | "choice" | "check" | "action" | "end" | "goto";

export interface GraphNode {
  id: string;
  kind: NodeKind;
  text: string;
  /** speech: speaker and listener (game names such as "JCDenton") */
  s?: string;
  to?: string;
  /** speech: the line's sound id and its MP3 path, e.g. "DeusExConAudioMission01/ConAudioMission01_289.mp3" */
  sid?: number;
  a?: string;
  /** speech: the event label; player picks start with "ChoiceSpeechLabel" */
  label?: string;
  /** speech: sound ids of identical lines merged into this one */
  alts?: number[];
  /** check/action: the raw game identifiers, shown on hover */
  raw?: string;
  /** choice: extra note under the box */
  note?: string;
  sub?: string;
  item?: string;
  /** speech: play length in seconds */
  d?: number;
  /** check: the game picks one of the exits at random */
  random?: boolean;
}

export interface GraphEdge {
  from: string;
  to: string;
  /** "", "yes", "no", "ok", "no room", or a condition such as "if JC has a pistol" */
  label: string;
}

export interface Conversation {
  id: string;
  title: string;
  owner: string;
  pkg: string;
  /** readable conditions the game checks before playing it ("" if none) */
  needs: string;
  start: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  infolink: boolean;
  bark: boolean;
  /** recorded lines that no path reaches */
  unused: GraphNode[];
}

/** A conversation with the lookups the page adds once at start-up. */
export interface Conv extends Conversation {
  byId: Record<string, GraphNode>;
  search: string;
  lines: number;
  choices: number;
  /** for each random-pick box: the first line down each of its exits */
  randomLines: Record<string, string[]>;
}

/** A node as laid out on screen: copies of shared endings get their own id and remember the original. */
export interface ViewNode extends GraphNode {
  orig: string;
  /** condition shown as a strip on the card instead of on its arrow */
  cond?: string;
  /** "End of conversation" tag */
  ends?: boolean;
  /** exits that end the conversation, written on the box ("If no: conversation ends") */
  endsOn?: string[];
  /** goto: the node a "Back to" marker points at */
  target?: string;
}

export interface ViewEdge extends GraphEdge {
  /** index of the original edge, shared by copies; used to keep exit order stable */
  key: number;
}

export interface Point {
  x: number;
  y: number;
}

declare global {
  interface Window {
    DX_CONVERSATIONS?: Conversation[];
  }
}

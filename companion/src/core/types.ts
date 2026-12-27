export type AgentHarness = 'opencode' | 'claude' | 'codex' | 'script';
export type AgentMode = 'reviewer' | 'suggestion';

export interface AgentIdentity {
  id: string;
  handle: string;
  displayName: string;
  kind: 'local';
  harness: AgentHarness;
  command?: string | undefined;
  mode: AgentMode;
  tags: string[];
  systemPrompt?: string | undefined;
  commentPrefix?: boolean | undefined;
}

export type ProposalKind = 'comment' | 'suggestion';
export type ProposalStatus = 'staged' | 'posting' | 'posted' | 'needs_verification' | 'failed';

export interface ProposalV1 {
  kind: ProposalKind;
  tabId?: string | undefined;
  quote: string;
  contextBefore?: string | undefined;
  contextAfter?: string | undefined;
  body: string;
  replace?: string | undefined;
}

export interface StagedProposal extends ProposalV1 {
  id: string;
  documentId: string;
  sourceRevisionId: string;
  agentId: string;
  handle: string;
  status: ProposalStatus;
  createdAt: string;
  postedAt?: string | undefined;
  anchorStatus?: AnchorStatus | undefined;
  overlapsOpaque?: boolean | undefined;
  error?: string | undefined;
  remoteIds?: string[] | undefined;
}

export interface TextRunMap {
  cleanStart: number;
  docStart: number;
  docEnd: number;
  text: string;
  opaque: boolean;
  hasSuggestion: boolean;
}

export interface DocParagraph {
  pid: string;
  tabId: string;
  tabTitle: string;
  namedStyle: string;
  inTable: boolean;
  startIndex: number;
  endIndex: number;
  text: string;
  runs: TextRunMap[];
  hasSuggestion: boolean;
}

export interface DocSection {
  sectionId: string;
  tabId: string;
  tabTitle: string;
  heading: string;
  level: string;
  paragraphs: DocParagraph[];
  charCount: number;
}

export interface CommentPost {
  postId: string;
  by: string;
  me: boolean;
  text: string;
  createTime: string;
}

export interface OpenComment {
  commentId: string;
  quote: string;
  anchor: { tabId: string; startIndex: number; endIndex: number } | null;
  posts: CommentPost[];
}

export interface DocModel {
  documentId: string;
  title: string;
  revisionId: string;
  paragraphs: DocParagraph[];
  outline: Array<{ pid: string; tabId: string; tabTitle: string; level: string; text: string }>;
  openComments: OpenComment[];
}

export type AnchorStatus = 'exact' | 'remapped' | 'ambiguous' | 'orphaned';

export interface AnchorResolution {
  status: AnchorStatus;
  candidateCount: number;
  tabId?: string | undefined;
  startIndex?: number | undefined;
  endIndex?: number | undefined;
  pid?: string | undefined;
  matchedText?: string | undefined;
  contextBefore?: string | undefined;
  contextAfter?: string | undefined;
  overlapsOpaque: boolean;
}

export interface SessionSummary {
  documentId: string;
  scope: 'private' | 'public';
  agentId: string;
  handle: string;
  harness: AgentHarness;
  sessionId: string;
  baseRevisionId: string;
  forkCount: number;
  expiresAt: string;
}

export interface OpenDocRecord {
  documentId: string;
  url: string;
  title: string;
  revisionId: string;
  updatedAt: string;
}

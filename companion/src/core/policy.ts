import type { AgentMode, ProposalKind } from './types.js';

export function checkIdentityMode(
  mode: AgentMode,
  kind: ProposalKind,
): { allowed: true } | { allowed: false; reason: string } {
  if (kind === 'comment') return { allowed: true };
  if (mode === 'suggestion') return { allowed: true };
  return {
    allowed: false,
    reason: `Identity is in reviewer mode and cannot propose tracked suggestions`,
  };
}

export const AGENT_ORDER_STATES = [
  'DRAFT',
  'AWAITING_SUBSTITUTION',
  'AWAITING_CONFIRMATION',
  'CONFIRMED',
  'PROCESSING',
  'COMPLETED',
  'CANCELLED',
  'FAILED',
] as const;

export type AgentOrderState = (typeof AGENT_ORDER_STATES)[number];

const ALLOWED_TRANSITIONS: Record<AgentOrderState, readonly AgentOrderState[]> = {
  DRAFT: ['DRAFT', 'AWAITING_SUBSTITUTION', 'AWAITING_CONFIRMATION', 'CONFIRMED', 'CANCELLED'],
  AWAITING_SUBSTITUTION: [
    'AWAITING_SUBSTITUTION',
    'DRAFT',
    'AWAITING_CONFIRMATION',
    'CANCELLED',
  ],
  AWAITING_CONFIRMATION: [
    'AWAITING_CONFIRMATION',
    'DRAFT',
    'AWAITING_SUBSTITUTION',
    'CONFIRMED',
    'CANCELLED',
    'FAILED',
  ],
  CONFIRMED: ['PROCESSING', 'COMPLETED', 'CANCELLED', 'FAILED'],
  PROCESSING: ['COMPLETED', 'FAILED'],
  COMPLETED: ['COMPLETED'],
  CANCELLED: ['DRAFT', 'CANCELLED'],
  FAILED: ['DRAFT', 'AWAITING_CONFIRMATION', 'FAILED'],
};

export function canTransitionOrderState(
  from: AgentOrderState,
  to: AgentOrderState,
): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function transitionOrderState(
  from: AgentOrderState,
  to: AgentOrderState,
): AgentOrderState {
  if (!canTransitionOrderState(from, to)) {
    throw new Error(`Invalid order state transition: ${from} -> ${to}`);
  }
  return to;
}

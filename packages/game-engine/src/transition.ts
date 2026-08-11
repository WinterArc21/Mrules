import type {
  CommandFailure,
  CommandSuccess,
  GameError,
  Transition,
} from './types.js';

/** Create a transition without exposing a mutable event-array alias. */
export function transition<State, Event = never>(
  state: State,
  events: readonly Event[] = [],
): Transition<State, Event> {
  return Object.freeze({
    state,
    events: Object.freeze([...events]),
  });
}

/** Build a successful command result with an immutable transition shell. */
export function commandAccepted<State, Result, Event = never>(
  state: State,
  result: Result,
  events: readonly Event[] = [],
): CommandSuccess<State, Result, Event> {
  return Object.freeze({
    ok: true as const,
    result,
    transition: transition(state, events),
  });
}

/** Build a typed command failure without throwing. */
export function commandRejected<Failure extends GameError>(
  error: Failure,
): CommandFailure<Failure> {
  return Object.freeze({
    ok: false as const,
    error,
  });
}

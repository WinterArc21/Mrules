import { describe, expect, it } from 'vitest';

import {
  commandAccepted,
  commandRejected,
  createGameEngine,
  transition,
  type GameCommand,
  type GameDefinition,
  type GameError,
  type PlayerId,
} from '../src/index.js';

type Phase = 'lobby' | 'round';

type Command =
  | (GameCommand<'vote'> & { readonly choice: number })
  | GameCommand<'finish'>;

interface Setup {
  readonly players: readonly PlayerId[];
}

interface State {
  readonly phase: Phase;
  readonly players: readonly PlayerId[];
  readonly score: number;
  readonly seed: number;
}

interface PublicView {
  readonly phase: Phase;
  readonly score: number;
}

interface PrivateView extends PublicView {
  readonly playerId: PlayerId;
}

interface BotObservation {
  readonly phase: Phase;
  readonly playerId: PlayerId;
  readonly score: number;
}

interface VoteResult {
  readonly accepted: true;
}

type VoteError = GameError<'invalid-vote', { readonly choice: number }>;

interface GameEvent {
  readonly type: 'vote-recorded';
  readonly choice: number;
}

const definition: GameDefinition<
  Setup,
  State,
  Command,
  PublicView,
  PrivateView,
  BotObservation,
  VoteResult,
  VoteError,
  GameEvent,
  Phase
> = {
  create(input, { random }) {
    return {
      phase: 'lobby',
      players: [...input.players],
      score: 0,
      seed: random.next(),
    };
  },

  handle(state, command) {
    if (command.type === 'finish') {
      return commandAccepted<State, VoteResult, GameEvent>(
        { ...state, phase: 'round' },
        { accepted: true },
      );
    }

    if (command.choice < 0 || command.choice > 1) {
      return commandRejected<VoteError>({
        code: 'invalid-vote',
        message: 'Choice must be 0 or 1.',
        details: { choice: command.choice },
      });
    }

    return commandAccepted<State, VoteResult, GameEvent>(
      { ...state, score: state.score + command.choice },
      { accepted: true },
      [{ type: 'vote-recorded', choice: command.choice }],
    );
  },

  advance(state) {
    return transition({ ...state, phase: 'round' });
  },

  publicView(state) {
    return { phase: state.phase, score: state.score };
  },

  privateView(state, playerId) {
    return { phase: state.phase, score: state.score, playerId };
  },

  botObservation(state, playerId) {
    return { phase: state.phase, playerId, score: state.score };
  },

  timeoutCommand(_state, { phase }) {
    return phase === 'round' ? { type: 'finish' } : null;
  },
};

const random = { next: () => 0.25 };

describe('createGameEngine', () => {
  it('passes the explicit random source and exposes all lifecycle operations', () => {
    const engine = createGameEngine(definition);
    const state = engine.create({ players: ['alice', 'bob'] }, random);

    expect(state).toEqual({
      phase: 'lobby',
      players: ['alice', 'bob'],
      score: 0,
      seed: 0.25,
    });
    expect(engine.publicView(state)).toEqual({ phase: 'lobby', score: 0 });
    expect(engine.privateView(state, 'alice')).toEqual({
      phase: 'lobby',
      score: 0,
      playerId: 'alice',
    });
    expect(engine.botObservation(state, 'bob')).toEqual({
      phase: 'lobby',
      playerId: 'bob',
      score: 0,
    });
    expect(engine.advance(state, random).state).toEqual({ ...state, phase: 'round' });
    expect(engine.timeoutCommand(state, 'lobby', random)).toBeNull();
    expect(engine.timeoutCommand(state, 'round', random)).toEqual({ type: 'finish' });
  });

  it('returns a typed success and a fresh state without mutating the input', () => {
    const engine = createGameEngine(definition);
    const state = engine.create({ players: ['alice'] }, random);
    const result = engine.handle(state, { type: 'vote', choice: 1 }, random);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.result).toEqual({ accepted: true });
      expect(result.transition.state).toEqual({ ...state, score: 1 });
      expect(result.transition.state).not.toBe(state);
      expect(state.score).toBe(0);
      expect(result.transition.events).toEqual([{ type: 'vote-recorded', choice: 1 }]);
    }
  });

  it('returns a typed failure for a rejected command', () => {
    const engine = createGameEngine(definition);
    const state = engine.create({ players: ['alice'] }, random);
    const result = engine.handle(state, { type: 'vote', choice: 2 }, random);

    expect(result).toEqual({
      ok: false,
      error: {
        code: 'invalid-vote',
        message: 'Choice must be 0 or 1.',
        details: { choice: 2 },
      },
    });
  });
});

describe('transition helpers', () => {
  it('snapshots events and freezes the transition shell', () => {
    const events = [{ type: 'created' }];
    const result = transition({ count: 1 }, events);

    events.push({ type: 'later' });

    expect(result.events).toEqual([{ type: 'created' }]);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.events)).toBe(true);
  });
});

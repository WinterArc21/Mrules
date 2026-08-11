import type {
  CommandResult,
  GameCommand,
  GameContext,
  GameDefinition,
  GameEngine,
  GameError,
  PhaseId,
  PlayerId,
  RandomSource,
  ReadonlyState,
  TimeoutContext,
  Transition,
} from './types.js';

/**
 * Adapt a callback-based definition into a stateless engine.
 *
 * The random source is passed to every state-changing operation. The adapter
 * stores no state and adds no time, I/O, or implicit randomness.
 */
export function createGameEngine<
  Setup,
  State,
  Command extends GameCommand,
  PublicView = unknown,
  PrivateView = PublicView,
  BotObservation = PrivateView,
  Result = void,
  Failure extends GameError = GameError,
  Event = never,
  Phase extends PhaseId = PhaseId,
>(
  definition: GameDefinition<
    Setup,
    State,
    Command,
    PublicView,
    PrivateView,
    BotObservation,
    Result,
    Failure,
    Event,
    Phase
  >,
): GameEngine<
  Setup,
  State,
  Command,
  PublicView,
  PrivateView,
  BotObservation,
  Result,
  Failure,
  Event,
  Phase
> {
  const contextFor = (random: RandomSource): GameContext => ({ random });
  const timeoutContextFor = <TimeoutPhase extends Phase>(
    phase: TimeoutPhase,
    random: RandomSource,
  ): TimeoutContext<TimeoutPhase> => ({ phase, random });

  return Object.freeze({
    create(input: Setup, random: RandomSource): State {
      return definition.create(input, contextFor(random));
    },

    handle(
      state: ReadonlyState<State>,
      command: Command,
      random: RandomSource,
    ): CommandResult<State, Result, Failure, Event> {
      return definition.handle(state, command, contextFor(random));
    },

    advance(
      state: ReadonlyState<State>,
      random: RandomSource,
    ): Transition<State, Event> {
      return definition.advance(state, contextFor(random));
    },

    publicView(state: ReadonlyState<State>): PublicView {
      return definition.publicView(state);
    },

    privateView(state: ReadonlyState<State>, playerId: PlayerId): PrivateView {
      return definition.privateView(state, playerId);
    },

    botObservation(state: ReadonlyState<State>, playerId: PlayerId): BotObservation {
      return definition.botObservation(state, playerId);
    },

    timeoutCommand(
      state: ReadonlyState<State>,
      phase: Phase,
      random: RandomSource,
    ): Command | null {
      return definition.timeoutCommand(state, timeoutContextFor(phase, random));
    },
  });
}

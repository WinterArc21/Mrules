/** Stable identifier for a player in a game state or command. */
export type PlayerId = string;

/** Stable identifier for a lifecycle phase. A game may narrow this to a union. */
export type PhaseId = string;

/** Every command must expose a discriminant so a game can define a union. */
export interface GameCommand<Type extends string = string> {
  readonly type: Type;
}

/** A structured, game-defined command failure. */
export interface GameError<Code extends string = string, Details = unknown> {
  readonly code: Code;
  readonly message: string;
  readonly details?: Details;
}

/** Explicit source of random values. Values should be in the range [0, 1). */
export interface RandomSource {
  next(): number;
}

/** Dependencies available to state-changing game operations. */
export interface GameContext {
  readonly random: RandomSource;
}

/** Context for an externally reported timeout; no timer is owned by the engine. */
export interface TimeoutContext<Phase extends PhaseId = PhaseId> extends GameContext {
  readonly phase: Phase;
}

/** Shallow read-only view of state supplied to game callbacks. */
export type ReadonlyState<State> = Readonly<State>;

/** The new state and optional domain events produced by one pure step. */
export interface Transition<State, Event = never> {
  readonly state: ReadonlyState<State>;
  readonly events: readonly Event[];
}

export interface CommandSuccess<State, Result, Event = never> {
  readonly ok: true;
  readonly result: Result;
  readonly transition: Transition<State, Event>;
}

export interface CommandFailure<Failure extends GameError> {
  readonly ok: false;
  readonly error: Failure;
}

/** Typed success or failure returned by a command handler. */
export type CommandResult<
  State,
  Result,
  Failure extends GameError,
  Event = never,
> = CommandSuccess<State, Result, Event> | CommandFailure<Failure>;

/** The complete pure game contract. */
export interface GameDefinition<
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
> {
  create(input: Setup, context: GameContext): State;
  handle(
    state: ReadonlyState<State>,
    command: Command,
    context: GameContext,
  ): CommandResult<State, Result, Failure, Event>;
  advance(
    state: ReadonlyState<State>,
    context: GameContext,
  ): Transition<State, Event>;
  publicView(state: ReadonlyState<State>): PublicView;
  privateView(state: ReadonlyState<State>, playerId: PlayerId): PrivateView;
  botObservation(state: ReadonlyState<State>, playerId: PlayerId): BotObservation;
  timeoutCommand(
    state: ReadonlyState<State>,
    context: TimeoutContext<Phase>,
  ): Command | null;
}

/** A stateless adapter that exposes a definition with an explicit random source. */
export interface GameEngine<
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
> {
  create(input: Setup, random: RandomSource): State;
  handle(
    state: ReadonlyState<State>,
    command: Command,
    random: RandomSource,
  ): CommandResult<State, Result, Failure, Event>;
  advance(state: ReadonlyState<State>, random: RandomSource): Transition<State, Event>;
  publicView(state: ReadonlyState<State>): PublicView;
  privateView(state: ReadonlyState<State>, playerId: PlayerId): PrivateView;
  botObservation(state: ReadonlyState<State>, playerId: PlayerId): BotObservation;
  timeoutCommand(
    state: ReadonlyState<State>,
    phase: Phase,
    random: RandomSource,
  ): Command | null;
}

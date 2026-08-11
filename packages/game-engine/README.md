# @minority-rule/game-engine

Small, pure TypeScript contracts for a multiplayer game lifecycle.

The package does not own a clock, network connection, player store, or game
rules. A game supplies a `GameDefinition`; callers supply a `RandomSource` for
each operation that may need randomness.

## Lifecycle

`createGameEngine` is a stateless adapter around the definition:

- `create` builds the initial state.
- `handle` applies one typed command and returns either a typed result with a
  transition or a typed error.
- `advance` moves the game when the host decides it should advance.
- `publicView` returns information safe for every player.
- `privateView` returns a player-specific view.
- `botObservation` returns the input for a bot.
- `timeoutCommand` translates an external timeout signal into a command. It
  does not schedule or wait for anything.

The engine never calls `Math.random()`. `RandomSource.next()` is the only
randomness boundary, so a seeded or recorded source can be used in tests and
replays. Definitions should return a new state instead of mutating the state
they receive. `transition()` freezes its outer object and snapshots its event
array; state immutability is expressed at the API boundary with
`ReadonlyState`.

```ts
type Phase = 'lobby' | 'round'
type Command =
  | { readonly type: 'join'; readonly playerId: string }
  | { readonly type: 'vote'; readonly choice: number }

const definition: GameDefinition<Setup, State, Command, PublicView, PrivateView,
  BotObservation, VoteResult, VoteError, GameEvent, Phase> = {
  create(setup, { random }) {
    return makeInitialState(setup, random.next())
  },
  handle(state, command, { random }) {
    return applyCommand(state, command, random)
  },
  advance(state, context) {
    return transition(nextState(state, context), [])
  },
  publicView: state => makePublicView(state),
  privateView: (state, playerId) => makePrivateView(state, playerId),
  botObservation: (state, playerId) => makeBotObservation(state, playerId),
  timeoutCommand: (state, { phase }) => phase === 'round' ? { type: 'vote', choice: 0 } : null,
}

const engine = createGameEngine(definition)
const state = engine.create(setup, randomSource)
const result = engine.handle(state, command, randomSource)
```

All imports are available from the package root.

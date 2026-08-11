import { deriveSeed, SeededRandom } from './random'
import { observeForBot } from './projection'
import type {
  BotArchetype,
  BotObservation,
  GameState,
  PlayerCommand,
  Side,
} from './types'
import { MAX_WAGER, ROUND_COUNT } from './types'

export type BotCommand = PlayerCommand

export type BotStrategy = (observation: BotObservation, random: SeededRandom) => BotCommand | null

function opposite(side: Side): Side {
  return side === 'A' ? 'B' : 'A'
}

function maxWager(observation: BotObservation): number {
  return Math.min(MAX_WAGER, observation.own.tokens)
}

function forecastOrRandom(observation: BotObservation, random: SeededRandom): Side {
  return observation.own.forecast ?? random.pick(['A', 'B'] as const)
}

function likelyMinority(observation: BotObservation, random: SeededRandom): Side {
  const tally = observation.finalTally ?? observation.forecastTally
  if (tally === undefined || tally.A === tally.B) {
    return forecastOrRandom(observation, random)
  }

  return tally.A < tally.B ? 'A' : 'B'
}

function currentSide(observation: BotObservation): Side {
  return observation.own.finalSide ?? observation.own.forecast ?? 'A'
}

function makeFinal(
  observation: BotObservation,
  side: Side,
  wager: number,
  hide = false,
): BotCommand {
  return {
    type: 'final',
    playerId: observation.viewerId,
    side,
    wager: Math.max(0, Math.min(wager, maxWager(observation))),
    hide: hide && observation.own.hideAvailable,
  }
}

function shouldSwitch(observation: BotObservation, random: SeededRandom): 'stay' | 'switch' {
  const tally = observation.finalTally
  if (tally === undefined) {
    return random.boolean(0.25) ? 'switch' : 'stay'
  }

  const side = currentSide(observation)
  const currentCount = tally[side]
  const otherCount = tally[opposite(side)]
  if (currentCount > otherCount) {
    return 'switch'
  }

  return 'stay'
}

function latestVisibleEffectiveSide(observation: BotObservation): Side | undefined {
  const histories = observation.players.flatMap((player) => player.history)
  const visible = histories
    .filter((history) => history.effectiveSide !== undefined)
    .sort((left, right) => right.round - left.round)
  return visible[0]?.effectiveSide
}

function conservative(observation: BotObservation, random: SeededRandom): BotCommand | null {
  if (observation.legalActions.length === 0) {
    return null
  }

  switch (observation.phase) {
    case 'forecast':
      return { type: 'forecast', playerId: observation.viewerId, side: forecastOrRandom(observation, random) }
    case 'final':
      return makeFinal(observation, forecastOrRandom(observation, random), Math.min(1, maxWager(observation)))
    case 'switch':
      return { type: 'switch', playerId: observation.viewerId, decision: 'stay' }
    case 'finished':
      return null
  }
}

function aggressive(observation: BotObservation, random: SeededRandom): BotCommand | null {
  if (observation.legalActions.length === 0) {
    return null
  }

  switch (observation.phase) {
    case 'forecast':
      return { type: 'forecast', playerId: observation.viewerId, side: random.pick(['A', 'B'] as const) }
    case 'final':
      return makeFinal(observation, likelyMinority(observation, random), maxWager(observation), random.boolean(0.35))
    case 'switch':
      return { type: 'switch', playerId: observation.viewerId, decision: shouldSwitch(observation, random) }
    case 'finished':
      return null
  }
}

function forecastLoyalist(observation: BotObservation, random: SeededRandom): BotCommand | null {
  if (observation.legalActions.length === 0) {
    return null
  }

  switch (observation.phase) {
    case 'forecast':
      return { type: 'forecast', playerId: observation.viewerId, side: forecastOrRandom(observation, random) }
    case 'final':
      return makeFinal(observation, forecastOrRandom(observation, random), Math.min(1, maxWager(observation)))
    case 'switch':
      return { type: 'switch', playerId: observation.viewerId, decision: 'stay' }
    case 'finished':
      return null
  }
}

function bluffer(observation: BotObservation, random: SeededRandom): BotCommand | null {
  if (observation.legalActions.length === 0) {
    return null
  }

  switch (observation.phase) {
    case 'forecast':
      return { type: 'forecast', playerId: observation.viewerId, side: forecastOrRandom(observation, random) }
    case 'final': {
      const forecast = forecastOrRandom(observation, random)
      return makeFinal(
        observation,
        opposite(forecast),
        Math.min(2, maxWager(observation)),
        observation.own.hideAvailable && observation.round % 2 === 1,
      )
    }
    case 'switch':
      return {
        type: 'switch',
        playerId: observation.viewerId,
        decision: random.boolean(0.5) ? 'switch' : 'stay',
      }
    case 'finished':
      return null
  }
}

function contrarian(observation: BotObservation, random: SeededRandom): BotCommand | null {
  if (observation.legalActions.length === 0) {
    return null
  }

  switch (observation.phase) {
    case 'forecast':
      return { type: 'forecast', playerId: observation.viewerId, side: random.pick(['A', 'B'] as const) }
    case 'final':
      return makeFinal(observation, likelyMinority(observation, random), Math.min(2, maxWager(observation)))
    case 'switch':
      return { type: 'switch', playerId: observation.viewerId, decision: shouldSwitch(observation, random) }
    case 'finished':
      return null
  }
}

function patternReader(observation: BotObservation, random: SeededRandom): BotCommand | null {
  if (observation.legalActions.length === 0) {
    return null
  }

  switch (observation.phase) {
    case 'forecast':
      return { type: 'forecast', playerId: observation.viewerId, side: forecastOrRandom(observation, random) }
    case 'final': {
      const previous = latestVisibleEffectiveSide(observation)
      const side = previous === undefined ? forecastOrRandom(observation, random) : opposite(previous)
      return makeFinal(observation, side, Math.min(1, maxWager(observation)))
    }
    case 'switch':
      return { type: 'switch', playerId: observation.viewerId, decision: 'stay' }
    case 'finished':
      return null
  }
}

function closer(observation: BotObservation, random: SeededRandom): BotCommand | null {
  if (observation.legalActions.length === 0) {
    return null
  }

  switch (observation.phase) {
    case 'forecast':
      return { type: 'forecast', playerId: observation.viewerId, side: likelyMinority(observation, random) }
    case 'final':
      return makeFinal(
        observation,
        likelyMinority(observation, random),
        observation.round === ROUND_COUNT ? maxWager(observation) : Math.min(1, maxWager(observation)),
        observation.round === ROUND_COUNT && observation.own.hideAvailable,
      )
    case 'switch':
      return { type: 'switch', playerId: observation.viewerId, decision: shouldSwitch(observation, random) }
    case 'finished':
      return null
  }
}

function adaptive(observation: BotObservation, random: SeededRandom): BotCommand | null {
  if (observation.legalActions.length === 0) {
    return null
  }

  switch (observation.phase) {
    case 'forecast':
      return { type: 'forecast', playerId: observation.viewerId, side: forecastOrRandom(observation, random) }
    case 'final': {
      const roundsLeft = ROUND_COUNT - observation.round + 1
      const reserve = Math.max(0, roundsLeft - 1)
      const wager = observation.own.tokens > reserve ? maxWager(observation) : Math.min(1, maxWager(observation))
      return makeFinal(observation, likelyMinority(observation, random), wager, observation.round === ROUND_COUNT)
    }
    case 'switch':
      return { type: 'switch', playerId: observation.viewerId, decision: shouldSwitch(observation, random) }
    case 'finished':
      return null
  }
}

export function createBotStrategy(archetype: BotArchetype): BotStrategy {
  switch (archetype) {
    case 'Conservative':
      return conservative
    case 'Aggressive':
      return aggressive
    case 'Forecast Loyalist':
      return forecastLoyalist
    case 'Bluffer':
      return bluffer
    case 'Contrarian':
      return contrarian
    case 'Pattern Reader':
      return patternReader
    case 'Closer':
      return closer
    case 'Adaptive':
      return adaptive
  }
}

export function chooseBotCommand(
  observation: BotObservation,
  archetype: BotArchetype,
  seed: string | number = 0,
): BotCommand | null {
  const random = new SeededRandom(
    deriveSeed(seed, observation.viewerId, observation.round, observation.phase, archetype),
  )
  return createBotStrategy(archetype)(observation, random)
}

export function chooseBotCommandFromState(
  state: GameState,
  playerId: string,
  archetype: BotArchetype,
): BotCommand | null {
  return chooseBotCommand(observeForBot(state, playerId), archetype, state.seed)
}

export const botCommandFor = chooseBotCommandFromState
export const getBotStrategy = createBotStrategy

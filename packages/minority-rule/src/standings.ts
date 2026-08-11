import type { PlayerState, Standing } from './types'

/**
 * Sorts a copy, so ranking never changes the seat order in the game state.
 * Seat is a final deterministic tie-breaker after the required score/tokens
 * ordering.
 */
export function rankStandings(players: readonly PlayerState[]): readonly Standing[] {
  return players
    .map((player) => ({
      playerId: player.id,
      seat: player.seat,
      score: player.score,
      tokens: player.tokens,
    }))
    .sort((left, right) => {
      if (right.score !== left.score) {
        return right.score - left.score
      }

      if (right.tokens !== left.tokens) {
        return right.tokens - left.tokens
      }

      return left.seat - right.seat
    })
    .map((standing, index) => ({
      rank: index + 1,
      ...standing,
    }))
}

export const finalRankings = rankStandings

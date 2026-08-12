import { randomBytes, randomUUID } from 'node:crypto'

import {
  PROTOCOL_VERSION,
  SafeStateSchema,
  type ProtocolError,
  type SafeState,
  type SessionCredentials,
  type WsCommandEnvelope,
} from '@minority-rule/protocol'
import {
  BOT_ARCHETYPES,
  MAX_WAGER,
  PLAYER_COUNT,
  chooseBotCommand,
  createGame,
  observeForBot,
  reduce,
  type BotCommand,
  type DomainEvent,
  type GameState,
  type PlayerCommand,
  type RuleError,
} from '@minority-rule/rules'
import type { BotArchetype } from '@minority-rule/rules'

import { buildSafeState } from './projection.js'
import type {
  SessionCommand,
  SessionCommandFailure,
  SessionCommandResult,
  SessionCredentialsResult,
  SessionOptions,
  SessionProjectionSource,
  SessionSeat,
  WebSocketLike,
} from './types.js'

const DEFAULT_PHASE_TIMEOUT_MS = 8_000
const DEFAULT_BOT_DELAY_MS = 120
const MAX_REMEMBERED_COMMANDS = 4_096
const SESSION_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

type SessionErrorCode = 'not_allowed' | 'unauthenticated' | 'session_not_found'

export class SessionError extends Error {
  public constructor(
    public readonly code: SessionErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'SessionError'
  }
}

function newToken(): string {
  return randomBytes(24).toString('base64url')
}

function newPlayerId(prefix: string): string {
  return `${prefix}-${randomUUID()}`
}

function protocolError(
  code: ProtocolError['code'],
  message: string,
  commandId?: string,
  phaseId?: string,
): SessionCommandFailure {
  return {
    ok: false,
    error: {
      code,
      message,
      ...(commandId === undefined ? {} : { commandId }),
      ...(phaseId === undefined ? {} : { phaseId }),
    },
  }
}

function commandAccepted(snapshot: SafeState): SessionCommandResult {
  return { ok: true, snapshot }
}

function commandRejected(error: RuleError, commandId: string): SessionCommandFailure {
  return protocolError('command_rejected', error.message, commandId)
}

function protocolSideToRule(side: 'yes' | 'no'): 'A' | 'B' {
  return side === 'yes' ? 'A' : 'B'
}

function ruleSideToProtocol(side: 'A' | 'B'): 'yes' | 'no' {
  return side === 'A' ? 'yes' : 'no'
}

function canSend(socket: WebSocketLike): boolean {
  // ws.OPEN is 1. Test doubles do not need to provide readyState.
  return socket.readyState === undefined || socket.readyState === 1
}

function sendJson(socket: WebSocketLike, value: unknown): void {
  if (!canSend(socket)) {
    return
  }

  try {
    socket.send(JSON.stringify(value))
  } catch {
    socket.close?.(1011, 'Unable to send state')
  }
}

function timeoutPhase(game: GameState): 'forecast' | 'final' | 'switch' {
  if (game.phase === 'finished') {
    throw new Error('A finished game has no timeout phase')
  }
  return game.phase
}

function isRulePlayerCommand(command: BotCommand): command is PlayerCommand {
  return command.type === 'forecast' || command.type === 'final' || command.type === 'switch'
}

function botWager(archetype: BotArchetype, tokens: number): number {
  const desired = (() => {
    switch (archetype) {
      case 'Conservative':
      case 'Forecast Loyalist':
      case 'Pattern Reader':
        return 1
      case 'Aggressive':
      case 'Closer':
        return 3
      case 'Bluffer':
      case 'Contrarian':
        return 2
      case 'Adaptive':
        return Math.min(3, Math.max(0, tokens - 1))
    }
    return 0
  })()

  return Math.max(0, Math.min(MAX_WAGER, tokens, desired))
}

export class Session {
  public readonly id: string
  public readonly code: string
  public readonly hostPlayerId: string

  private readonly phaseTimeoutMs: number
  private readonly phaseDurationsMs: { readonly forecast?: number; readonly final?: number; readonly switch?: number }
  private phaseDeadline: number | undefined
  private phaseDurationMs: number | undefined
  private readonly botDelayMs: number
  private readonly seed: string | number
  private readonly seats: SessionSeat[]
  private readonly pendingWagers = new Map<string, number>()
  private readonly processedCommands = new Set<string>()
  private readonly scheduledBotTurns = new Set<string>()
  private readonly botTimers = new Set<ReturnType<typeof setTimeout>>()
  private queueTail: Promise<void> = Promise.resolve()
  private phaseTimer: ReturnType<typeof setTimeout> | undefined
  private botCommandNumber = 0
  private phaseNumber = 0
  private closed = false
  private lobby = true
  private game: GameState | undefined
  private revision = 0
  private phaseId: string

  public constructor(
    code: string,
    hostDisplayName: string,
    options: SessionOptions = {},
  ) {
    this.id = code
    this.code = code
    this.phaseTimeoutMs = options.phaseTimeoutMs ?? DEFAULT_PHASE_TIMEOUT_MS
    this.phaseDurationsMs = options.phaseDurationsMs ?? {}
    this.botDelayMs = options.botDelayMs ?? DEFAULT_BOT_DELAY_MS
    this.seed = options.seed ?? code

    const host = {
      playerId: newPlayerId('player'),
      seat: 1,
      displayName: hostDisplayName,
      kind: 'human' as const,
      token: newToken(),
      botArchetype: undefined,
      connected: true,
      socket: undefined,
    }
    this.seats = [host]
    this.hostPlayerId = host.playerId
    this.phaseId = `lobby-${code}`
  }

  public hostCredentials(): SessionCredentialsResult {
    const host = this.seats[0]
    if (host === undefined) {
      throw new Error('A session must have a host')
    }
    return this.credentialsAndSnapshot(host)
  }

  public snapshotFor(playerId: string): SafeState {
    const source = this.projectionSource()
    const snapshot = buildSafeState(source, playerId)
    return SafeStateSchema.parse(snapshot)
  }

  public seatForToken(token: string): SessionSeat | undefined {
    return this.seats.find((seat) => seat.token === token)
  }

  public seatForPlayer(playerId: string): SessionSeat | undefined {
    return this.seats.find((seat) => seat.playerId === playerId)
  }

  public addHuman(displayName: string): Promise<SessionCredentialsResult> {
    return this.enqueue(() => {
      if (!this.lobby) {
        throw new SessionError('not_allowed', 'This match has already started')
      }
      if (this.seats.length >= PLAYER_COUNT) {
        throw new SessionError('not_allowed', 'This lobby is full')
      }

      const seat: SessionSeat = {
        playerId: newPlayerId('player'),
        seat: this.seats.length + 1,
        displayName,
        kind: 'human',
        token: newToken(),
        botArchetype: undefined,
        connected: true,
        socket: undefined,
      }
      this.seats.push(seat)
      this.revision += 1
      this.broadcastLocked()
      return this.credentialsAndSnapshot(seat)
    })
  }

  /** Reconnect an HTTP client without requiring a WebSocket. */
  public reconnect(token: string): Promise<SessionCredentialsResult> {
    return this.enqueue(() => {
      const seat = this.seatForToken(token)
      if (seat === undefined || seat.kind !== 'human') {
        throw new SessionError('unauthenticated', 'The session token is not valid')
      }

      if (!seat.connected) {
        seat.connected = true
        if (this.game !== undefined) {
          const result = reduce(this.game, {
            type: 'connection',
            playerId: seat.playerId,
            connected: true,
          })
          if (result.error !== undefined) {
            throw new Error(result.error.message)
          }
          this.commitRuleStateLocked(this.game, result.state, result.events)
        } else {
          this.revision += 1
          this.broadcastLocked()
        }
      }

      return this.credentialsAndSnapshot(seat)
    })
  }

  public attachSocket(token: string, socket: WebSocketLike): Promise<SafeState> {
    return this.enqueue(() => {
      const seat = this.seatForToken(token)
      if (seat === undefined || seat.kind !== 'human') {
        throw new SessionError('unauthenticated', 'The session token is not valid')
      }

      const previous = seat.socket
      seat.socket = socket
      if (previous !== undefined && previous !== socket) {
        previous.close?.(4001, 'Connection replaced')
      }

      if (!seat.connected) {
        seat.connected = true
        if (this.game !== undefined) {
          const result = reduce(this.game, {
            type: 'connection',
            playerId: seat.playerId,
            connected: true,
          })
          if (result.error !== undefined) {
            throw new Error(result.error.message)
          }
          this.commitRuleStateLocked(this.game, result.state, result.events)
        } else {
          this.revision += 1
        }
      }

      this.broadcastLocked()
      return this.snapshotFor(seat.playerId)
    })
  }

  public socketClosed(playerId: string, socket: WebSocketLike): Promise<void> {
    return this.enqueue(() => {
      const seat = this.seatForPlayer(playerId)
      if (seat === undefined || seat.socket !== socket) {
        // A replaced connection may close after its replacement is active.
        return
      }

      seat.socket = undefined
      if (!seat.connected) {
        return
      }
      seat.connected = false

      if (this.game === undefined) {
        this.revision += 1
        this.broadcastLocked()
        return
      }

      const result = reduce(this.game, {
        type: 'connection',
        playerId,
        connected: false,
      })
      if (result.error !== undefined) {
        throw new Error(result.error.message)
      }
      this.commitRuleStateLocked(this.game, result.state, result.events)
    })
  }

  public handleCommand(playerId: string, command: SessionCommand): Promise<SessionCommandResult> {
    return this.enqueue(() => this.handleCommandLocked(playerId, command))
  }

  /** Authenticate the socket again inside the session queue before executing. */
  public handleSocketCommand(
    playerId: string,
    socket: WebSocketLike,
    command: SessionCommand,
  ): Promise<SessionCommandResult> {
    return this.enqueue(() => {
      const seat = this.seatForPlayer(playerId)
      if (seat?.socket !== socket) {
        return protocolError(
          'unauthenticated',
          'This WebSocket connection has been replaced',
          command.commandId,
        )
      }
      return this.handleCommandLocked(playerId, command)
    })
  }

  public startFromHttp(playerId: string): Promise<SessionCommandResult> {
    return this.enqueue(() => {
      const command: WsCommandEnvelope = {
        version: PROTOCOL_VERSION,
        type: 'command',
        commandId: `http-start-${++this.botCommandNumber}`,
        phaseId: this.phaseId,
        name: 'lobby.start',
        payload: {},
      }
      return this.handleCommandLocked(playerId, command)
    })
  }

  public close(): void {
    this.closed = true
    if (this.phaseTimer !== undefined) {
      clearTimeout(this.phaseTimer)
      this.phaseTimer = undefined
    }
    for (const timer of this.botTimers) {
      clearTimeout(timer)
    }
    this.botTimers.clear()
    for (const seat of this.seats) {
      seat.socket?.close?.(1001, 'Session closed')
      seat.socket = undefined
    }
  }

  private credentialsAndSnapshot(seat: SessionSeat): SessionCredentialsResult {
    if (seat.token === undefined) {
      throw new Error('Bots do not have session credentials')
    }
    const credentials: SessionCredentials = {
      sessionId: this.id,
      playerId: seat.playerId,
      token: seat.token,
    }
    return {
      credentials,
      snapshot: this.snapshotFor(seat.playerId),
    }
  }

  private projectionSource(): SessionProjectionSource {
    return {
      sessionId: this.id,
      revision: this.revision,
      phaseId: this.phaseId,
      phaseKind: this.phaseKind(),
      phaseDeadline: this.phaseDeadline,
      phaseDurationMs: this.phaseDurationMs,
      seats: this.seats,
      game: this.game,
      pendingWagers: this.pendingWagers,
    }
  }

  private phaseKind(): 'lobby' | 'forecast' | 'final' | 'switch' | 'finished' {
    if (this.lobby || this.game === undefined) {
      return 'lobby'
    }
    return this.game.phase
  }

  private enqueue<T>(job: () => T | Promise<T>): Promise<T> {
    const result = this.queueTail.then(job, job)
    this.queueTail = result.then(
      () => undefined,
      () => undefined,
    )
    return result
  }

  private rememberCommand(commandId: string): void {
    this.processedCommands.add(commandId)
    if (this.processedCommands.size <= MAX_REMEMBERED_COMMANDS) {
      return
    }
    const oldest = this.processedCommands.values().next().value as string | undefined
    if (oldest !== undefined) {
      this.processedCommands.delete(oldest)
    }
  }

  private handleCommandLocked(
    playerId: string,
    command: SessionCommand,
  ): SessionCommandResult {
    const seat = this.seatForPlayer(playerId)
    if (seat === undefined) {
      return protocolError('unauthenticated', 'The player seat is not valid', command.commandId)
    }
    if (!seat.connected) {
      return protocolError('not_allowed', 'This seat is disconnected', command.commandId)
    }

    if (this.processedCommands.has(command.commandId)) {
      return protocolError(
        'command_duplicate',
        'This commandId has already been processed',
        command.commandId,
        this.phaseId,
      )
    }
    this.rememberCommand(command.commandId)

    if (command.phaseId !== this.phaseId) {
      return protocolError(
        'phase_mismatch',
        'The phase changed. Refresh state before sending this command.',
        command.commandId,
        this.phaseId,
      )
    }

    if (command.name === 'lobby.start') {
      if (!this.lobby || this.game !== undefined) {
        return protocolError('not_allowed', 'The lobby is no longer waiting for a start command', command.commandId)
      }
      if (playerId !== this.hostPlayerId) {
        return protocolError('not_allowed', 'Only the host can start the lobby', command.commandId)
      }
      this.startLocked()
      return commandAccepted(this.snapshotFor(playerId))
    }

    if (this.lobby || this.game === undefined) {
      return protocolError('command_rejected', 'This command is not available in the lobby', command.commandId)
    }

    const result = this.applyPlayerCommandLocked(playerId, command)
    if (!result.ok) {
      return result
    }
    return commandAccepted(this.snapshotFor(playerId))
  }

  private applyPlayerCommandLocked(
    playerId: string,
    command: Exclude<SessionCommand, Extract<SessionCommand, { name: 'lobby.start' }>>,
  ): SessionCommandResult {
    if (command.name === 'forecast.submit') {
      const wagerError = this.validateWagerLocked(playerId, command.payload.wager)
      if (wagerError !== undefined) {
        return protocolError('command_rejected', wagerError, command.commandId)
      }

      const result = reduce(this.game as GameState, {
        type: 'forecast',
        playerId,
        side: protocolSideToRule(command.payload.side),
      })
      if (result.error !== undefined) {
        return commandRejected(result.error, command.commandId)
      }
      this.pendingWagers.set(playerId, command.payload.wager)
      this.commitRuleStateLocked(this.game as GameState, result.state, result.events)
      return commandAccepted(this.snapshotFor(playerId))
    }

    if (command.name === 'final.submit') {
      const wager = this.pendingWagers.get(playerId) ?? 0
      const result = reduce(this.game as GameState, {
        type: 'final',
        playerId,
        side: protocolSideToRule(command.payload.side),
        wager,
        hide: command.payload.useHide,
      })
      if (result.error !== undefined) {
        return commandRejected(result.error, command.commandId)
      }
      this.pendingWagers.delete(playerId)
      this.commitRuleStateLocked(this.game as GameState, result.state, result.events)
      return commandAccepted(this.snapshotFor(playerId))
    }

    const result = reduce(this.game as GameState, {
      type: 'switch',
      playerId,
      decision: command.payload.useSwitch ? 'switch' : 'stay',
    })
    if (result.error !== undefined) {
      return commandRejected(result.error, command.commandId)
    }
    this.commitRuleStateLocked(this.game as GameState, result.state, result.events)
    return commandAccepted(this.snapshotFor(playerId))
  }

  private validateWagerLocked(playerId: string, wager: number): string | undefined {
    const player = this.game?.players.find((candidate) => candidate.id === playerId)
    if (player === undefined) {
      return 'The player seat is not in the current game'
    }
    if (!Number.isSafeInteger(wager) || wager < 0 || wager > MAX_WAGER) {
      return `Wager must be an integer from 0 to ${MAX_WAGER}`
    }
    if (wager > player.tokens) {
      return 'Wager cannot exceed current tokens'
    }
    return undefined
  }

  private startLocked(): void {
    while (this.seats.length < PLAYER_COUNT) {
      const seatNumber = this.seats.length + 1
      const botNumber = this.seats.length
      const archetype = BOT_ARCHETYPES[botNumber - 1]
      if (archetype === undefined) {
        throw new Error('Not enough bot archetypes to fill the match')
      }
      this.seats.push({
        playerId: `bot-${botNumber}`,
        seat: seatNumber,
        displayName: `Bot ${botNumber} · ${archetype}`,
        kind: 'bot',
        token: undefined,
        botArchetype: archetype,
        connected: true,
        socket: undefined,
      })
    }

    const initial = createGame({
      playerIds: this.seats.map((seat) => seat.playerId),
      seed: this.seed,
    })
    this.game = {
      ...initial,
      players: initial.players.map((player) => {
        const seat = this.seatForPlayer(player.id)
        return {
          ...player,
          connected: seat?.connected ?? true,
        }
      }),
    }
    this.lobby = false
    this.phaseNumber += 1
    this.phaseId = `phase-${this.id}-${this.game.round}-${this.game.phase}-${this.phaseNumber}`
    this.revision += 1
    this.schedulePhaseTimerLocked()
    this.scheduleBotsLocked()
    this.broadcastLocked()
  }

  private consumeEventsLocked(events: readonly DomainEvent[]): void {
    for (const event of events) {
      if (event.type !== 'seat-defaulted') {
        continue
      }
      if (event.phase === 'forecast') {
        this.pendingWagers.set(event.playerId, 0)
      } else if (event.phase === 'final') {
        this.pendingWagers.delete(event.playerId)
      }
    }
  }

  private commitRuleStateLocked(
    previous: GameState,
    next: GameState,
    events: readonly DomainEvent[],
  ): void {
    this.game = next
    this.consumeEventsLocked(events)

    const phaseChanged = previous.phase !== next.phase || previous.round !== next.round
    if (phaseChanged) {
      if (previous.phase === 'final' || previous.phase === 'switch' || next.phase === 'finished') {
        this.pendingWagers.clear()
      }
      this.phaseNumber += 1
      this.phaseId = `phase-${this.id}-${next.round}-${next.phase}-${this.phaseNumber}`
    }

    this.revision += 1
    if (phaseChanged) {
      this.schedulePhaseTimerLocked()
    }
    this.scheduleBotsLocked()
    this.broadcastLocked()
  }

  private schedulePhaseTimerLocked(): void {
    if (this.closed) {
      return
    }
    if (this.phaseTimer !== undefined) {
      clearTimeout(this.phaseTimer)
      this.phaseTimer = undefined
    }
    if (this.game === undefined || this.game.phase === 'finished') {
      this.phaseDeadline = undefined
      this.phaseDurationMs = undefined
      return
    }

    const durationMs = this.phaseDurationsMs[this.game.phase] ?? this.phaseTimeoutMs
    this.phaseDurationMs = durationMs
    this.phaseDeadline = Date.now() + durationMs

    const expectedPhaseId = this.phaseId
    this.phaseTimer = setTimeout(() => {
      if (this.closed) {
        return
      }
      void this.enqueue(() => {
        if (this.closed || this.phaseId !== expectedPhaseId || this.game === undefined || this.game.phase === 'finished') {
          return
        }
        const previous = this.game
        const result = reduce(previous, {
          type: 'timeout',
          round: previous.round,
          phase: timeoutPhase(previous),
        })
        if (result.error === undefined) {
          this.commitRuleStateLocked(previous, result.state, result.events)
        }
      })
    }, durationMs)
  }

  private scheduleBotsLocked(): void {
    if (this.closed || this.game === undefined || this.game.phase === 'finished') {
      return
    }

    const expectedPhaseId = this.phaseId
    for (const seat of this.seats) {
      if (seat.kind !== 'bot' || seat.botArchetype === undefined) {
        continue
      }
      const key = `${expectedPhaseId}:${seat.playerId}`
      if (this.scheduledBotTurns.has(key)) {
        continue
      }

      const observation = observeForBot(this.game, seat.playerId)
      if (observation.legalActions.length === 0) {
        continue
      }
      this.scheduledBotTurns.add(key)
      const timer = setTimeout(() => {
        this.botTimers.delete(timer)
        if (this.closed) {
          return
        }
        void this.enqueue(() => this.runBotTurnLocked(seat.playerId, expectedPhaseId))
      }, this.botDelayMs)
      this.botTimers.add(timer)
    }
  }

  private runBotTurnLocked(playerId: string, expectedPhaseId: string): void {
    if (this.closed || this.phaseId !== expectedPhaseId || this.game === undefined || this.game.phase === 'finished') {
      return
    }
    const seat = this.seatForPlayer(playerId)
    if (seat?.kind !== 'bot' || seat.botArchetype === undefined) {
      return
    }

    const observation = observeForBot(this.game, playerId)
    const botCommand = chooseBotCommand(observation, seat.botArchetype, this.seed)
    if (botCommand === null || !isRulePlayerCommand(botCommand)) {
      return
    }

    const command = this.botEnvelope(botCommand, seat.botArchetype, observation)
    this.handleCommandLocked(playerId, command)
  }

  private botEnvelope(
    command: PlayerCommand,
    archetype: BotArchetype,
    observation: ReturnType<typeof observeForBot>,
  ): WsCommandEnvelope {
    const commandId = `bot-${++this.botCommandNumber}-${archetype.replaceAll(' ', '-')}`
    if (command.type === 'forecast') {
      const tokens = observation.own.tokens
      return {
        version: PROTOCOL_VERSION,
        type: 'command',
        commandId,
        phaseId: this.phaseId,
        name: 'forecast.submit',
        payload: {
          side: ruleSideToProtocol(command.side),
          wager: botWager(archetype, tokens),
        },
      }
    }
    if (command.type === 'final') {
      return {
        version: PROTOCOL_VERSION,
        type: 'command',
        commandId,
        phaseId: this.phaseId,
        name: 'final.submit',
        payload: {
          side: ruleSideToProtocol(command.side),
          useHide: command.hide ?? false,
        },
      }
    }
    return {
      version: PROTOCOL_VERSION,
      type: 'command',
      commandId,
      phaseId: this.phaseId,
      name: 'switch.submit',
      payload: { useSwitch: command.decision === 'switch' },
    }
  }

  private broadcastLocked(): void {
    for (const seat of this.seats) {
      if (seat.kind !== 'human' || seat.socket === undefined) {
        continue
      }
      const state = this.snapshotFor(seat.playerId)
      sendJson(seat.socket, {
        version: PROTOCOL_VERSION,
        type: 'state',
        body: state,
      })
    }
  }
}

export interface SessionStoreOptions extends SessionOptions {
  readonly codeFactory?: () => string
}

export class SessionStore {
  private readonly sessions = new Map<string, Session>()
  private readonly options: SessionStoreOptions

  public constructor(options: SessionStoreOptions = {}) {
    this.options = options
  }

  public create(displayName: string): SessionCredentialsResult {
    let code = this.options.codeFactory?.() ?? randomCode()
    while (this.sessions.has(code)) {
      code = randomCode()
    }
    const session = new Session(code, displayName, this.options)
    this.sessions.set(code, session)
    return session.hostCredentials()
  }

  public get(code: string): Session | undefined {
    return this.sessions.get(code.toUpperCase())
  }

  public join(code: string, displayName: string): Promise<SessionCredentialsResult> {
    const session = this.get(code)
    if (session === undefined) {
      return Promise.reject(new SessionError('session_not_found', 'Session code was not found'))
    }
    return session.addHuman(displayName)
  }

  public close(): void {
    for (const session of this.sessions.values()) {
      session.close()
    }
    this.sessions.clear()
  }
}

function randomCode(): string {
  const bytes = randomBytes(6)
  let code = ''
  for (const byte of bytes) {
    code += SESSION_CODE_ALPHABET[byte % SESSION_CODE_ALPHABET.length]
  }
  return code
}

export const DEFAULT_SESSION_OPTIONS = {
  phaseTimeoutMs: DEFAULT_PHASE_TIMEOUT_MS,
  botDelayMs: DEFAULT_BOT_DELAY_MS,
} as const

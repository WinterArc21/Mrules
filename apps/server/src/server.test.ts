import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'

import {
  CreateSessionResponseSchema,
  SafeStateSchema,
  WsCommandEnvelopeSchema,
  WsServerFrameSchema,
  type SafeState,
} from '@minority-rule/protocol'

import { buildServer } from './server.js'
import { SessionStore } from './session.js'
import type { WebSocketLike } from './types.js'

class FakeSocket implements WebSocketLike {
  public readonly frames: string[] = []
  public readonly closeCalls: Array<{ code: number | undefined; reason: string | undefined }> = []
  public readyState = 1

  public send(data: string): void {
    this.frames.push(data)
  }

  public close(code?: number, reason?: string): void {
    this.closeCalls.push({ code, reason })
    this.readyState = 3
  }

  public on(_event: string, _listener: (...args: readonly unknown[]) => void): void {
    // Session tests call the session lifecycle directly.
  }
}

function command(
  snapshot: SafeState,
  commandId: string,
  name: 'lobby.start' | 'forecast.submit' | 'final.submit' | 'switch.submit',
  payload: Record<string, unknown>,
) {
  const value = {
    version: 1 as const,
    type: 'command' as const,
    commandId,
    phaseId: snapshot.phase.phaseId,
    name,
    payload,
  }
  return WsCommandEnvelopeSchema.parse(value)
}

test('WebSocket upgrades, authenticates hello, and starts the lobby', async (t) => {
  const app = buildServer({
    logger: false,
    sessionOptions: { botDelayMs: 60_000, phaseTimeoutMs: 60_000 },
  })
  t.after(async () => app.close())

  const createdResponse = await app.inject({
    method: 'POST',
    url: '/api/sessions',
    payload: { version: 1, displayName: 'Socket Host' },
  })
  const created = CreateSessionResponseSchema.parse(createdResponse.json())
  await app.ready()

  const socket = await app.injectWS(`/ws?sessionId=${created.credentials.sessionId}`)
  t.after(() => socket.close())

  socket.send(JSON.stringify({
    version: 1,
    type: 'hello',
    body: { token: created.credentials.token },
  }))
  const [lobbyRaw] = await once(socket, 'message') as [Buffer]
  const lobbyFrame = WsServerFrameSchema.parse(JSON.parse(lobbyRaw.toString()))
  assert.equal(lobbyFrame.type, 'state')
  if (lobbyFrame.type !== 'state') return
  assert.equal(lobbyFrame.body.phase.kind, 'lobby')

  const start = command(lobbyFrame.body, 'socket-start', 'lobby.start', {})
  socket.send(JSON.stringify(start))
  const [startedRaw] = await once(socket, 'message') as [Buffer]
  const startedFrame = WsServerFrameSchema.parse(JSON.parse(startedRaw.toString()))
  assert.equal(startedFrame.type, 'state')
  if (startedFrame.type !== 'state') return
  assert.equal(startedFrame.body.phase.kind, 'forecast')
  assert.equal(startedFrame.body.public.players.length, 9)
})

test('HTTP creates, joins, authenticates, and starts a nine-seat lobby', async (t) => {
  const app = buildServer({
    logger: false,
    sessionOptions: { botDelayMs: 60_000, phaseTimeoutMs: 60_000 },
  })
  t.after(async () => app.close())

  const health = await app.inject({ method: 'GET', url: '/api/health' })
  assert.equal(health.statusCode, 200)
  assert.equal(health.json<{ ok: boolean }>().ok, true)

  const createdResponse = await app.inject({
    method: 'POST',
    url: '/api/sessions',
    payload: { version: 1, displayName: 'Ada' },
  })
  assert.equal(createdResponse.statusCode, 201)
  const created = CreateSessionResponseSchema.parse(createdResponse.json())
  assert.match(created.credentials.sessionId, /^[A-Z2-9]{6}$/)
  assert.equal(created.snapshot.phase.kind, 'lobby')
  assert.equal(created.snapshot.public.players.length, 1)

  const joinedResponse = await app.inject({
    method: 'POST',
    url: `/api/sessions/${created.credentials.sessionId}/join`,
    payload: { version: 1, displayName: 'Grace' },
  })
  assert.equal(joinedResponse.statusCode, 201)
  const joined = CreateSessionResponseSchema.parse(joinedResponse.json())
  assert.equal(joined.snapshot.public.players.length, 2)

  const unauthenticated = await app.inject({
    method: 'GET',
    url: `/api/sessions/${created.credentials.sessionId}/snapshot`,
  })
  assert.equal(unauthenticated.statusCode, 401)

  const authenticated = await app.inject({
    method: 'GET',
    url: `/api/sessions/${created.credentials.sessionId}/snapshot`,
    headers: { authorization: `Bearer ${created.credentials.token}` },
  })
  assert.equal(authenticated.statusCode, 200)
  SafeStateSchema.parse(authenticated.json())

  const started = await app.inject({
    method: 'POST',
    url: `/api/sessions/${created.credentials.sessionId}/command`,
    headers: { authorization: `Bearer ${created.credentials.token}` },
    payload: command(created.snapshot, 'start-1', 'lobby.start', {}),
  })
  assert.equal(started.statusCode, 200)
  const startedSnapshot = SafeStateSchema.parse(started.json().snapshot)
  assert.equal(startedSnapshot.phase.kind, 'forecast')
  assert.equal(startedSnapshot.public.players.length, 9)
  assert.ok(startedSnapshot.public.players.every((player) => !('tokens' in player)))
})

test('session serializes commands, deduplicates commandId, and keeps Hide private', async (t) => {
  const store = new SessionStore({
    codeFactory: () => 'TEST42',
    botDelayMs: 0,
    phaseTimeoutMs: 10_000,
  })
  const created = store.create('Solo')
  const session = store.get(created.credentials.sessionId)
  assert.ok(session)
  t.after(() => store.close())

  const started = await session.handleCommand(
    created.credentials.playerId,
    command(created.snapshot, 'start', 'lobby.start', {}),
  )
  assert.equal(started.ok, true)
  if (!started.ok) return

  const forecast = await session.handleCommand(
    created.credentials.playerId,
    command(started.snapshot, 'forecast-1', 'forecast.submit', { side: 'yes', wager: 1 }),
  )
  assert.equal(forecast.ok, true)
  if (!forecast.ok) return
  assert.deepEqual(forecast.snapshot.self.pending.forecast, { side: 'yes', wager: 1 })

  const duplicate = await session.handleCommand(
    created.credentials.playerId,
    command(started.snapshot, 'forecast-1', 'forecast.submit', { side: 'yes', wager: 1 }),
  )
  assert.equal(duplicate.ok, false)
  if (duplicate.ok) return
  assert.equal(duplicate.error.code, 'command_duplicate')

  let snapshot = forecast.snapshot
  let hiddenDuringReplay: SafeState | undefined
  for (let guard = 0; guard < 100 && snapshot.phase.kind !== 'finished'; guard += 1) {
    if (snapshot.phase.kind === 'forecast' && snapshot.self.pending.forecast === null) {
      const result = await session.handleCommand(
        created.credentials.playerId,
        command(snapshot, `forecast-${guard}`, 'forecast.submit', { side: 'no', wager: 0 }),
      )
      if (!result.ok) throw new Error(result.error.message)
    } else if (snapshot.phase.kind === 'final' && snapshot.self.pending.final === null) {
      const result = await session.handleCommand(
        created.credentials.playerId,
        command(snapshot, `final-${guard}`, 'final.submit', {
          side: 'no',
          useHide: snapshot.public.resolvedHistory.length === 0,
        }),
      )
      if (!result.ok) throw new Error(result.error.message)
    } else if (snapshot.phase.kind === 'switch' && snapshot.self.pending.switch === null) {
      const result = await session.handleCommand(
        created.credentials.playerId,
        command(snapshot, `switch-${guard}`, 'switch.submit', { useSwitch: false }),
      )
      if (!result.ok) throw new Error(result.error.message)
    }
    await new Promise((resolve) => setTimeout(resolve, 2))
    snapshot = session.snapshotFor(created.credentials.playerId)
    if (snapshot.public.resolvedHistory.length === 1 && hiddenDuringReplay === undefined) {
      hiddenDuringReplay = snapshot
    }
  }

  assert.ok(hiddenDuringReplay)
  const hiddenFirst = hiddenDuringReplay.public.resolvedHistory[0]
  assert.ok(hiddenFirst)
  assert.ok(hiddenFirst.results.some((result) => result.abilities.hide.used && result.effectiveSide === 'hidden'))
  assert.equal(snapshot.phase.kind, 'finished')
  assert.equal(snapshot.public.resolvedHistory.length, 8)
  assert.equal(snapshot.public.finalRankings?.length, 9)
  const finalRankings = snapshot.public.finalRankings ?? []
  assert.deepEqual(finalRankings.map((standing) => standing.rank), [1, 2, 3, 4, 5, 6, 7, 8, 9])
  assert.equal(new Set(finalRankings.map((standing) => standing.playerId)).size, 9)
  for (let index = 1; index < finalRankings.length; index += 1) {
    const previous = finalRankings[index - 1]!
    const current = finalRankings[index]!
    assert.ok(previous.score > current.score || (previous.score === current.score && previous.tokens >= current.tokens))
  }
  const first = snapshot.public.resolvedHistory[0]
  assert.ok(first)
  assert.ok(first.results.every((result) => result.forecast.wager >= 0))
  assert.ok(first.results.every((result) => result.abilities.hide.used === true || result.effectiveSide !== 'hidden'))
  assert.ok(first.results.some((result) => result.abilities.hide.used && result.effectiveSide !== 'hidden'))
})

test('replaced sockets lose command authority and stale phases are rejected', async (t) => {
  const store = new SessionStore({
    codeFactory: () => 'REPL01',
    botDelayMs: 60_000,
    phaseTimeoutMs: 60_000,
  })
  const created = store.create('Host')
  const session = store.get(created.credentials.sessionId)
  assert.ok(session)
  t.after(() => store.close())

  const first = new FakeSocket()
  await session.attachSocket(created.credentials.token, first)
  const second = new FakeSocket()
  const lobby = await session.attachSocket(created.credentials.token, second)
  assert.equal(first.closeCalls[0]?.code, 4001)

  const oldSocketResult = await session.handleSocketCommand(
    created.credentials.playerId,
    first,
    command(lobby, 'old-socket-command', 'lobby.start', {}),
  )
  assert.equal(oldSocketResult.ok, false)
  if (!oldSocketResult.ok) assert.equal(oldSocketResult.error.code, 'unauthenticated')

  const started = await session.handleSocketCommand(
    created.credentials.playerId,
    second,
    command(lobby, 'start-current', 'lobby.start', {}),
  )
  assert.equal(started.ok, true)
  if (!started.ok) return

  await session.socketClosed(created.credentials.playerId, first)
  assert.equal(session.seatForPlayer(created.credentials.playerId)?.connected, true)

  const stale = await session.handleSocketCommand(
    created.credentials.playerId,
    second,
    command(lobby, 'stale-command', 'lobby.start', {}),
  )
  assert.equal(stale.ok, false)
  if (!stale.ok) {
    assert.equal(stale.error.code, 'phase_mismatch')
    assert.equal(stale.error.phaseId, started.snapshot.phase.phaseId)
  }
})

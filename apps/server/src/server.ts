import websocket from '@fastify/websocket'
import Fastify, {
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
} from 'fastify'
import {
  CreateSessionRequestSchema,
  CreateSessionResponseSchema,
  HttpErrorResponseSchema,
  JoinSessionRequestSchema,
  JoinSessionResponseSchema,
  PROTOCOL_VERSION,
  WsCommandEnvelopeSchema,
  WsErrorFrameSchema,
  WsHelloFrameSchema,
  type ProtocolError,
} from '@minority-rule/protocol'
import { z } from 'zod'

import {
  SessionError,
  SessionStore,
  type SessionStoreOptions,
} from './session.js'
import type {
  SessionCommandResult,
  SessionOptions,
  WebSocketLike,
} from './types.js'

const SessionCodeParamsSchema = z.object({ sessionId: z.string().min(1) })

const QuerySchema = z.object({
  sessionId: z.string().min(1).optional(),
  code: z.string().min(1).optional(),
})

const ReconnectRequestSchema = z.object({
  version: z.literal(PROTOCOL_VERSION),
  token: z.string().min(1).max(128).regex(/^\S+$/),
}).strict()

const HttpStartRequestSchema = z.object({
  version: z.literal(PROTOCOL_VERSION).optional(),
}).strict()

type CodeParams = z.infer<typeof SessionCodeParamsSchema>

export interface ServerOptions {
  readonly store?: SessionStore
  readonly sessionOptions?: SessionStoreOptions & SessionOptions
  readonly logger?: boolean
}

function errorBody(
  code: ProtocolError['code'],
  message: string,
  commandId?: string,
  phaseId?: string,
): ProtocolError {
  return {
    code,
    message,
    ...(commandId === undefined ? {} : { commandId }),
    ...(phaseId === undefined ? {} : { phaseId }),
  }
}

function sendHttpError(
  reply: FastifyReply,
  statusCode: number,
  error: ProtocolError,
): FastifyReply {
  const body = HttpErrorResponseSchema.parse({ version: PROTOCOL_VERSION, error })
  return reply.code(statusCode).send(body)
}

function sessionErrorStatus(error: SessionError): number {
  switch (error.code) {
    case 'session_not_found':
      return 404
    case 'unauthenticated':
      return 401
    case 'not_allowed':
      return 409
  }
}

function requestParams(request: FastifyRequest): CodeParams | undefined {
  const parsed = SessionCodeParamsSchema.safeParse(request.params)
  return parsed.success ? parsed.data : undefined
}

function queryValue(request: FastifyRequest): z.infer<typeof QuerySchema> {
  const parsed = QuerySchema.safeParse(request.query)
  return parsed.success ? parsed.data : {}
}

function tokenFromRequest(request: FastifyRequest): string | undefined {
  const authorization = request.headers.authorization
  if (authorization?.startsWith('Bearer ')) {
    return authorization.slice('Bearer '.length).trim() || undefined
  }
  const headerToken = request.headers['x-session-token']
  if (typeof headerToken === 'string' && headerToken.length > 0) {
    return headerToken
  }
  return undefined
}

function parseMessageBody(value: unknown): unknown {
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as unknown
    } catch {
      return undefined
    }
  }
  if (Buffer.isBuffer(value)) {
    try {
      return JSON.parse(value.toString('utf8')) as unknown
    } catch {
      return undefined
    }
  }
  if (value instanceof ArrayBuffer) {
    try {
      return JSON.parse(Buffer.from(value).toString('utf8')) as unknown
    } catch {
      return undefined
    }
  }
  return value
}

function commandIdFromUnknown(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null || !('commandId' in value)) {
    return undefined
  }
  const commandId = value.commandId
  return typeof commandId === 'string' && commandId.trim().length > 0 ? commandId : undefined
}

function phaseIdFromUnknown(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null || !('phaseId' in value)) {
    return undefined
  }
  const phaseId = value.phaseId
  return typeof phaseId === 'string' && phaseId.trim().length > 0 ? phaseId : undefined
}

function sendSocketError(
  socket: WebSocketLike,
  error: ProtocolError,
): void {
  const frame = WsErrorFrameSchema.parse({
    version: PROTOCOL_VERSION,
    type: 'error',
    body: error,
  })
  try {
    socket.send(JSON.stringify(frame))
  } catch {
    socket.close?.(1011, 'Unable to send error')
  }
}

function sendCommandResult(socket: WebSocketLike, result: SessionCommandResult): void {
  if (result.ok) {
    return
  }
  sendSocketError(socket, result.error)
}

function displayNameFromCreateBody(body: unknown): string | undefined {
  const parsed = CreateSessionRequestSchema.safeParse(body)
  return parsed.success ? parsed.data.displayName.trim() : undefined
}

function displayNameFromJoinBody(body: unknown, sessionId: string): string | undefined {
  const direct = CreateSessionRequestSchema.safeParse(body)
  if (direct.success) {
    return direct.data.displayName.trim()
  }
  const full = JoinSessionRequestSchema.safeParse(body)
  if (full.success && full.data.sessionId.toUpperCase() === sessionId.toUpperCase()) {
    return full.data.displayName.trim()
  }
  return undefined
}

function parseCodeJoinBody(body: unknown): { code: string; displayName: string } | undefined {
  if (typeof body !== 'object' || body === null) {
    return undefined
  }
  const record = body as Record<string, unknown>
  const version = record.version
  const displayName = record.displayName
  const code = record.code ?? record.sessionId
  if (version !== PROTOCOL_VERSION || typeof displayName !== 'string' || typeof code !== 'string') {
    return undefined
  }
  const parsed = CreateSessionRequestSchema.safeParse({ version, displayName })
  if (!parsed.success) {
    return undefined
  }
  return { code, displayName: parsed.data.displayName.trim() }
}

function registerWebSocketRoute(app: FastifyInstance, path: string): void {
  app.get(path, { websocket: true }, (socket, request) => {
    const ws = socket as unknown as WebSocketLike
    const query = queryValue(request)
    const routeSessionId = requestParams(request)?.sessionId
    const sessionId = query.sessionId ?? query.code ?? routeSessionId
    const session = sessionId === undefined ? undefined : app.sessionStore.get(sessionId)
    let playerId: string | undefined
    let helloSeen = false
    let messageChain: Promise<void> = Promise.resolve()

    const closeUnauthorized = (message: string): void => {
      sendSocketError(ws, errorBody('unauthenticated', message))
      ws.close?.(1008, 'Authentication required')
    }

    const handleMessage = async (raw: unknown): Promise<void> => {
      const body = parseMessageBody(raw)
      if (!helloSeen) {
        helloSeen = true
        const hello = WsHelloFrameSchema.safeParse(body)
        if (!hello.success) {
          closeUnauthorized('The first WebSocket frame must be a hello frame with a token body')
          return
        }
        if (session === undefined) {
          closeUnauthorized('Session code was not found')
          return
        }
        const seat = session.seatForToken(hello.data.body.token)
        if (seat === undefined || seat.kind !== 'human') {
          closeUnauthorized('The session token is not valid')
          return
        }
        try {
          playerId = seat.playerId
          await session.attachSocket(hello.data.body.token, ws)
        } catch (error) {
          playerId = undefined
          if (error instanceof SessionError) {
            closeUnauthorized(error.message)
          } else {
            sendSocketError(ws, errorBody('internal_error', 'The session could not attach this connection'))
            ws.close?.(1011, 'Session error')
          }
        }
        return
      }

      if (session === undefined || playerId === undefined) {
        closeUnauthorized('Send a valid hello frame before commands')
        return
      }

      const command = WsCommandEnvelopeSchema.safeParse(body)
      if (!command.success) {
        sendSocketError(ws, errorBody(
          'invalid_request',
          'The command frame is invalid',
          commandIdFromUnknown(body),
          phaseIdFromUnknown(body),
        ))
        return
      }

      const result = await session.handleSocketCommand(playerId, ws, command.data)
      sendCommandResult(ws, result)
    }

    ws.on('message', (raw: unknown) => {
      messageChain = messageChain
        .then(() => handleMessage(raw))
        .catch(() => {
          sendSocketError(ws, errorBody('internal_error', 'The WebSocket message could not be processed'))
        })
    })
    ws.on('close', () => {
      if (session !== undefined && playerId !== undefined) {
        void session.socketClosed(playerId, ws)
      }
    })
    ws.on('error', () => {
      if (session !== undefined && playerId !== undefined) {
        void session.socketClosed(playerId, ws)
      }
    })
  })
}

export function buildServer(options: ServerOptions = {}): FastifyInstance {
  const app = Fastify({ logger: options.logger ?? false })
  const store = options.store ?? new SessionStore(options.sessionOptions)
  app.decorate('sessionStore', store)

  app.register(websocket)

  app.get('/api/health', async () => ({
    ok: true,
    status: 'ok',
    version: PROTOCOL_VERSION,
  }))

  const createSession = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<FastifyReply> => {
    const displayName = displayNameFromCreateBody(request.body)
    if (displayName === undefined) {
      return sendHttpError(reply, 400, errorBody('invalid_request', 'Expected version 1 and a displayName'))
    }
    try {
      const result = store.create(displayName)
      const body = CreateSessionResponseSchema.parse({
        version: PROTOCOL_VERSION,
        credentials: result.credentials,
        snapshot: result.snapshot,
      })
      return reply.code(201).send(body)
    } catch {
      return sendHttpError(reply, 500, errorBody('internal_error', 'The session could not be created'))
    }
  }

  app.post('/api/sessions', createSession)
  app.post('/api/session', createSession)

  const joinSession = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<FastifyReply> => {
    const params = requestParams(request)
    const displayName = params === undefined
      ? undefined
      : displayNameFromJoinBody(request.body, params.sessionId)
    if (params === undefined || displayName === undefined) {
      return sendHttpError(reply, 400, errorBody('invalid_request', 'Expected version 1, a session code, and a displayName'))
    }
    try {
      const result = await store.join(params.sessionId, displayName)
      const body = JoinSessionResponseSchema.parse({
        version: PROTOCOL_VERSION,
        credentials: result.credentials,
        snapshot: result.snapshot,
      })
      return reply.code(201).send(body)
    } catch (error) {
      if (error instanceof SessionError) {
        return sendHttpError(reply, sessionErrorStatus(error), errorBody(error.code, error.message))
      }
      return sendHttpError(reply, 500, errorBody('internal_error', 'The player could not join'))
    }
  }

  app.post('/api/sessions/:sessionId/join', joinSession)
  app.post('/api/session/:sessionId/join', joinSession)

  const joinByCode = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<FastifyReply> => {
    const parsed = parseCodeJoinBody(request.body)
    if (parsed === undefined) {
      return sendHttpError(reply, 400, errorBody('invalid_request', 'Expected version 1, code, and displayName'))
    }
    try {
      const result = await store.join(parsed.code, parsed.displayName)
      const body = JoinSessionResponseSchema.parse({
        version: PROTOCOL_VERSION,
        credentials: result.credentials,
        snapshot: result.snapshot,
      })
      return reply.code(201).send(body)
    } catch (error) {
      if (error instanceof SessionError) {
        return sendHttpError(reply, sessionErrorStatus(error), errorBody(error.code, error.message))
      }
      return sendHttpError(reply, 500, errorBody('internal_error', 'The player could not join'))
    }
  }

  app.post('/api/sessions/join', joinByCode)
  app.post('/api/session/join', joinByCode)

  const snapshot = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<FastifyReply> => {
    const params = requestParams(request)
    if (params === undefined) {
      return sendHttpError(reply, 400, errorBody('invalid_request', 'A session code is required'))
    }
    const session = store.get(params.sessionId)
    if (session === undefined) {
      return sendHttpError(reply, 404, errorBody('session_not_found', 'Session code was not found'))
    }
    const token = tokenFromRequest(request)
    const seat = token === undefined ? undefined : session.seatForToken(token)
    if (seat === undefined || seat.kind !== 'human') {
      return sendHttpError(reply, 401, errorBody('unauthenticated', 'A valid session token is required'))
    }
    try {
      return reply.send(session.snapshotFor(seat.playerId))
    } catch {
      return sendHttpError(reply, 500, errorBody('internal_error', 'The snapshot could not be created'))
    }
  }

  app.get('/api/sessions/:sessionId', snapshot)
  app.get('/api/sessions/:sessionId/snapshot', snapshot)
  app.get('/api/session/:sessionId', snapshot)
  app.get('/api/session/:sessionId/snapshot', snapshot)

  const reconnect = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<FastifyReply> => {
    const params = requestParams(request)
    const body = ReconnectRequestSchema.safeParse(request.body)
    if (params === undefined) {
      return sendHttpError(reply, 400, errorBody('invalid_request', 'Expected version 1 and a session token'))
    }
    if (!body.success) {
      return sendHttpError(reply, 400, errorBody('invalid_request', 'Expected version 1 and a session token'))
    }
    const session = store.get(params.sessionId)
    if (session === undefined) {
      return sendHttpError(reply, 404, errorBody('session_not_found', 'Session code was not found'))
    }
    try {
      const result = await session.reconnect(body.data.token)
      return reply.send({ version: PROTOCOL_VERSION, ...result })
    } catch (error) {
      if (error instanceof SessionError) {
        return sendHttpError(reply, sessionErrorStatus(error), errorBody(error.code, error.message))
      }
      return sendHttpError(reply, 500, errorBody('internal_error', 'The player could not reconnect'))
    }
  }

  app.post('/api/sessions/:sessionId/reconnect', reconnect)
  app.post('/api/session/:sessionId/reconnect', reconnect)

  const start = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<FastifyReply> => {
    const params = requestParams(request)
    const body = HttpStartRequestSchema.safeParse(request.body ?? {})
    if (params === undefined || !body.success) {
      return sendHttpError(reply, 400, errorBody('invalid_request', 'Expected version 1'))
    }
    const session = store.get(params.sessionId)
    if (session === undefined) {
      return sendHttpError(reply, 404, errorBody('session_not_found', 'Session code was not found'))
    }
    const token = tokenFromRequest(request)
    const seat = token === undefined ? undefined : session.seatForToken(token)
    if (seat === undefined || seat.kind !== 'human') {
      return sendHttpError(reply, 401, errorBody('unauthenticated', 'A valid session token is required'))
    }
    try {
      const result = await session.startFromHttp(seat.playerId)
      if (!result.ok) {
        return sendHttpError(reply, result.error.code === 'phase_mismatch' ? 409 : 400, result.error)
      }
      return reply.send({ version: PROTOCOL_VERSION, snapshot: result.snapshot })
    } catch (error) {
      if (error instanceof SessionError) {
        return sendHttpError(reply, sessionErrorStatus(error), errorBody(error.code, error.message))
      }
      return sendHttpError(reply, 500, errorBody('internal_error', 'The match could not start'))
    }
  }

  app.post('/api/sessions/:sessionId/start', start)
  app.post('/api/session/:sessionId/start', start)

  const command = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<FastifyReply> => {
    const params = requestParams(request)
    if (params === undefined) {
      return sendHttpError(reply, 400, errorBody('invalid_request', 'A session code is required'))
    }
    const session = store.get(params.sessionId)
    if (session === undefined) {
      return sendHttpError(reply, 404, errorBody('session_not_found', 'Session code was not found'))
    }
    const token = tokenFromRequest(request)
    const seat = token === undefined ? undefined : session.seatForToken(token)
    if (seat === undefined || seat.kind !== 'human') {
      return sendHttpError(reply, 401, errorBody('unauthenticated', 'A valid session token is required'))
    }
    const parsed = WsCommandEnvelopeSchema.safeParse(request.body)
    if (!parsed.success) {
      return sendHttpError(reply, 400, errorBody('invalid_request', 'The command frame is invalid'))
    }
    const result = await session.handleCommand(seat.playerId, parsed.data)
    if (!result.ok) {
      return sendHttpError(reply, result.error.code === 'phase_mismatch' ? 409 : 400, result.error)
    }
    return reply.send({ version: PROTOCOL_VERSION, snapshot: result.snapshot })
  }

  app.post('/api/sessions/:sessionId/command', command)
  app.post('/api/session/:sessionId/command', command)

  // Register websocket routes after the plugin has loaded. The plugin's
  // onRoute hook must see these routes or Fastify calls them as HTTP handlers.
  app.register(async (websocketRoutes) => {
    registerWebSocketRoute(websocketRoutes, '/ws')
    registerWebSocketRoute(websocketRoutes, '/ws/:sessionId')
  })

  app.setErrorHandler((error, _request, reply) => {
    if (reply.sent) {
      return
    }
    app.log.error(error)
    return sendHttpError(reply, 500, errorBody('internal_error', 'The request could not be processed'))
  })

  app.addHook('onClose', async () => {
    store.close()
  })

  return app
}

declare module 'fastify' {
  interface FastifyInstance {
    sessionStore: SessionStore
  }
}

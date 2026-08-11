import {
  PROTOCOL_VERSION,
  parseHttpError,
  parseHttpSuccess,
  parseServerFrame,
  type SafeState,
  type SessionCommand,
  type SessionCredentials,
  type WsCommand,
} from './protocol'

export type ConnectionStatus = 'idle' | 'connecting' | 'online' | 'reconnecting' | 'offline'

export interface ClientSnapshot {
  readonly state: SafeState | null
  readonly credentials: SessionCredentials | null
  readonly status: ConnectionStatus
  readonly error: string | null
}

export interface SessionClientLike {
  getSnapshot(): ClientSnapshot
  subscribe(listener: () => void): () => void
  connect(): void
  createSession(displayName: string): Promise<void>
  joinSession(sessionId: string, displayName: string): Promise<void>
  sendCommand(command: SessionCommand): boolean
  reset(): void
}

const CREDENTIALS_KEY = 'minority-rule.credentials.v1'
const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api'

function trimSlash(value: string): string {
  return value.replace(/\/+$/, '')
}

function readStoredCredentials(): SessionCredentials | null {
  try {
    const raw = window.localStorage.getItem(CREDENTIALS_KEY)
    if (raw === null) {
      return null
    }
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) {
      return null
    }
    const record = parsed as Record<string, unknown>
    if (typeof record.sessionId !== 'string' || typeof record.playerId !== 'string' || typeof record.token !== 'string') {
      return null
    }
    return { sessionId: record.sessionId, playerId: record.playerId, token: record.token }
  } catch {
    return null
  }
}

function storeCredentials(credentials: SessionCredentials | null): void {
  try {
    if (credentials === null) {
      window.localStorage.removeItem(CREDENTIALS_KEY)
    } else {
      window.localStorage.setItem(CREDENTIALS_KEY, JSON.stringify(credentials))
    }
  } catch {
    // Storage can be disabled in private browser contexts. The live session still works.
  }
}

function commandId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `command-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

function toErrorMessage(response: Response, body: unknown): string {
  const protocolError = parseHttpError(body)
  if (protocolError !== null) {
    return protocolError.error.message
  }
  return `${response.status} ${response.statusText || 'Request failed'}`
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text()
  if (text.trim() === '') {
    return null
  }
  try {
    return JSON.parse(text) as unknown
  } catch {
    return null
  }
}

function isNotFound(response: Response): boolean {
  return response.status === 404 || response.status === 405
}

export class SessionClient implements SessionClientLike {
  private listeners = new Set<() => void>()

  private socket: WebSocket | null = null

  private reconnectTimer: number | null = null

  private reconnectAttempt = 0

  private socketPathIndex = 0

  private manuallyClosed = false

  private outbound: WsCommand[] = []

  private sequence = 0

  private snapshot: ClientSnapshot

  public constructor() {
    const credentials = readStoredCredentials()
    this.snapshot = {
      state: null,
      credentials,
      status: credentials === null ? 'idle' : 'connecting',
      error: null,
    }
  }

  public getSnapshot(): ClientSnapshot {
    return this.snapshot
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  public connect(): void {
    if (this.snapshot.credentials === null || this.manuallyClosed) {
      return
    }
    if (this.socket !== null && (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)) {
      return
    }
    this.clearReconnectTimer()
    this.setSnapshot({ status: this.reconnectAttempt > 0 ? 'reconnecting' : 'connecting', error: null })
    this.openSocket(this.socketPathIndex)
  }

  public async createSession(displayName: string): Promise<void> {
    const cleanName = displayName.trim()
    if (cleanName.length === 0) {
      throw new Error('Enter a display name first.')
    }
    this.closeSocket()
    this.manuallyClosed = false
    this.setSnapshot({ status: 'connecting', error: null })
    const response = await this.postSession(['/sessions'], { version: PROTOCOL_VERSION, displayName: cleanName })
    this.acceptSession(response)
  }

  public async joinSession(sessionId: string, displayName: string): Promise<void> {
    const cleanSessionId = sessionId.trim()
    const cleanName = displayName.trim()
    if (cleanSessionId.length === 0) {
      throw new Error('Enter a session code first.')
    }
    if (cleanName.length === 0) {
      throw new Error('Enter a display name first.')
    }
    this.closeSocket()
    this.manuallyClosed = false
    this.setSnapshot({ status: 'connecting', error: null })
    const encoded = encodeURIComponent(cleanSessionId)
    const response = await this.postSession(
      [`/sessions/${encoded}/join`, `/sessions/${encoded}/participants`],
      { version: PROTOCOL_VERSION, sessionId: cleanSessionId, displayName: cleanName },
    )
    this.acceptSession(response)
  }

  public sendCommand(command: SessionCommand): boolean {
    const phaseId = this.snapshot.state?.phase.phaseId
    if (phaseId === undefined) {
      return false
    }

    const frame = {
      version: PROTOCOL_VERSION,
      type: 'command' as const,
      commandId: `${commandId()}-${this.sequence++}`,
      phaseId,
      name: command.name,
      payload: command.payload,
    } as WsCommand
    this.outbound = [...this.outbound, frame]
    this.flushOutbound()
    this.setSnapshot({ error: null })
    return true
  }

  public reset(): void {
    this.manuallyClosed = true
    this.clearReconnectTimer()
    this.closeSocket()
    this.outbound = []
    this.reconnectAttempt = 0
    storeCredentials(null)
    this.snapshot = { state: null, credentials: null, status: 'idle', error: null }
    this.notify()
  }

  private async postSession(paths: readonly string[], body: object): Promise<{ snapshot: SafeState; credentials: SessionCredentials }> {
    let lastResponse: Response | null = null
    for (const path of paths) {
      const response = await fetch(this.apiUrl(path), {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(body),
      })
      lastResponse = response
      const parsed = await readJson(response)
      if (response.ok) {
        const success = parseHttpSuccess(parsed)
        if (success === null) {
          throw new Error('The server returned an invalid session snapshot.')
        }
        return { snapshot: success.snapshot, credentials: success.credentials }
      }
      if (!isNotFound(response)) {
        throw new Error(toErrorMessage(response, parsed))
      }
    }
    throw new Error(lastResponse === null ? 'The session endpoint is unavailable.' : `Session endpoint not found (${lastResponse.status}).`)
  }

  private acceptSession(response: { snapshot: SafeState; credentials: SessionCredentials }): void {
    this.snapshot = {
      state: response.snapshot,
      credentials: response.credentials,
      status: 'connecting',
      error: null,
    }
    storeCredentials(response.credentials)
    this.reconnectAttempt = 0
    this.socketPathIndex = 0
    this.notify()
    this.connect()
  }

  private openSocket(pathIndex: number): void {
    const credentials = this.snapshot.credentials
    if (credentials === null || typeof WebSocket === 'undefined') {
      this.setSnapshot({ status: 'offline', error: 'WebSocket is not available in this browser.' })
      return
    }

    const paths = this.socketPaths(credentials.sessionId)
    const path = paths[pathIndex]
    if (path === undefined) {
      this.scheduleReconnect('No compatible WebSocket endpoint responded.')
      return
    }

    let socket: WebSocket
    try {
      socket = new WebSocket(this.websocketUrl(path))
    } catch (error) {
      this.handleSocketFailure(error instanceof Error ? error.message : 'Unable to open WebSocket.')
      return
    }
    this.socket = socket
    let opened = false

    socket.addEventListener('open', () => {
      opened = true
      this.socketPathIndex = pathIndex
      this.reconnectAttempt = 0
      this.setSnapshot({ status: 'online', error: null })
      const hello = {
        version: PROTOCOL_VERSION,
        type: 'hello' as const,
        body: { token: credentials.token },
      }
      socket.send(JSON.stringify(hello))
      this.flushOutbound()
    })

    socket.addEventListener('message', (event) => {
      let value: unknown
      try {
        value = JSON.parse(String(event.data)) as unknown
      } catch {
        this.setSnapshot({ error: 'The server sent malformed JSON.' })
        return
      }
      const frame = parseServerFrame(value)
      if (frame === null) {
        this.setSnapshot({ error: 'The server sent an invalid protocol frame.' })
        return
      }
      if (frame.type === 'state') {
        const currentRevision = this.snapshot.state?.revision ?? -1
        if (frame.body.revision >= currentRevision) {
          this.setSnapshot({ state: frame.body, error: null })
        }
        return
      }
      this.setSnapshot({ error: frame.body.message })
    })

    socket.addEventListener('error', () => {
      if (!opened && pathIndex < paths.length - 1) {
        this.socketPathIndex = pathIndex + 1
      }
      this.handleSocketFailure('Connection interrupted.')
    })

    socket.addEventListener('close', () => {
      if (this.socket === socket) {
        this.socket = null
      }
      if (this.manuallyClosed) {
        return
      }
      if (!opened && pathIndex < paths.length - 1) {
        this.socketPathIndex = pathIndex + 1
        window.setTimeout(() => this.openSocket(this.socketPathIndex), 150)
        return
      }
      this.scheduleReconnect('Connection lost. Retrying…')
    })
  }

  private flushOutbound(): void {
    if (this.socket === null || this.socket.readyState !== WebSocket.OPEN || this.outbound.length === 0) {
      return
    }
    const pending = this.outbound
    this.outbound = []
    for (const frame of pending) {
      this.socket.send(JSON.stringify(frame))
    }
  }

  private handleSocketFailure(message: string): void {
    if (this.manuallyClosed) {
      return
    }
    this.setSnapshot({ status: 'reconnecting', error: message })
  }

  private scheduleReconnect(message: string): void {
    if (this.manuallyClosed || this.snapshot.credentials === null || this.reconnectTimer !== null) {
      return
    }
    this.reconnectAttempt += 1
    const delay = Math.min(15_000, 500 * 2 ** Math.min(this.reconnectAttempt - 1, 5))
    this.setSnapshot({ status: 'reconnecting', error: message })
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null
      this.connect()
    }, delay)
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
  }

  private closeSocket(): void {
    if (this.socket !== null) {
      this.socket.close()
      this.socket = null
    }
  }

  private apiUrl(path: string): string {
    return `${trimSlash(API_BASE)}${path}`
  }

  private socketPaths(sessionId: string): string[] {
    const encoded = encodeURIComponent(sessionId)
    return [`/ws?sessionId=${encoded}`]
  }

  private websocketUrl(path: string): string {
    const url = new URL(path, window.location.origin)
    url.protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    return url.toString()
  }

  private setSnapshot(update: Partial<ClientSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...update }
    this.notify()
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener()
    }
  }
}

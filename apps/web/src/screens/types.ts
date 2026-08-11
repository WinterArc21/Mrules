import type { ReactNode } from 'react'

import type { ClientSnapshot, SessionClientLike } from '../transport'
import type { DisplaySide, SafeState, SessionCommand } from '../protocol'

export interface ScreenActions {
  readonly client: SessionClientLike
  readonly snapshotStatus: ClientSnapshot['status']
  readonly actionError: string | null
  readonly forecastSide: DisplaySide
  readonly wager: number
  readonly finalSide: DisplaySide
  readonly useHide: boolean
  readonly useSwitch: boolean
  readonly onForecastSide: (side: DisplaySide) => void
  readonly onWager: (wager: number) => void
  readonly onFinalSide: (side: DisplaySide) => void
  readonly onUseHide: (value: boolean) => void
  readonly onUseSwitch: (value: boolean) => void
  readonly onSend: (command: SessionCommand) => void
  readonly onShowPrimer: () => void
}

export interface ScreenProps {
  readonly state: SafeState
  readonly actions: ScreenActions
}

export interface GameScreenProps extends ScreenProps {
  readonly demoMode: boolean
}

export interface ScreenFrameProps {
  readonly state: SafeState
  readonly children: ReactNode
}

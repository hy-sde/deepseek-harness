/** Composes viewport operations, reading policy, and history navigation for a native Chat occurrence. */
import type { TranscriptViewMode } from '../../chat-settings.ts'
import type { ChatSnapshot } from '../contract/snapshot.ts'
import type { ChatViewSlotProps } from '../contract/slots.ts'
import { ChatNavigation, type ChatNavigationInput } from './use-chat-navigation.ts'
import { ChatReading, type ChatReadingState } from './use-chat-reading.ts'
import { ChatViewport } from './use-chat-viewport.ts'
import { ScrollFollow } from './use-scroll-follow.ts'
import type { FlowMotionRows } from './flow-motion.ts'

/** Committed content and Session operations used to reconcile scroll ownership. */
export interface ChatScrollInput extends ChatNavigationInput {
  readonly chatScroll: ChatViewSlotProps['chatScroll']
  readonly order: readonly string[]
  readonly lastKey: string | null
  readonly lastIsUser: boolean
  readonly steeringId: string | null
  readonly submissionId: string | null
  readonly submissionSteers: boolean
  readonly running: boolean
  readonly deferCompletedTurns: boolean
  readonly transcriptView: TranscriptViewMode
  readonly loadedTurns: ReturnType<ChatSnapshot['navigation']['items']>
}

export interface ChatScrollState extends ChatReadingState {
  readonly busyTurn: number | null
  readonly historyInputHeld: boolean
  readonly historyProcessing: boolean
  readonly historyPending: boolean
}

/** Native mount owns DOM resources; commit runs after the corresponding content has landed. */
export class ChatScrollController {
  readonly viewport = new ChatViewport()
  readonly reading: ChatReading
  readonly navigation: ChatNavigation
  readonly motion: FlowMotionRows = this.viewport.motion
  private list: HTMLDivElement | null = null
  private column: HTMLDivElement | null = null
  private mounted = false
  private opened = false
  private applied: ChatScrollInput | null = null
  private state: ChatScrollState
  private disconnect: (() => void) | null = null
  private cancelViewReset: (() => void) | null = null

  constructor(private input: ChatScrollInput, private readonly onChange: (state: ChatScrollState) => void) {
    this.state = {
      initialized: false, followingTail: input.chatScroll.read() === null,
      activeTurn: input.loadedTurns.at(-1)?.turn ?? null, busyTurn: null,
      historyInputHeld: false, historyPending: false, historyProcessing: false,
    }
    this.reading = new ChatReading(this.viewport, input.chatScroll, this.state,
      state => this.publish(state), new ScrollFollow(this.state.followingTail, 25))
    this.navigation = new ChatNavigation(this.viewport, this.reading, input,
      busyTurn => this.publish({ busyTurn }),
      intent => this.publish({ historyPending: intent === 'manual', historyProcessing: intent !== 'none' }))
  }

  get snapshot(): ChatScrollState { return this.state }
  readonly listRef = (element: HTMLDivElement | null): void => { this.list = element }
  readonly columnRef = (element: HTMLDivElement | null): void => { this.column = element }
  readonly historyEdgeRef = (element: HTMLDivElement | null): void => { this.viewport.setHistoryEdge(element) }
  readonly navigateToTurn: ChatNavigation['navigateToTurn'] = item => this.navigation.navigateToTurn(item)
  readonly loadEarlier = (): void => { this.navigation.loadEarlier() }
  readonly returnToBottom = (): void => {
    this.viewport.motion.cancelInput()
    this.navigation.cancel()
    this.reading.followTail()
  }

  mount(): () => void {
    if (this.mounted) return () => {}
    this.mounted = true
    if (this.list !== null && this.column !== null) this.viewport.attach(this.list, this.column)
    const viewport = this.viewport
    const reading = this.reading
    const navigation = this.navigation
    const disconnectViewport = viewport.connect({
      scroll: event => {
        if (!this.opened || (!event.movedByReader && viewport.motion.foldActive())) return
        reading.onScroll(event)
      },
      scrollEnd: outer => { reading.onScrollEnd(outer); navigation.requestHistoryCheck() },
      interact: () => { navigation.readerInteracted() },
      history: () => {
        this.publish({ historyInputHeld: viewport.historyInputHeld })
        if (this.opened) navigation.requestHistoryCheck()
      },
      intent: () => { viewport.motion.cancelInput(); reading.interruptFollow() },
      resize: () => {
        if (!this.opened) return
        navigation.requestHistoryCheck()
        if (navigation.contentCommitted()) { navigation.reconcile(); return }
        if (!this.input.deferCompletedTurns || !viewport.motion.foldActive()) reading.onResize()
        navigation.reconcile()
      },
    })
    const disconnectReading = reading.connect(sample => {
      navigation.readerSampled(sample)
      this.processContent()
      navigation.requestHistoryCheck()
    })
    const disconnectFolds = reading.bindFolds()
    this.disconnect = () => { disconnectViewport(); disconnectReading(); disconnectFolds() }
    this.commit(this.input)
    return () => { this.dispose() }
  }

  commit(input: ChatScrollInput): void {
    const previous = this.input
    this.input = input
    this.reading.setStore(input.chatScroll)
    this.navigation.setInput(input)
    if (!this.mounted) return
    if (!input.deferCompletedTurns) { this.viewport.motion.cancelInput(); this.reading.interruptFollow() }
    this.viewport.updateTurns(input.loadedTurns)
    const layoutChanged = previous.order !== input.order || previous.isOpen !== input.isOpen
    const historyConsumed = previous.historyLoadStatus === 'pendingConsumption' && input.historyLoadStatus === 'idle'
    if (!input.isOpen || input.historyLoadStatus === 'error') this.viewport.cancelHistoryPrepend()
    else if (layoutChanged || historyConsumed) {
      const landing = this.viewport.finishHistoryPrepend()
      if (landing !== null) this.reading.preservePosition(landing)
    }
    if (layoutChanged) this.viewport.invalidate()
    this.viewport.reclaimBelow()
    this.processContent()
    if (layoutChanged && this.opened) this.reading.refreshActiveTurn()
    if (this.opened) this.navigation.requestHistoryCheck()
    if (previous.transcriptView !== input.transcriptView) {
      this.cancelViewReset?.()
      this.viewport.motion.cancelInput()
      this.reading.interruptFollow()
      this.cancelViewReset = this.viewport.motion.onFoldIdle(() => {
        this.viewport.resetBelow()
        if (this.opened) this.reading.onResize()
      })
    }
  }

  dispose(): void {
    this.mounted = false
    this.cancelViewReset?.()
    this.cancelViewReset = null
    this.disconnect?.()
    this.disconnect = null
    this.navigation.dispose()
    this.reading.dispose()
    this.viewport.detach()
    this.opened = false
    this.applied = null
  }

  private publish(patch: Partial<ChatScrollState>): void {
    const next = { ...this.state, ...patch }
    if ((Object.keys(next) as Array<keyof ChatScrollState>).every(key => next[key] === this.state[key])) return
    this.state = next
    this.onChange(next)
  }

  private processContent(): void {
    const current = this.input
    if (!current.isOpen && !this.opened) return
    const previous = this.applied
    const steeringInput = current.steeringId !== null && current.steeringId !== previous?.steeringId
      && current.steeringId !== previous?.submissionId
    const submissionInput = current.submissionId !== null && current.submissionId !== previous?.submissionId
      && current.submissionId !== previous?.steeringId
    const ownInput = (current.lastIsUser && current.lastKey !== previous?.lastKey) || steeringInput || submissionInput
    if (this.reading.pending && !ownInput) return
    this.applied = current
    if (current.isOpen && !this.opened) {
      this.opened = true
      this.navigation.reset()
      this.reading.restore()
      return
    }
    if (ownInput) {
      this.navigation.cancel()
      if (current.deferCompletedTurns && this.reading.followInputFold(true)) return
      const steering = steeringInput || (submissionInput && current.submissionSteers)
      this.reading.followTail(current.deferCompletedTurns && !steering ? 'smooth' : 'instant')
      return
    }
    if (this.navigation.contentCommitted()) { this.navigation.reconcile(); return }
    const tipChanged = previous === null || current.isOpen !== previous.isOpen
      || current.firstSeq !== previous.firstSeq || current.lastKey !== previous.lastKey
      || current.order.length !== previous.order.length || current.running !== previous.running
      || current.steeringId !== previous.steeringId || current.submissionId !== previous.submissionId
    if (tipChanged && this.reading.followingTail) {
      this.navigation.cancel()
      if (current.deferCompletedTurns && this.reading.followInputFold(false)) return
      this.reading.followTail()
    } else this.navigation.reconcile()
  }
}

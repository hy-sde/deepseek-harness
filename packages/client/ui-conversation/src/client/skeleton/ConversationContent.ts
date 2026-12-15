/** Shared Conversation body: scroll shell, hero chrome, composer, and width axis. */
import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { workspaceDisplayTitle } from '@deepseek-ai/dsh-api-workspace-controller/default-workspace'
import type { SessionListState, SessionSnapshot } from '@deepseek-ai/dsh-api-session-controller/client'
import type { WorkspaceSnapshot } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { WorkspaceId } from '@deepseek-ai/dsh-workspace/types'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposerBarOwnerProps, ConversationContentProps, ConversationWidthControlsProps, InputZone } from '../contract/slots.ts'
import { ownerContent } from '../owner-content.ts'
import { DEFAULT_VIEW_ID } from '../view-selection.ts'
import type { InputState } from '../contract/input.ts'
import type { SessionPendingInteraction } from '@deepseek-ai/dsh-client-ui-session/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { MessageBus } from '../message-bus.ts'
import type { ComposerBlock } from '../contract/composer-blocks.ts'
import { HeroShell, WorkspaceChip, workspaceLabel } from './EmptyHero.ts'
import css from './ConversationRoot.module.css'

type WorkspacesSource = WorkspaceSnapshot

const SessionReading = atomRead('ConversationContent.session', (session: SessionSnapshot | undefined) => session)
const InputReading = atomRead('ConversationContent.input', (input: InputState | undefined) => input)
const SessionsReading = atomRead('ConversationContent.sessions', (sessions: SessionListState) => sessions)
const WorkspacesReading = atomRead('ConversationContent.workspaces', (workspaces: WorkspacesSource) => workspaces)
const ComposerBlockReading = atomRead('ConversationContent.composerBlock', (block: ComposerBlock | undefined) => block)
const ActiveViewReading = atomRead('ConversationContent.activeView', (view: string | null) => view)
const PendingInteractionReading = atomRead('ConversationContent.pendingInteraction', (interaction: SessionPendingInteraction | undefined) => interaction)

/** Observer publishing the composer seat's height and the scrollport's width. */
const ObserveComposerSeat = Mount.make('ConversationContent.Seat', {}, (seat: HTMLDivElement) => Effect.gen(function*() {
  const scroller = seat.parentElement
  if (scroller === null) return Component.noop
  const content = scroller.closest<HTMLElement>('[data-conversation-content]')
  /* v8 ignore next -- the scroll body renders only inside the Conversation body. */
  if (content === null) return Component.noop
  let width: number | undefined
  let observer: ResizeObserver | undefined
  yield* Effect.acquireRelease(
    Effect.sync(() => {
      if (typeof ResizeObserver === 'undefined') return
      observer = new ResizeObserver(() => {
        scroller.style.setProperty('--dsh-composer-height', `${seat.offsetHeight}px`)
        scroller.style.setProperty('--dsh-conversation-viewport-height', `${scroller.clientHeight}px`)
        // The body is an ancestor of the whole transcript: write its property only when the width changes.
        if (scroller.clientWidth === width) return
        width = scroller.clientWidth
        content.style.setProperty('--dsh-conversation-viewport-width', `${width}px`)
      })
      observer.observe(seat)
      // The scrollport's border box: its end inset changes only the content box.
      observer.observe(scroller, { box: 'border-box' })
    }),
    () => Effect.sync(() => { observer?.disconnect() }),
  )
  return Component.noop
}))

/** Records the mounted Conversation body for the width axis. */
const RecordBody = Mount.make('ConversationContent.Body', {}, (node: HTMLDivElement) =>
  Effect.sync((): ContentMessage => ({ _tag: 'BodyRecorded', node })))

/** The empty width-control position. */
const NoConversationWidthControls = Html.component({
  name: 'NoConversationWidthControls',
  props: componentProps<ConversationWidthControlsProps>(),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: $ => $.model,
  view: h => h.el('span').attr('style', 'display: contents'),
})

/** The `views` local position, bounded so the parent's fallback stays message-free. */
const SlotViews = Html.component({
  name: 'SlotViews',
  props: componentProps<{ readonly renderSlot: ConversationContentProps['renderSlot'] }>(),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: $ => $.model,
  view: h => h.props.renderSlot(h, 'conversation.session', {}),
})

/** Owner data the message-free composer fallback renders. */
interface ComposerFallbackProps {
  readonly variant: 'main' | 'embedded'
  readonly occurrence: ConversationContentProps['variant']
  readonly hero: boolean
  readonly t: ConversationContentProps['t']
  readonly headline: string | undefined
  readonly chipTitle: string | undefined
  readonly pickerOpen: boolean
  readonly pickerAnchor: { readonly current: HTMLButtonElement | null }
  readonly pendingWorkspaceId: WorkspaceId | undefined
  readonly sessionWorkspaceId: WorkspaceId | undefined
  readonly showOptions: boolean
  readonly zone: InputZone | undefined
  readonly inputBar: ComposerBarOwnerProps
  readonly renderSlot: ConversationContentProps['renderSlot']
  readonly onTogglePicker: () => void
  readonly onPick: (workspaceId: WorkspaceId) => void
  readonly onClose: () => void
}

/** Composer fallback gestures, routed to the occurrence's callbacks. */
const FallbackMessage = UiSchema.TaggedEnum({
  TogglePicker: {},
  ClosePicker: {},
  Pick: { workspaceId: Schema.String },
})

/** The default composer stack; called by the parent so chain fallbacks stay message-free. */
const ComposerFallback = Html.component({
  name: 'ComposerFallback',
  props: componentProps<ComposerFallbackProps>(),
  model: Schema.Void,
  message: FallbackMessage,
}).make({
  init: () => undefined,
  update: ($, message) => {
    switch (message._tag) {
      case 'TogglePicker': $.props.onTogglePicker(); return $.model
      case 'ClosePicker': $.props.onClose(); return $.model
      case 'Pick': $.props.onPick(message.workspaceId as WorkspaceId); return $.model
    }
  },
  view: (h) => {
    const props = h.props
    const heroWorkspaceRow = h.div.class(css.heroWorkspaceRow).children(
      WorkspaceChip(h, {
        anchor: props.pickerAnchor,
        label: props.chipTitle,
        menuOpen: props.pickerOpen,
        t: props.t,
      }).on('click', FallbackMessage.TogglePicker()),
      props.renderSlot(h, 'conversation.hero.workspace', {
        open: props.pickerOpen,
        anchor: props.pickerAnchor.current,
        selectedId: props.pendingWorkspaceId ?? props.sessionWorkspaceId,
        onPick: (workspaceId) => { props.onPick(workspaceId) },
        onClose: () => { props.onClose() },
      }),
      props.renderSlot(h, 'conversation.hero.agentPreset', {}),
      props.showOptions
        ? h.div.class(css.heroOptions).children(props.renderSlot(h, 'conversation.hero.options', {}))
        : null,
    )
    return h.div.class(css.composerStack, props.hero && css.composerHero).children(
      props.hero ? HeroShell(h, { props: {
        t: props.t, renderSlot: props.renderSlot, headline: props.headline,
      } }) : null,
      props.hero ? heroWorkspaceRow : null,
      props.zone === undefined ? null : props.renderSlot(h, 'conversation.input.dock', props.zone),
      props.renderSlot(h, 'conversation.composer.bar', props.inputBar),
    )
  },
})

const Message = UiSchema.TaggedEnum({
  TogglePicker: {},
  ClosePicker: {},
  Pick: { workspaceId: Schema.String },
  PickFailed: { workspaceId: Schema.String },
})

type ContentMessage = typeof Message.Type | { readonly _tag: 'BodyRecorded'; readonly node: HTMLDivElement }

const SelectWorkspace = Command.make('ConversationContent.SelectWorkspace', {
  args: {
    input: componentProps<{
      readonly workspaceId: WorkspaceId
      readonly select: (workspaceId: WorkspaceId, adopt: (sessionId: SessionId) => void) => Promise<void>
      readonly adopt: (sessionId: SessionId) => void
    }>(),
  },
}, ({ input: { workspaceId, select, adopt } }) => Effect.match(
  Effect.tryPromise(() => select(workspaceId, adopt)),
  {
    onSuccess: (): ContentMessage => Message.ClosePicker(),
    onFailure: (): ContentMessage => Message.PickFailed({ workspaceId }),
  },
))

/** Render the shared Conversation body and its occurrence-selected local Components. */
export const ConversationContent = Html.component({
  name: 'ConversationContent',
  props: componentProps<ConversationContentProps>(),
  model: componentProps<{
    readonly pickerOpen: boolean
    readonly pendingWorkspaceId: WorkspaceId | undefined
    readonly body: HTMLDivElement | null
    readonly pickerAnchor: { current: HTMLButtonElement | null }
    readonly bus: MessageBus<ContentMessage>
  }>(),
  message: componentProps<ContentMessage>(),
  reads: {
    session: { owner: SessionReading, select: (_model, props) => props.sources.session },
    input: { owner: InputReading, select: (_model, props) => props.sources.input },
    sessions: { owner: SessionsReading, select: (_model, props) => props.sources.sessions },
    workspaces: { owner: WorkspacesReading, select: (_model, props) => props.sources.workspaces },
    composerBlock: { owner: ComposerBlockReading, select: (_model, props) => props.sources.composerBlock },
    activeView: { owner: ActiveViewReading, select: (_model, props) => props.sources.activeView },
    pendingInteraction: { owner: PendingInteractionReading, select: (_model, props) => props.sources.pendingInteraction },
  },
}).make({
  subscriptions: ({ model }) => [Subscription.make('owner-messages', model.bus.stream())],
  init: () => ({
    pickerOpen: false,
    pendingWorkspaceId: undefined,
    body: null,
    pickerAnchor: { current: null },
    bus: new MessageBus<ContentMessage>(),
  }),
  update: ($, message) => {
    switch (message._tag) {
      case 'TogglePicker': return $.evolve({ pickerOpen: !$.model.pickerOpen })
      case 'ClosePicker': return $.evolve({ pickerOpen: false })
      case 'BodyRecorded': return $.evolve({ body: message.node })
      case 'Pick': return $.evolve({ pickerOpen: false, pendingWorkspaceId: message.workspaceId as WorkspaceId }).run(
        SelectWorkspace.make({
          input: {
            workspaceId: message.workspaceId as WorkspaceId,
            select: $.props.onWorkspaceSelected,
            adopt: $.props.moveDraft,
          },
        }),
      )
      case 'PickFailed': return $.model.pendingWorkspaceId === message.workspaceId
        ? $.evolve({ pendingWorkspaceId: undefined })
        : $.model
    }
  },
  view: (h, model) => {
    const props = h.props
    const { t } = props
    const session = h.reads.session
    const inputState = h.reads.input
    const workspaces = h.reads.workspaces
    const composerBlock = h.reads.composerBlock
    const activeView = h.reads.activeView
    const sessionId = props.sessionId
    const cwd = sessionId === undefined ? undefined : h.reads.sessions.byId[sessionId]?.cwd
    const sessionWorkspace = sessionId === undefined
      ? undefined
      : workspaces.items.find(workspace => workspace.sessionIds.includes(sessionId))
    const pendingWorkspace = workspaces.items.find(workspace => workspace.workspaceId === model.pendingWorkspaceId)
    // Presence checks derive the still-pending pick; the model needs no settling write.
    const pendingSettled = model.pendingWorkspaceId === undefined
      || sessionWorkspace?.workspaceId === model.pendingWorkspaceId
      || (workspaces.phase === 'ready' && pendingWorkspace === undefined)
    const pendingWorkspaceId = pendingSettled ? undefined : model.pendingWorkspaceId
    let storedChipTitle: string | undefined
    if (!pendingSettled) storedChipTitle = pendingWorkspace?.title
    if (storedChipTitle === undefined && sessionId !== undefined) {
      storedChipTitle = sessionWorkspace?.title
      if (storedChipTitle === undefined && workspaces.phase !== 'ready' && cwd !== undefined && cwd !== '') {
        storedChipTitle = workspaceLabel(cwd)
      }
    }
    const chipTitle = storedChipTitle === undefined
      ? undefined
      : workspaceDisplayTitle(storedChipTitle, t('workspace.defaultName'))
    const hero = props.hero
    // The placeholder chip and the Workspace-trigger input travel together.
    const inert = sessionId === undefined || (hero && chipTitle === undefined)
    // Ledger and inspection Views sit over the transcript; only Chat can accept input.
    const viewInactive = !inert && activeView !== null && activeView !== DEFAULT_VIEW_ID
    const blocked = !inert && composerBlock !== undefined
    const inputBarState = (() => {
      if (inert) {
        return {
          disabled: true,
          placeholder: t('placeholder.workspace'),
          workspacePickerOpen: model.pickerOpen,
          onRequestWorkspace: () => { model.bus.send(Message.TogglePicker()) },
        }
      }
      if (viewInactive) return { disabled: true, placeholder: t('placeholder.unavailable') }
      if (blocked) return { blocked: composerBlock, placeholder: composerBlock.reason }
      if (hero) return { placeholder: t('placeholder.hero') }
      return {}
    })()
    const inputBarOwner = {
      variant: hero ? 'hero' as const : 'composer' as const,
      occurrence: props.variant,
      ...inputBarState,
    }
    const composerBar = ComposerFallback(h, { props: {
      variant: props.variant,
      occurrence: props.variant,
      hero,
      t,
      headline: props.headline,
      chipTitle,
      pickerOpen: model.pickerOpen,
      pickerAnchor: model.pickerAnchor,
      pendingWorkspaceId,
      sessionWorkspaceId: sessionWorkspace?.workspaceId,
      showOptions: sessionId !== undefined,
      zone: session !== undefined && inputState !== undefined ? { session, input: inputState } : undefined,
      inputBar: inputBarOwner,
      renderSlot: props.renderSlot,
      onTogglePicker: () => { model.bus.send(Message.TogglePicker()) },
      onPick: (workspaceId) => { model.bus.send(Message.Pick({ workspaceId })) },
      onClose: () => { model.bus.send(Message.ClosePicker()) },
    } })
    const composer = props.renderSlotChain(
      h,
      'conversation.composer',
      { sessionId, session, pendingInteraction: h.reads.pendingInteraction },
      { fallback: ownerContent(composerBar), fallbackOnly: sessionId === undefined, overlay: true },
    )
    const composerSeat = h.div.class(css.composerSeat).attr('data-composer-seat', '')
      .attr('data-conversation-region', 'composer')
      .onMount(ObserveComposerSeat({}))
      .children(composer)
    const scrollBody = h.div.class(css.scrollBody).attr('data-conversation-scroll', '').children(
      sessionId === undefined ? null : SlotViews(h, { props: { renderSlot: props.renderSlot } }),
      composerSeat,
    )
    return h.div.class(css.body, props.variant === 'embedded' && css.embeddedBody)
      .attr('data-conversation-content', '')
      .attr('data-conversation-variant', props.variant)
      .attr('data-conversation-session', sessionId)
      .attr('data-conversation-region', 'chat')
      .attr('data-content-phase', props.phase)
      .onMount(RecordBody({}))
      .children(
        props.renderSlot(h, 'conversation.hero.frame', { hero: hero && props.variant !== 'embedded' }, {
          children: ownerContent(scrollBody),
        }),
        props.factorySlot(h, 'widthControls', NoConversationWidthControls, {
          container: model.body,
          phase: props.phase,
        }),
      )
  },
})

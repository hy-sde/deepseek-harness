/** Built-in task recommendations under the empty task catalog; choosing one prefills a new Session. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { Button, IconClockOutlineRegular, IconPlusOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import {
  BranchGlyph, CalendarCheckGlyph, CloudSunGlyph, DumbbellGlyph, IssueGlyph, NewspaperGlyph, PluginCheckGlyph,
  SunriseGlyph, type TileGlyphProps,
} from './RecommendationArtwork.ts'
import type { TaskManagerKey } from './task-manager-locales.ts'
import css from './TaskManagerPage.module.css'

const RECOMMENDATIONS = [
  { id: 'dailyBrief', Glyph: SunriseGlyph },
  { id: 'weeklyReview', Glyph: CalendarCheckGlyph },
  { id: 'issueScan', Glyph: IssueGlyph },
  { id: 'pluginCompat', Glyph: PluginCheckGlyph },
  { id: 'topicTracking', Glyph: NewspaperGlyph },
  { id: 'branchCleanup', Glyph: BranchGlyph },
  { id: 'weather', Glyph: CloudSunGlyph },
  { id: 'workout', Glyph: DumbbellGlyph },
] as const satisfies readonly {
  readonly id: string
  readonly Glyph: <Msg>(h: Html.H<Msg>, props: TileGlyphProps) => unknown
}[]

/** Props of the recommendation section. */
export interface ScheduleRecommendationsProps {
  /** Task-manager copy. */
  readonly t: (key: TaskManagerKey) => string
  /**
   * Start a new Session with a recommendation's request prefilled.
   * @param prompt - the recommendation's localized request.
   */
  readonly onUse: (prompt: string) => void
}

/** Built-in recommendation tiles under an empty catalog. */
export const ScheduleRecommendations = Html.component({
  name: 'ScheduleRecommendations',
  props: componentProps<ScheduleRecommendationsProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const { t, onUse } = h.props
    const baseId = h.id('recommendations')
    return h.section
      .class(css.recommendations ?? false)
      .attr('aria-labelledby', `${baseId}-heading`)
      .attr('data-testid', 'schedule-recommendations')
      .children(
        h.h2.id(`${baseId}-heading`).class(css.recommendationsHeading ?? false).children(t('recommend.heading')),
        h.ul.class(css.recommendationGrid ?? false).children(
          RECOMMENDATIONS.map(({ id, Glyph }) => h.li.key(id).children(
            Button(h, { className: css.recommendation })
              .attr('aria-label', t(`recommend.${id}.title`))
              .attr('aria-describedby', `${baseId}-${id}-description ${baseId}-${id}-schedule`)
              .on('click', () => { onUse(t(`recommend.${id}.prompt`)) })
              .children(
                h.span.class(css.tile ?? false).children(
                  Glyph(h, { className: css.tileGlyph }),
                  IconPlusOutlineRegular(h, { key: `${id}-plus`, props: { className: css.tilePlus, size: 18 } }),
                ),
                h.span.class(css.recommendationContent ?? false).children(
                  h.span.class(css.recommendationTitle ?? false).children(t(`recommend.${id}.title`)),
                  h.span.class(css.recommendationDetails ?? false).children(
                    h.span.id(`${baseId}-${id}-description`).class(css.recommendationDescription ?? false)
                      .children(t(`recommend.${id}.description`)),
                    h.span.id(`${baseId}-${id}-schedule`).class(css.recommendationWhen ?? false).children(
                      IconClockOutlineRegular(h, { key: `${id}-when`, props: { className: css.whenGlyph, size: 14 } }),
                      t(`recommend.${id}.schedule`),
                    ),
                  ),
                ),
              ),
          )),
        ),
      )
  },
})

/** Props accepted by the registered tiles, exported for the empty-catalog page. */
export type ScheduleRecommendationsFace = PropsLocale<'schedule.manager'> & ScheduleRecommendationsProps

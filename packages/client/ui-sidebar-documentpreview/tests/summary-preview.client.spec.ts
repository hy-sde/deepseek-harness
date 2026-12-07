// @vitest-environment jsdom
/** Summary tabs display only the Markdown supplied by the current navigation. */
import { expect, it } from 'vitest'
import { SummaryPreview, SummaryTitle } from '../src/client/SummaryPreview.ts'
import { mountNative, settle } from './native.ts'
import { harness, t } from './fixtures.client.ts'

it('shows the recorded Markdown and names the region after the summary tab', async () => {
  const h = harness()
  const props = h.props({ navigation: { revision: 1, params: { summaryMarkdown: '## Recorded summary' } } })
  const view = await mountNative(SummaryPreview, { ...props, t })
  await settle()
  const region = view.container.querySelector('[role="region"], section')!
  expect(region.getAttribute('aria-label')).toBe('summary.title')
  expect(view.container.querySelector('h2')?.textContent).toBe('Recorded summary')
})

it.each([undefined, { line: 1 }])('shows the expired state without summary content', async (params) => {
  const h = harness()
  const props = h.props({ navigation: { revision: 1, params } })
  const view = await mountNative(SummaryPreview, { ...props, t })
  expect(view.container.querySelector('[role="status"]')?.textContent).toBe('summary.expired')
})

it('uses the localized title and Markdown glyph in the tab strip', async () => {
  const view = await mountNative(SummaryTitle, { t })
  expect(view.container.textContent).toBe('summary.title')
  expect(view.container.querySelector('svg[width="16"] [data-file-type-mark]')).toBeTruthy()
})

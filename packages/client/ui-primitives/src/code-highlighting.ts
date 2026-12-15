/** Shared filename-to-grammar selection and lazy line highlighter for source views. */
import { UiAtom } from '@effect/ui'
import { Atom } from 'effect/reactivity'
import {
  grammarLoadCount, highlightLines, subscribeGrammarLoaded, type HighlightSpan,
} from './markdown/highlight.ts'

export { CODE_HIGHLIGHT_EXTENSIONS, languageForPath } from '@deepseek-ai/dsh-util-code-language'

/** Highlight one source fragment into one token list per line. */
export type CodeHighlighter = (code: string) => HighlightSpan[][] | undefined

/** Grammar availability, subscribed only while native code surfaces are mounted. */
export const grammarRevision = Atom.readable((get) => {
  get.addFinalizer(subscribeGrammarLoaded(() => { get.setSelf(grammarLoadCount()) }))
  return grammarLoadCount()
})

/** Shared atom of the loaded grammar revision that code surfaces read to repaint. */
export const GrammarRevision = UiAtom.share(grammarRevision, { name: 'CodeGrammarRevision' })

/**
 * Select a grammar; callers declare a GrammarRevision read to repaint after lazy loading.
 * @param language - language id to highlight, or undefined for plain text.
 * @returns a highlighter for that language.
 */
export function codeHighlighter(language: string | undefined): CodeHighlighter {
  return code => highlightLines(code, language)
}

export type { HighlightSpan }

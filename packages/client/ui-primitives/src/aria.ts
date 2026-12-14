/** ARIA attribute values shared by the components that report an expanded or collapsed state. */

/** A boolean as the `aria-*` attribute value it renders. */
export function ariaBool(value: boolean): 'true' | 'false' {
  return value ? 'true' : 'false'
}

/** `aria-expanded` for a element that can expand, which omits the attribute when it cannot. */
export function ariaExpandedAttr(expandable: boolean, expanded: boolean): 'true' | 'false' | undefined {
  return expandable ? ariaBool(expanded) : undefined
}

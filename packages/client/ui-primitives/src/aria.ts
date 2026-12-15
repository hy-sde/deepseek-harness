/** ARIA attribute values shared by the components that report an expanded or collapsed state. */

/**
 * Render a boolean as the `aria-*` attribute value.
 * @param value - boolean to encode.
 * @returns `true` or `false` as an attribute string.
 */
export function ariaBool(value: boolean): 'true' | 'false' {
  return value ? 'true' : 'false'
}

/**
 * `aria-expanded` for an element that can expand, which omits the attribute when it cannot.
 * @param expandable - whether the element can expand.
 * @param expanded - whether the element is currently expanded.
 * @returns the attribute value, or undefined when the element cannot expand.
 */
export function ariaExpandedAttr(expandable: boolean, expanded: boolean): 'true' | 'false' | undefined {
  return expandable ? ariaBool(expanded) : undefined
}

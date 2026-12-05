import { Schema } from 'effect'
import type { Component } from '@effect/ui'
import type { Html } from '@effect/ui/html'

/** Shared props for every product icon component. */
export interface IconProps {
  /** Rendered height in CSS px; stroked geometry retains its Regular or Medium width. */
  size?: number | undefined
  /** Extra class for layout placement; color rides currentColor.
   * (`| undefined` for exactOptionalPropertyTypes: callers forward their own optional prop.) */
  className?: string | undefined
}

/** Serializable sizing and placement props shared by native icon components. */
export const IconPropsSchema = Schema.Struct({
  size: Schema.optional(Schema.Number),
  className: Schema.optional(Schema.String),
})

/** A registerable decorative native icon with no messages or local state. */
export type IconComponent = Component.Component<string, IconProps, void, never, never, never, Html.Elements>

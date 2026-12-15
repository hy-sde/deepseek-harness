/**
 * Native QR symbol builder over the maintained, non-React `qrcode-generator`
 * package (MIT). The React `qrcode.react` renderer is gone: this module only
 * turns the encoder's module matrix into native SVG, so the settings panel
 * keeps one rendering runtime and the QR stays dependency-light.
 */
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import qrcode from 'qrcode-generator'

/** Encoding strength; `M` is the login-ticket producer's selected level. */
export type QrLevel = 'L' | 'M' | 'Q' | 'H'

/** One QR symbol: encoded value, rendered edge, quiet-zone modules and accessible name. */
export interface QrCodeProps {
  readonly value: string
  readonly size: number
  readonly margin: number
  readonly level: QrLevel
  readonly label: string
  readonly className?: string | undefined
}

/**
 * Build a QR SVG symbol whose modules are one path.
 * @param h - the owning component's native HTML helper.
 * @param props - encoded value and presentation.
 * @returns the `role="img"` symbol.
 */
export function QrCode<Msg>(h: Html.H<Msg>, props: QrCodeProps): View.Content<Msg> {
  const { value, size, margin, level, label, className } = props
  const qr = qrcode(0, level)
  qr.addData(value)
  qr.make()
  const count = qr.getModuleCount()
  const edge = count + margin * 2
  const parts: string[] = []
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (qr.isDark(row, col)) parts.push(`M${col + margin} ${row + margin}h1v1h-1z`)
    }
  }
  return h.svg.class(className ?? false)
    .attr('viewBox', `0 0 ${edge} ${edge}`).attr('width', String(size)).attr('height', String(size))
    .attr('role', 'img').attr('aria-label', label).attr('shape-rendering', 'crispEdges')
    .children(
      h.el('title').children(label),
      h.path.attr('d', parts.join('')).attr('fill', 'currentColor'),
    )
}

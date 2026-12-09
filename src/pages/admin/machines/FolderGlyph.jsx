import { FOLDER_LOOK } from './folderLook'

/**
 * GlyphTile — un'icona lucide dentro un riquadro tinto del suo colore.
 * È il «tasto» delle icone in console: si vede anche piccolo, il colore
 * dice lo stato. `muted` = vuoto/spento (grigio), `dashed` = da fare.
 */
export function GlyphTile({ icon: Icon, color, size = 40, muted = false, dashed = false, style }) {
  if (!Icon) return null
  const tint = (pct) => `color-mix(in srgb, ${color} ${pct}%, transparent)`
  return (
    <span
      className="inline-flex items-center justify-center shrink-0"
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.26),
        background: muted ? 'var(--color-surface-2)' : tint(14),
        border: `1px ${dashed ? 'dashed' : 'solid'} ${muted ? 'var(--color-border)' : tint(42)}`,
        color: muted ? 'var(--color-text-faint)' : color,
        ...style,
      }}
    >
      <Icon size={Math.round(size * 0.48)} strokeWidth={1.9} />
    </span>
  )
}

/**
 * FolderGlyph — l'icona di una cartella documenti (folderLook.js).
 * `plain` = solo l'icona colorata, senza riquadro (per l'albero).
 */
export default function FolderGlyph({ category, size = 40, muted = false, plain = false, style }) {
  const look = FOLDER_LOOK[category]
  if (!look) return null
  if (plain) {
    const Icon = look.icon
    return (
      <span className="inline-flex shrink-0" style={{ color: muted ? 'var(--color-text-faint)' : look.color, lineHeight: 0, ...style }}>
        <Icon size={size} strokeWidth={2} />
      </span>
    )
  }
  return <GlyphTile icon={look.icon} color={look.color} size={size} muted={muted} style={style} />
}

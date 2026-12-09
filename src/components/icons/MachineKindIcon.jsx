/**
 * MachineKindIcon — il disegno tecnico del tipo di macchina (v5.46)
 *
 * Si mostra dove manca la foto della macchina: un disegno a linee, tipo
 * CAD, che ricorda cos'è (serbatoio, tino, riempitrice, compressore...).
 * Il tipo lo sceglie `machineKind` (lib/machineVisual.js) dalle parole del
 * nome; se non lo riconosce, la macchina generica.
 *
 * I disegni sono generati con Higgsfield (linee bianche su nero) e salvati
 * come maschere WebP 256 px in src/assets/machineKinds: qui diventano
 * `mask-image`, quindi prendono il colore che si passa (di serie l'accento
 * del tema) e stanno bene sia sul tema scuro sia sul chiaro. Volutamente
 * non sembrano foto: la foto vera della macchina resta da caricare.
 */
import { machineKind } from '../../lib/machineVisual'

const FILES = import.meta.glob('../../assets/machineKinds/*.webp', { eager: true, query: '?url', import: 'default' })
const URLS = Object.fromEntries(
  Object.entries(FILES).map(([path, url]) => [path.split('/').pop().replace(/\.webp$/, ''), url])
)

export default function MachineKindIcon({ machine, size = 96, color = 'var(--color-primary)', style }) {
  const kind = machineKind(machine)
  const src = URLS[kind?.id] || URLS.generic
  if (!src) return null
  const mask = `url("${src}") center / contain no-repeat`
  return (
    <span
      role="img"
      aria-label={kind ? kind.label : 'Macchina'}
      style={{
        display: 'inline-block',
        width: size,
        height: size,
        flexShrink: 0,
        background: color,
        WebkitMask: mask,
        mask,
        ...style,
      }}
    />
  )
}

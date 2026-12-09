/**
 * Icon3D — Le icone 3D di ManuTech (stile E)
 *
 * Rendering in plastilina generati con Higgsfield, ritagliati e salvati in
 * WebP 256 px (~14 KB l'una) in src/assets/icons3d: passano da Vite, quindi
 * hanno il nome con l'hash e il service worker le tiene in cache.
 *
 * Si usano dove c'è spazio e il disegno si vede: tasti grandi (azioni di un
 * pezzo), righe del foglio «Cosa carichi?» e righe dei documenti, dove la
 * cartella si riconosce prima di leggere il nome. Solo sul telefono: in
 * console, dalla v5.47, cartelle e «cosa manca» sono icone vettoriali in
 * riquadri colorati (pages/admin/machines/FolderGlyph) e la macchina senza
 * foto è un disegno tecnico (MachineKindIcon). Nelle barre e nei tasti
 * piccoli restano le icone piene (Pictograms), che seguono il colore.
 *
 * I componenti qui sotto hanno la firma delle icone Lucide (size,
 * className, style), così si passano dove un componente si aspetta `icon`.
 */

const FILES = import.meta.glob('../../assets/icons3d/*.webp', { eager: true, query: '?url', import: 'default' })
const URLS = Object.fromEntries(
  Object.entries(FILES).map(([path, url]) => [path.split('/').pop().replace(/\.webp$/, ''), url])
)

export function Icon3D({ name, size = 44, className, style, alt = '' }) {
  const src = URLS[name]
  if (!src) return null
  return (
    <img
      src={src}
      width={size}
      height={size}
      alt={alt}
      aria-hidden={alt ? undefined : 'true'}
      draggable={false}
      decoding="async"
      className={className}
      style={{ objectFit: 'contain', flexShrink: 0, ...style, color: undefined }}
    />
  )
}

const as3D = (name) => function Icon3DByName({ size, className, style }) {
  return <Icon3D name={name} size={size} className={className} style={style} />
}

// Azioni
export const Camera3D = as3D('camera')
export const Gallery3D = as3D('gallery')
export const Upload3D = as3D('upload')
export const WorkLog3D = as3D('worklog')
export const Fault3D = as3D('fault')
// Scheda macchina (v5.45): la macchina senza foto e la targhetta
export const Machine3D = as3D('machine')
export const Nameplate3D = as3D('nameplate')
// Cartelle documenti
export const Datasheet3D = as3D('datasheet')
export const Electrical3D = as3D('electrical')
export const Manual3D = as3D('manual')
export const MaintManual3D = as3D('maint_manual')
export const External3D = as3D('external')
export const Contract3D = as3D('contract')
export const Certificate3D = as3D('certificate')

// Una figura per cartella documenti (id di machineDocCategories).
const CATEGORY_ICON = {
  foto: 'gallery',
  scheda_tecnica: 'datasheet',
  schema_elettrico: 'electrical',
  manuale_uso: 'manual',
  manuale_manutenzione: 'maint_manual',
  intervento_esterno: 'external',
  contratto_manutenzione: 'contract',
  certificato: 'certificate',
}

/** L'icona 3D della cartella; `fallback` se la cartella non ne ha una. */
export function CategoryIcon3D({ category, size = 40, fallback = null }) {
  const name = CATEGORY_ICON[category]
  return name && URLS[name] ? <Icon3D name={name} size={size} /> : fallback
}

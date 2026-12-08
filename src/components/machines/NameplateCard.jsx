/**
 * NameplateCard — La targhetta, prima di tutto
 *
 * Aperta la scheda di una macchina, la prima domanda è «che macchina è?»:
 * costruttore, matricola, anno, i dati elettrici. Stanno qui, in cima al
 * tab Documenti (quello d'apertura), sopra i file. Fino alla v5.39 erano
 * una «Scheda tecnica» sotto l'elenco dei documenti: con quattro PDF
 * finiva fuori schermo e sembrava che non ci fosse.
 *
 * La foto della targhetta si tocca e si ingrandisce: è il dato vero, e
 * spesso dice più di quello che è stato trascritto.
 *
 * I dati di targa trascritti («Codice K 2505737 · 18 kW · 400 V …») si
 * leggono a voci separate, una per riquadro: in una riga sola, a 18px,
 * non si trova la tensione.
 *
 * v5.41 — I dati si passano a chi serve (fornitore, ufficio, collega):
 *   · un dato toccato si copia da solo (la matricola per l'ordine ricambi);
 *   · «Copia tutto» mette la targhetta intera negli appunti, una voce per
 *     riga, col link alla foto;
 *   · «Condividi» apre il foglio del telefono (WhatsApp, mail…) con il
 *     testo e la foto allegata, dove il telefono lo permette.
 *
 * Vuota e con permesso di modifica, la scheda diventa l'invito a
 * completarla: porta al modulo, dove c'è il riquadro foto.
 */

import { useEffect, useRef, useState } from 'react'
import { Camera, Maximize2, Copy, Share2 } from 'lucide-react'
import { TabHeading } from './MachineTabParts'
import MediaLightbox from '../media/MediaLightbox'
import { useHaptic } from '../../hooks/useHaptic'
import { useToast } from '../../hooks/useToast'
import { splitPlateText } from '../../lib/nameplate'
import { buildNameplateText, canNativeShare, copyText, fetchShareFile, shareOrCopy } from '../../lib/share'

const labelCls = 'font-mono text-[11px] uppercase tracking-wider text-faint'

// Un dato che si copia toccandolo: stesso aspetto di prima, più lo stato
// premuto. `aria-label` dice cosa succede a chi non lo vede.
function Copyable({ value, onCopy, className, style }) {
  return (
    <button type="button" onClick={() => onCopy(value)} aria-label={`Copia ${value}`}
      className={`text-left active:opacity-60 transition-opacity ${className || ''}`} style={style}>
      {value}
    </button>
  )
}

export default function NameplateCard({ machine, onEdit }) {
  const haptic = useHaptic()
  const toast = useToast()
  const [zoom, setZoom] = useState(false)
  const [sharing, setSharing] = useState(false)

  const photo = machine.nameplate?.photo_url || null
  const items = splitPlateText(machine.nameplate?.text)
  const maker = machine.manufacturer || ''
  // Il modello sta in una riga sua, a tutta larghezza: quelli veri sono
  // lunghi («ISOBLOCK G 32(1152)-UF 32 (1152)-6(600)-113.1») e accanto
  // alla foto andrebbero a capo quattro volte.
  const model = machine.model || ''
  const rows = [
    ['Matricola', machine.serial_number],
    ['Anno', machine.year],
  ].filter(([, v]) => v)

  const empty = !photo && !maker && !model && rows.length === 0 && items.length === 0

  // La foto da allegare si prepara quando la scheda compare (è la stessa
  // che il browser ha appena caricato per la miniatura): al tocco su
  // Condividi non c'è tempo per scaricarla. Se non è pronta, parte il link.
  const shareFile = useRef(null)
  useEffect(() => {
    shareFile.current = null
    if (!photo || !canNativeShare()) return
    let alive = true
    fetchShareFile(photo, `Targhetta ${machine.name}`).then(f => { if (alive) shareFile.current = f })
    return () => { alive = false }
  }, [photo, machine.name])

  const copyOne = async (value) => {
    haptic.light()
    try {
      await copyText(String(value))
      toast.success(`Copiato: ${value}`)
    } catch {
      toast.error('Impossibile copiare')
    }
  }

  const copyAll = async () => {
    haptic.light()
    try {
      await copyText(buildNameplateText(machine))
      toast.success('Targhetta copiata: incollala dove vuoi')
    } catch {
      toast.error('Impossibile copiare')
    }
  }

  const share = async () => {
    if (sharing) return
    haptic.light()
    setSharing(true)
    const file = shareFile.current
    const outcome = await shareOrCopy({
      title: `Targhetta — ${machine.name}`,
      text: buildNameplateText(machine, { photoLink: !file }),
      files: file ? [file] : null,
    })
    if (outcome === 'copied') toast.success('Targhetta copiata: incollala dove vuoi')
    if (outcome === 'failed') toast.error('Impossibile condividere')
    setSharing(false)
  }

  if (empty) {
    if (!onEdit) return null
    return (
      <>
        <TabHeading>Targhetta</TabHeading>
        <div style={{ padding: '0 4vw' }}>
          <button
            type="button"
            onClick={() => { haptic.light(); onEdit() }}
            className="w-full flex items-center gap-[4vw] text-left press-scale"
            style={{
              minHeight: 88, padding: '0 4vw', borderRadius: 16,
              background: 'rgba(34,197,94,0.08)', border: '1.5px dashed rgba(34,197,94,0.45)',
            }}
          >
            <Camera size={28} style={{ color: '#22c55e' }} className="shrink-0" />
            <span className="flex-1 min-w-0" style={{ paddingTop: 12, paddingBottom: 12 }}>
              <span className="block text-[18px] font-bold" style={{ color: '#22c55e' }}>Aggiungi la targhetta</span>
              <span className="block text-[13px] text-muted" style={{ marginTop: 2 }}>
                Una foto, e se puoi costruttore, matricola e anno
              </span>
            </span>
          </button>
        </div>
      </>
    )
  }

  return (
    <>
      <TabHeading>Targhetta</TabHeading>
      <div className="card-elevated rounded-2xl overflow-hidden" style={{ margin: '0 4vw' }}>
        <div className="flex items-start gap-[4vw]" style={{ padding: '4vw' }}>
          {photo ? (
            <button
              type="button"
              onClick={() => { haptic.light(); setZoom(true) }}
              aria-label={`Ingrandisci la targhetta di ${machine.name}`}
              className="relative shrink-0 rounded-xl overflow-hidden press-scale"
              style={{ width: '34vw', maxWidth: 150, aspectRatio: '4 / 3', background: 'var(--color-surface-2)' }}
            >
              <img src={photo} alt="" loading="lazy" className="w-full h-full object-cover" />
              <span className="absolute flex items-center justify-center rounded-lg"
                style={{ right: 6, bottom: 6, width: 30, height: 30, background: 'rgba(0,0,0,0.6)' }}>
                <Maximize2 size={16} color="#fff" />
              </span>
            </button>
          ) : onEdit && (
            <button
              type="button"
              onClick={() => { haptic.light(); onEdit() }}
              aria-label="Aggiungi la foto della targhetta"
              className="shrink-0 rounded-xl flex flex-col items-center justify-center gap-1 press-scale"
              style={{
                width: '34vw', maxWidth: 150, aspectRatio: '4 / 3',
                background: 'rgba(34,197,94,0.08)', border: '1.5px dashed rgba(34,197,94,0.45)', color: '#22c55e',
              }}
            >
              <Camera size={24} />
              <span className="text-[13px] font-bold">Foto</span>
            </button>
          )}

          <div className="flex-1 min-w-0 flex flex-col gap-2.5">
            {maker && (
              <Copyable value={maker} onCopy={copyOne} className="text-[18px] font-bold text-themed leading-tight break-words" />
            )}
            {rows.map(([label, value]) => (
              <div key={label}>
                <p className={labelCls}>{label}</p>
                <Copyable value={value} onCopy={copyOne} className="block text-[17px] font-semibold text-themed break-words"
                  style={{ marginTop: 2 }} />
              </div>
            ))}
          </div>
        </div>

        {model && (
          <div className="border-t" style={{ padding: '3.5vw 4vw', borderColor: 'var(--color-border-subtle)' }}>
            <p className={labelCls}>Modello</p>
            <Copyable value={model} onCopy={copyOne} className="block text-[17px] font-semibold text-themed break-words"
              style={{ marginTop: 2 }} />
          </div>
        )}

        {items.length > 0 && (
          <div className="border-t" style={{ padding: '3.5vw 4vw 4vw', borderColor: 'var(--color-border-subtle)' }}>
            <p className={labelCls} style={{ marginBottom: 8 }}>Dati di targa</p>
            <div className="flex flex-wrap gap-2">
              {items.map((item, i) => (
                <Copyable key={i} value={item} onCopy={copyOne} className="text-[16px] font-medium text-themed rounded-xl"
                  style={{ padding: '8px 12px', background: 'var(--color-surface-2)' }} />
              ))}
            </div>
          </div>
        )}

        {/* Passare la targhetta a chi serve */}
        <div className="border-t" style={{ padding: '3vw 4vw 4vw', borderColor: 'var(--color-border-subtle)' }}>
          <p className="text-[12px] text-faint" style={{ marginBottom: 10 }}>Tocca un dato per copiare solo quello.</p>
          <div className="flex gap-[3vw]">
            <button type="button" onClick={copyAll}
              className="flex-1 h-[56px] rounded-2xl flex items-center justify-center gap-2 text-[16px] font-bold press-scale active:bg-surface-3"
              style={{ background: 'var(--color-surface-2)', color: 'var(--color-text)' }}>
              <Copy size={20} /> Copia tutto
            </button>
            {canNativeShare() && (
              <button type="button" onClick={share} disabled={sharing}
                className="flex-1 h-[56px] rounded-2xl flex items-center justify-center gap-2 text-[16px] font-bold text-white press-scale"
                style={{ background: 'var(--color-primary)', opacity: sharing ? 0.7 : 1 }}>
                <Share2 size={20} /> Condividi
              </button>
            )}
          </div>
        </div>
      </div>

      {zoom && photo && (
        <MediaLightbox
          images={[{ url: photo, name: `Targhetta ${machine.name}.jpg` }]}
          onClose={() => setZoom(false)}
        />
      )}
    </>
  )
}

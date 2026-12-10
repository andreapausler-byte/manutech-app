import { useEffect, useRef, useState } from 'react'
import { db } from '../../lib/supabase'
import { useVoiceCapture } from '../../hooks/useVoiceCapture'
import { submitVoice } from '../../lib/voiceOutbox'
import { useToast } from '../../hooks/useToast'
import { useHaptic } from '../../hooks/useHaptic'
import VoiceRecorder from './VoiceRecorder'
import VoiceReviewShell from './VoiceReviewShell'
import ClosureCodePicker, { ClosureAnalysisBox } from '../reports/ClosureCodePicker'
import { useClosureContext } from '../../hooks/useClosureContext'
import {
  isCauseCode, isActionCode, suggestClosureCodes, detailText, closureTextsForSave,
  closureFormMissing, findRepeatedFailure, analysisRequirement, closureSummary,
} from '../../lib/closureCodes'

const DEFAULT_FIELDS = {
  closure_cause_code: null,
  closure_action_code: null,
  closure_hours: null,
  closure_parts: null,
  closure_root_cause: null,
  closure_action: null,
  test_eseguiti: null,
  confidence: 0,
}

/**
 * VoiceCloseFlow — chiusura ticket vocale con estrazione campi closure.
 * Imposta status='risolta' e popola closure_hours/parts/root_cause/action.
 *
 * Dalla v5.49 la revisione è la chiusura a pulsanti (ClosureCodePicker):
 * causa e azione arrivano proposte dall'estrazione (`closure_cause_code`,
 * `closure_action_code`) o, se mancano, dal testo trascritto; il tecnico
 * conferma con un tocco. Quello che ha detto resta nelle note.
 */
export default function VoiceCloseFlow({ report, user, onClose, onApplied }) {
  const toast = useToast()
  const haptic = useHaptic()

  const voice = useVoiceCapture({
    context: 'tech_close',
    user,
    contextPayload: {
      ticket_id: report.id,
      ticket_title: report.title,
      machine_name: report.machine,
    },
    defaultFields: DEFAULT_FIELDS,
  })

  useEffect(() => {
    if (voice.state === 'idle' && voice.supportsMediaRecorder) {
      voice.startRecording()
    } else if (voice.state === 'idle' && !voice.supportsMediaRecorder) {
      voice.openManual()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (voice.state === 'idle' && voice.error) {
      toast.error(voice.error)
      onClose?.()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voice.state, voice.error])

  if (voice.state === 'recording') {
    return (
      <VoiceRecorder
        state={voice.state}
        elapsedMs={voice.elapsedMs}
        onStop={voice.stopRecording}
        onCancel={() => { voice.cancelRecording(); onClose?.() }}
        title="Completa ticket"
        hint="Cause del guasto, azione correttiva, ricambi usati, tempo, test eseguiti."
      />
    )
  }

  if (voice.state === 'review') {
    return (
      <ReviewForm
        fields={voice.fields || DEFAULT_FIELDS}
        transcription={voice.transcription}
        setTranscription={voice.setTranscription}
        transcribing={voice.transcribing}
        audioBlob={voice.audioBlob}
        outboxId={voice.outboxId}
        error={voice.error}
        report={report}
        user={user}
        onCancel={onClose}
        onSubmitted={onApplied}
        haptic={haptic}
        toast={toast}
      />
    )
  }

  return null
}

// I pulsanti proposti: quelli dell'estrazione, se validi; altrimenti
// dedotti dal testo che l'estrazione ha tirato fuori.
function proposalFromFields(fields) {
  const guess = suggestClosureCodes(fields?.closure_root_cause, fields?.closure_action)
  return {
    cause: isCauseCode(fields?.closure_cause_code) ? fields.closure_cause_code : guess.cause,
    action: isActionCode(fields?.closure_action_code) ? fields.closure_action_code : guess.action,
  }
}

function buildFormFromFields(fields) {
  const proposal = proposalFromFields(fields)
  return {
    causeCode: proposal.cause,
    actionCode: proposal.action,
    hours: fields?.closure_hours != null ? String(fields.closure_hours) : '',
    causeText: detailText(fields?.closure_root_cause, proposal.cause, 'cause'),
    actionText: detailText(fields?.closure_action, proposal.action, 'action'),
    closure_parts: fields?.closure_parts || '',
    test_eseguiti: fields?.test_eseguiti || '',
    suggested: proposal,
  }
}

function ReviewForm({ fields, transcription, setTranscription, transcribing, audioBlob, outboxId, error, report, user, onCancel, onSubmitted, haptic, toast }) {
  const [form, setForm] = useState(() => buildFormFromFields(fields))
  const [media, setMedia] = useState([])
  const [loading, setLoading] = useState(false)
  const ctx = useClosureContext({ machineId: report.machine_id || null })

  // Auto-popola il form quando fields arrivano dopo l'apertura della review
  // (PR 3 Fase 0). Una volta toccato dall'utente, non si rehydrata più.
  const formTouchedRef = useRef(false)
  useEffect(() => {
    if (formTouchedRef.current) return
    setForm(buildFormFromFields(fields))
  }, [fields])

  const update = (patch) => {
    formTouchedRef.current = true
    setForm(prev => ({ ...prev, ...patch }))
  }

  // Un pulsante toccato è confermato: la scritta «proposto» sparisce.
  const pick = (patch) => {
    formTouchedRef.current = true
    setForm(prev => ({
      ...prev, ...patch,
      suggested: {
        ...(prev.suggested || {}),
        ...('causeCode' in patch ? { cause: null } : {}),
        ...('actionCode' in patch ? { action: null } : {}),
      },
    }))
  }

  const repeat = findRepeatedFailure({
    reportId: report.id, causeCode: form.causeCode,
    componentId: report.component_id || null, recentClosures: ctx.recentClosures,
  })
  const analysis = analysisRequirement({ machine: ctx.machine, repeat })
  const missing = closureFormMissing({
    causeCode: form.causeCode, actionCode: form.actionCode, hours: form.hours,
    analysis, causeText: form.causeText,
  })
  const isValid = missing.length === 0

  const handleSubmit = async () => {
    if (!isValid) {
      toast.error(`Manca ${missing.join(', ')}`)
      return
    }
    setLoading(true)
    haptic.medium()
    try {
      const hoursNum = parseFloat(form.hours)
      // «vocale» se causa e azione sono quelle proposte dal vocale,
      // «manuale» se il tecnico le ha cambiate.
      const proposal = proposalFromFields(fields)
      const fromVoice = form.causeCode === proposal.cause && form.actionCode === proposal.action
      const closureData = {
        closure_hours: Number.isFinite(hoursNum) && hoursNum >= 0 ? hoursNum : null,
        closure_parts: form.closure_parts.trim() || null,
        ...closureTextsForSave(form),
        closure_cause_code: form.causeCode,
        closure_action_code: form.actionCode,
        closure_codes_source: fromVoice ? 'vocale' : 'manuale',
      }
      const oldStatus = report.status
      const reportUpdate = {
        status: 'risolta',
        ...closureData,
        closed_at: new Date().toISOString(),
      }
      const summary = closureSummary(closureData)
      const commentText = [
        `Chiusura vocale: ${summary}`,
        detailText(closureData.closure_root_cause, closureData.closure_cause_code, 'cause'),
        detailText(closureData.closure_action, closureData.closure_action_code, 'action'),
      ].filter(Boolean).join('\n')

      // Consegna unificata: chiusura (status + dati) + audio + commento.
      // Offline → tutto resta in coda durevole e parte da solo dopo.
      await submitVoice({
        outboxId,
        blob: audioBlob,
        context: 'tech_close',
        reportId: report.id,
        user,
        text: commentText,
        extraData: {
          source: 'voice',
          ...closureData,
          test_eseguiti: form.test_eseguiti.trim() || null,
        },
        media,
        reportUpdate,
        confidence: fields?.confidence ?? null,
      })

      // Activity + notifiche: best-effort in primo piano (solo online).
      db.addActivity(report.id, {
        type: 'status_change',
        from_status: oldStatus,
        to_status: 'risolta',
        user_id: user.id,
        user_name: user.name,
        detail: `Voce: chiuso — ${summary}`,
      }).catch(e => console.warn('[voice_close] activity failed:', e?.message))

      const recipients = new Set()
      if (report.created_by) recipients.add(report.created_by)
      if (report.assigned_to) recipients.add(report.assigned_to)
      recipients.delete(user.id)
      for (const targetId of recipients) {
        db.addNotification({
          type: 'status_change',
          title: `Risolto: ${report.title}`,
          body: `${user.name} ha chiuso il ticket (vocale)`,
          report_id: report.id,
          from_user: user.id,
          target_user: targetId,
        }).catch(e => console.warn('[voice_close] notif failed:', e?.message))
      }

      toast.success('Ticket chiuso')
      haptic.success?.()
      onSubmitted?.(reportUpdate)
    } catch (err) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        toast.success('Offline: chiusura e audio salvati, invio automatico al ritorno della linea')
        haptic.success?.()
        onSubmitted?.(null)
      } else {
        toast.error('Invio non riuscito: l\'audio è salvato in sospeso. ' + (err?.message || ''))
        setLoading(false)
      }
    }
  }

  return (
    <VoiceReviewShell
      title="Chiusura ticket"
      transcription={transcription}
      setTranscription={setTranscription}
      transcribing={transcribing}
      error={error}
      loading={loading}
      onCancel={onCancel}
      onSubmit={handleSubmit}
      submitLabel="Chiudi ticket"
      submitDisabled={!isValid}
      confidence={fields?.confidence}
      media={media}
      setMedia={setMedia}
      mediaUploadPath={`voice-close/${report.id}`}
    >
      <div style={{ marginBottom: 14 }}>
        <ClosureCodePicker
          causeCode={form.causeCode} actionCode={form.actionCode} hours={form.hours}
          suggested={form.suggested} onChange={pick} disabled={loading} />
      </div>

      {analysis && (
        <div style={{ marginBottom: 14 }}>
          <ClosureAnalysisBox
            analysis={analysis}
            value={form.causeText}
            onChange={v => update({ causeText: v })}
            disabled={loading} />
        </div>
      )}

      {!analysis && (
        <Field label="Perché è successo">
          <textarea
            value={form.causeText}
            onChange={(e) => update({ causeText: e.target.value })}
            rows={2}
            placeholder="Facoltativo. Es. cuscinetto consumato, filtri sporchi a monte"
            style={{ ...inputStyle, resize: 'vertical', minHeight: 60 }}
          />
        </Field>
      )}

      <Field label="Cosa hai fatto, in dettaglio">
        <textarea
          value={form.actionText}
          onChange={(e) => update({ actionText: e.target.value })}
          rows={2}
          placeholder="Facoltativo. Es. sostituzione pistoncino e pulizia filtri"
          style={{ ...inputStyle, resize: 'vertical', minHeight: 60 }}
        />
      </Field>

      <Field label="Ricambi utilizzati">
        <input
          type="text"
          value={form.closure_parts}
          onChange={(e) => update({ closure_parts: e.target.value })}
          maxLength={500}
          placeholder="Es. kit guarnizioni DN65, cuscinetto SKF 6205"
          style={inputStyle}
        />
      </Field>

      <Field label="Test eseguiti">
        <input
          type="text"
          value={form.test_eseguiti}
          onChange={(e) => update({ test_eseguiti: e.target.value })}
          maxLength={500}
          placeholder="Es. due cicli a vuoto, test pressione 6 bar"
          style={inputStyle}
        />
      </Field>
    </VoiceReviewShell>
  )
}

const inputStyle = {
  width: '100%',
  padding: '12px 14px',
  background: 'var(--color-surface-2)',
  border: '1px solid var(--color-border)',
  borderRadius: 12,
  color: 'var(--color-text)',
  fontSize: 14,
  fontFamily: 'inherit',
}

function Field({ label, required, children }) {
  return (
    <div style={{ marginBottom: 14 }}>
      <label style={{
        display: 'block', fontSize: 13, fontWeight: 700,
        color: required ? 'var(--color-text)' : 'var(--color-text-secondary)',
        marginBottom: 6,
      }}>
        {label}
      </label>
      {children}
    </div>
  )
}

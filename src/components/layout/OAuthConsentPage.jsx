/**
 * OAuthConsentPage — «Collegare Claude a ManuTech?» (v5.43)
 *
 * Quando un client MCP (Claude, Claude Code, Cursor…) si collega al server
 * MCP di ManuTech, Supabase Auth manda qui l'utente con
 * `?authorization_id=…`. Se non è entrato, App mostra prima il login e poi
 * torna qui (l'indirizzo resta lo stesso).
 *
 * La pagina dice chi chiede l'accesso, con quale account e cosa potrà fare
 * con quel ruolo, e passa la decisione a Supabase: approva o rifiuta, poi
 * il browser torna al client col codice (o con l'errore).
 *
 * Cosa può fare il client lo decidono il ruolo e le RLS, non questa
 * pagina: qui si spiega soltanto. Il testo va tenuto allineato agli
 * strumenti in supabase/functions/mcp/server.ts.
 */

import { useEffect, useState } from 'react'
import { Plug, Check, X, Eye, PenLine, Ban, LogOut } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import { ROLES } from '../../lib/constants'
import { Spinner } from '../ui'

const authorizationId = () => new URLSearchParams(window.location.search).get('authorization_id')

const hostOf = (url) => {
  try { return new URL(url).hostname } catch { return url || '' }
}

function Line({ icon: Icon, color, children }) {
  return (
    <li className="flex items-start gap-3" style={{ paddingTop: 10, paddingBottom: 10 }}>
      <span className="shrink-0 flex items-center justify-center rounded-xl"
        style={{ width: 36, height: 36, background: color + '22', color }} aria-hidden="true">
        <Icon size={18} />
      </span>
      <span className="text-[15px] text-themed leading-snug" style={{ paddingTop: 7 }}>{children}</span>
    </li>
  )
}

const bigButton = {
  minHeight: 56, borderRadius: 16, fontSize: 17, fontWeight: 700, width: '100%',
  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
}

export default function OAuthConsentPage() {
  const { user, logout } = useAuth()
  const [state, setState] = useState({ phase: 'loading' })
  const id = authorizationId()

  useEffect(() => {
    let alive = true
    async function load() {
      if (!supabase) return setState({ phase: 'error', message: 'Il collegamento con Claude richiede il server ManuTech: in modalità demo non è disponibile.' })
      if (!id) return setState({ phase: 'error', message: 'Manca il codice della richiesta. Ricomincia il collegamento da Claude.' })
      const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(id)
      if (!alive) return
      if (error) return setState({ phase: 'error', message: 'Richiesta scaduta o non valida. Ricomincia il collegamento da Claude.' })
      // Già autorizzato in passato: Supabase manda subito indietro.
      if (data?.redirect_url) {
        setState({ phase: 'done', approved: true })
        window.location.assign(data.redirect_url)
        return
      }
      setState({ phase: 'ask', details: data })
    }
    load()
    return () => { alive = false }
  }, [id])

  async function decide(approve) {
    setState(s => ({ ...s, phase: 'sending', approve }))
    const fn = approve ? supabase.auth.oauth.approveAuthorization : supabase.auth.oauth.denyAuthorization
    const { data, error } = await fn.call(supabase.auth.oauth, id, { skipBrowserRedirect: true })
    if (error || !data?.redirect_url) {
      setState({ phase: 'error', message: 'Non è stato possibile completare la richiesta. Ricomincia il collegamento da Claude.' })
      return
    }
    setState({ phase: 'done', approved: approve })
    window.location.assign(data.redirect_url)
  }

  const details = state.details
  const clientName = details?.client?.name || details?.client?.client_name || 'Un\'applicazione'
  const canWrite = user?.role === 'admin' || user?.role === 'tecnico'
  const role = ROLES[user?.role]?.label || user?.role

  return (
    <div className="min-h-screen min-h-[100dvh] bg-base flex items-center justify-center"
      style={{ padding: '6vw 5vw' }}>
      <main className="w-full max-w-md bg-surface-1 border border-token rounded-3xl"
        style={{ padding: 24 }} aria-labelledby="consent-title">
        <div className="flex items-center gap-3">
          <img src="/icons/maskable-512x512.png" alt="" aria-hidden="true"
            style={{ width: 48, height: 48, borderRadius: '50%' }} />
          <span className="text-muted" aria-hidden="true"><Plug size={20} /></span>
          <span className="flex items-center justify-center rounded-full bg-surface-2 text-themed font-bold"
            style={{ width: 48, height: 48, fontSize: 20 }} aria-hidden="true">
            {clientName.slice(0, 1).toUpperCase()}
          </span>
        </div>

        {state.phase === 'loading' && (
          <div className="flex items-center gap-3" style={{ marginTop: 24 }} role="status">
            <Spinner /> <span className="text-muted">Verifico la richiesta…</span>
          </div>
        )}

        {state.phase === 'error' && (
          <>
            <h1 id="consent-title" className="text-xl font-bold text-themed" style={{ marginTop: 20 }}>Collegamento non riuscito</h1>
            <p className="text-[15px] text-muted" style={{ marginTop: 8 }}>{state.message}</p>
          </>
        )}

        {state.phase === 'done' && (
          <>
            <h1 id="consent-title" className="text-xl font-bold text-themed" style={{ marginTop: 20 }}>
              {state.approved ? 'Collegato' : 'Accesso rifiutato'}
            </h1>
            <p className="text-[15px] text-muted" style={{ marginTop: 8 }}>
              Torno a {clientName}… Se non succede niente, puoi chiudere questa pagina.
            </p>
          </>
        )}

        {(state.phase === 'ask' || state.phase === 'sending') && details && (
          <>
            <h1 id="consent-title" className="text-xl font-bold text-themed" style={{ marginTop: 20 }}>
              Collegare {clientName} a ManuTech?
            </h1>
            <p className="text-[15px] text-muted" style={{ marginTop: 8 }}>
              Lavorerà con il tuo account: <strong className="text-themed">{user?.name}</strong> · {role}.
              Vedrà solo quello che vedi tu nell'app.
            </p>

            <ul style={{ marginTop: 16 }}>
              <Line icon={Eye} color="#22d3ee">
                Leggere macchine, targhette, pezzi, segnalazioni, scadenze, storico interventi e documenti.
              </Line>
              {canWrite ? (
                <Line icon={PenLine} color="#a78bfa">
                  Creare e aggiornare macchine, pezzi, dati di targa e piani di manutenzione; caricare documenti.
                  Quello che crea risulta fatto da te.
                </Line>
              ) : (
                <Line icon={PenLine} color="#94a3b8">
                  Niente modifiche: con il ruolo {role} l'accesso è in sola lettura.
                </Line>
              )}
              <Line icon={Ban} color="#f87171">
                Non può eliminare nulla né chiudere o modificare segnalazioni.
              </Line>
            </ul>

            {details.redirect_uri && (
              <p className="font-mono text-[11px] text-faint" style={{ marginTop: 12 }}>
                Dopo torni a {hostOf(details.redirect_uri)}
              </p>
            )}

            <div className="flex flex-col gap-3" style={{ marginTop: 20 }}>
              <button type="button" onClick={() => decide(true)} disabled={state.phase === 'sending'}
                className="press-scale text-white disabled:opacity-60"
                style={{ ...bigButton, background: 'var(--color-primary)', boxShadow: 'var(--shadow-glow-primary)' }}>
                {state.phase === 'sending' && state.approve ? <Spinner /> : <Check size={20} />}
                Consenti
              </button>
              <button type="button" onClick={() => decide(false)} disabled={state.phase === 'sending'}
                className="press-scale bg-surface-2 text-themed disabled:opacity-60" style={bigButton}>
                <X size={20} /> Rifiuta
              </button>
            </div>

            <button type="button" onClick={logout}
              className="flex items-center gap-2 text-[14px] text-muted text-left" style={{ marginTop: 18, minHeight: 44 }}>
              <LogOut size={16} /> Non sei {user?.name}? Esci ed entra con un altro account
            </button>
          </>
        )}
      </main>
    </div>
  )
}

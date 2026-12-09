/**
 * Icona e colore delle cartelle documenti in console (v5.47).
 *
 * Una sola tabella per tutti i punti della scheda macchina che mostrano
 * una cartella: le card della Documentazione, «Dove li metto?», l'albero
 * a sinistra, il trascinamento. In console le icone sono vettoriali
 * (lucide, come il resto della console): nitide a 14-24 px e col colore
 * che dice cos'è. Le figure 3D restano al telefono.
 *
 * id, label e desc delle cartelle vengono da lib/machineDocCategories.
 */
import {
  Image as ImageIcon, FileText, Zap, BookOpen, Wrench, Building,
  FileSignature, ShieldCheck, AlertTriangle,
} from 'lucide-react'

export const UNFILED = '__senza_cartella'

export const FOLDER_LOOK = {
  foto:                   { icon: ImageIcon,     color: '#5b8eff' },
  scheda_tecnica:         { icon: FileText,      color: '#e0a82e' },
  schema_elettrico:       { icon: Zap,           color: '#facc15' },
  manuale_uso:            { icon: BookOpen,      color: '#3ddc84' },
  manuale_manutenzione:   { icon: Wrench,        color: '#ff8a3d' },
  intervento_esterno:     { icon: Building,      color: '#8b6ff5' },
  contratto_manutenzione: { icon: FileSignature, color: '#e85d75' },
  certificato:            { icon: ShieldCheck,   color: '#5dd3b8' },
  [UNFILED]:              { icon: AlertTriangle, color: '#f59e0b' },
}

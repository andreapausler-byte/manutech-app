import { useState, useEffect, useRef } from 'react'
import { useAuth } from '../../contexts/AuthContext'
import { useTheme } from '../../contexts/ThemeContext'
import { db, isSupabaseConfigured } from '../../lib/supabase'
import { Home, ClipboardList, Plus, User, LogOut, Zap, X, Cog, MessageCircle, Wallet, Wrench, PenSquare, Sparkles, Mic, Calendar, ListTodo } from 'lucide-react'
import { useHaptic } from '../../hooks/useHaptic'
import { useToast } from '../../hooks/useToast'
import { useOnlineStatus } from '../../hooks/useOnlineStatus'
import { getAmbientColors } from '../../hooks/usePremiumUI'
import { useChatRealtime } from '../../hooks/useChatRealtime'
import { useDirectMessageRealtime } from '../../hooks/useDirectMessageRealtime'
import { useAutoNotifications } from '../../hooks/useAutoNotifications'
import { usePWA } from '../../hooks/usePWA'
import { InstallBanner, SafariInstallGuide, NotifPermissionBanner } from '../ui/PWABanners'
import OfflineBanner from '../ui/OfflineBanner'
import NotificationCenter from '../ui/NotificationCenter'
import SettingsPanel from '../ui/SettingsPanel'
import ReportsList from '../reports/ReportsList'
import NewReport from '../reports/NewReport'
import QuickReport from '../reports/QuickReport'
import ReportDetail from '../reports/ReportDetail'
import VoiceNewTicketFlow from '../voice/VoiceNewTicketFlow'
import PendingVoiceRecordings from '../voice/PendingVoiceRecordings'
import MobileMachinesList from '../machines/MobileMachinesList'
import MobileMachineDetail from '../machines/MobileMachineDetail'
import MachineFormScreen from '../machines/MachineFormScreen'
import ProfilePage from '../../pages/mobile/ProfilePage'
import MobileDashboard from '../../pages/mobile/MobileDashboard'
import TechnicianToday from '../../pages/mobile/TechnicianToday'
import WalletPage from '../../pages/mobile/WalletPage'
import AssistantPage from '../../pages/mobile/AssistantPage'
import CalendarioMobile from '../../pages/mobile/calendar/CalendarioMobile'
import ConversationList from '../messaging/ConversationList'
import ConversationView from '../messaging/ConversationView'

// ── FAB Config per tab ──
const REFINED_PRIMARY = 'linear-gradient(135deg, #4f46e5, #7c3aed)'
const REFINED_PRIMARY_SHADOW = '0 12px 30px rgba(124,58,237,0.45)'
const FAB_CONFIG = {
  today: { icon: Plus, label: 'Nuova segnalazione', action: 'report_menu', bg: REFINED_PRIMARY, shadow: REFINED_PRIMARY_SHADOW },
  home: { icon: Plus, label: 'Nuova segnalazione', action: 'report_menu', bg: REFINED_PRIMARY, shadow: REFINED_PRIMARY_SHADOW },
  reports: { icon: Plus, label: 'Nuova segnalazione', action: 'report_menu', bg: REFINED_PRIMARY, shadow: REFINED_PRIMARY_SHADOW },
  machines: { icon: Plus, label: 'Nuovo macchinario', action: 'new_machine', bg: 'linear-gradient(135deg, #22c55e, #16a34a)', shadow: '0 4px 20px rgba(34,197,94,0.35)' },
  messages: { icon: PenSquare, label: 'Nuova conversazione', action: 'new_conversation', bg: 'linear-gradient(135deg, #06b6d4, #0891b2)', shadow: '0 4px 20px rgba(6,182,212,0.35)' },
}

// ── FAB contestuale ──
function ContextualFAB({ tab, userRole, onNewReport, onQuickReport, onNewConversation, onNewMachine, onVoiceNewTicket }) {
  const [open, setOpen] = useState(false)
  const haptic = useHaptic()

  const config = FAB_CONFIG[tab]
  if (!config) return null

  const FabIcon = config.icon
  const isTechnician = userRole === 'tecnico'

  const handleFABClick = () => {
    haptic.medium()
    if (config.action === 'report_menu') {
      setOpen(o => !o)
    } else if (config.action === 'quick_report') {
      onQuickReport()
    } else if (config.action === 'new_report') {
      onNewReport()
    } else if (config.action === 'new_machine') {
      onNewMachine()
    } else if (config.action === 'new_conversation') {
      onNewConversation()
    }
  }

  const handleAction = (fn) => {
    setOpen(false)
    fn()
  }

  return (
    <>
      {/* Overlay — solo per report_menu */}
      {open && config.action === 'report_menu' && (
        <div className="fixed inset-0 bg-black/60 z-[48] backdrop-blur-sm" aria-hidden="true" onClick={() => setOpen(false)}
          style={{ animation: 'fadeIn 0.2s ease' }}
        />
      )}

      {/* Menu report (solo per home/reports) */}
      {config.action === 'report_menu' && (
        <div className={`fixed left-0 right-0 bottom-[140px] z-[49] flex flex-col items-center gap-[14px] px-[6vw] transition-all duration-300 ${
          open ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-8 pointer-events-none'
        }`}>
          {isTechnician ? (
            <>
              <button
                onClick={() => handleAction(onVoiceNewTicket)}
                className="w-full flex items-center justify-center gap-4 text-white rounded-2xl press-scale"
                style={{
                  padding: '18px 24px',
                  background: 'linear-gradient(135deg, #4f46e5, #7c3aed)',
                  boxShadow: '0 6px 28px rgba(124, 58, 237, 0.4)',
                  fontSize: 17, fontWeight: 700,
                }}
              >
                <Mic size={24} strokeWidth={2.5} />
                Crea con voce
              </button>
              <button
                onClick={() => handleAction(onNewReport)}
                className="w-full flex items-center justify-center gap-4 rounded-2xl press-scale"
                style={{
                  padding: '18px 24px',
                  background: 'var(--color-surface-1)',
                  border: '1px solid var(--color-border)',
                  color: 'var(--color-text)',
                  boxShadow: '0 6px 20px rgba(0,0,0,0.2)',
                  fontSize: 17, fontWeight: 700,
                }}
              >
                <ClipboardList size={24} strokeWidth={2.5} />
                Crea manualmente
              </button>
            </>
          ) : (
            <>
              <button
                onClick={() => handleAction(onQuickReport)}
                className="w-full flex items-center justify-center gap-4 text-white rounded-2xl press-scale"
                style={{
                  padding: '18px 24px',
                  background: 'linear-gradient(135deg, #f59e0b, #d97706)',
                  boxShadow: '0 6px 28px rgba(245, 158, 11, 0.35)',
                  fontSize: 17, fontWeight: 700,
                }}
              >
                <Zap size={24} strokeWidth={2.5} />
                Report Rapido
              </button>
              <button
                onClick={() => handleAction(onNewReport)}
                className="w-full flex items-center justify-center gap-4 text-white rounded-2xl press-scale"
                style={{
                  padding: '18px 24px',
                  background: REFINED_PRIMARY,
                  boxShadow: '0 6px 28px rgba(124, 58, 237, 0.4)',
                  fontSize: 17, fontWeight: 700,
                }}
              >
                <ClipboardList size={24} strokeWidth={2.5} />
                Report Completo
              </button>
            </>
          )}
        </div>
      )}

      {/* FAB button */}
      <button
        onClick={handleFABClick}
        aria-label={open ? 'Chiudi menu' : config.label}
        aria-expanded={config.action === 'report_menu' ? open : undefined}
        className={`fixed bottom-[76px] right-[16px] z-50 w-[56px] h-[56px] rounded-2xl flex items-center justify-center press-scale transition-all duration-200 ${
          open && config.action === 'report_menu' ? 'rotate-45' : ''
        }`}
        style={{
          background: open && config.action === 'report_menu' ? 'var(--color-surface-2)' : config.bg,
          boxShadow: open && config.action === 'report_menu' ? 'var(--shadow-md)' : config.shadow,
          animation: 'scaleIn 0.2s var(--ease-spring)',
        }}
      >
        {open && config.action === 'report_menu'
          ? <X size={26} strokeWidth={2.5} style={{ color: 'var(--color-text-secondary)' }} />
          : <FabIcon size={26} className="text-white" strokeWidth={2.5} />
        }
      </button>
    </>
  )
}

// Tab basati su ruolo — Design System (con Profilo per tutti)
const TABS_BY_ROLE = {
  admin: [
    { id: 'home', icon: Home, label: 'Dashboard' },
    { id: 'reports', icon: ClipboardList, label: 'Ticket' },
    { id: 'machines', icon: Cog, label: 'Macchine' },
    { id: 'messages', icon: MessageCircle, label: 'Messaggi' },
    { id: 'profile', icon: User, label: 'Profilo' },
  ],
  // Tecnico: «Oggi» per primo (segnalazioni nuove, scadenze, interventi in
  // una lista sola). Il Profilo si apre toccando il nome in alto.
  tecnico: [
    { id: 'today', icon: ListTodo, label: 'Oggi' },
    { id: 'reports', icon: ClipboardList, label: 'Ticket' },
    { id: 'calendar', icon: Calendar, label: 'Calendario' },
    { id: 'machines', icon: Cog, label: 'Macchine' },
    { id: 'messages', icon: MessageCircle, label: 'Messaggi' },
  ],
  operatore: [
    { id: 'home', icon: Home, label: 'Home' },
    { id: 'reports', icon: ClipboardList, label: 'I Miei Ticket' },
    { id: 'wallet', icon: Wallet, label: 'Wallet' },
    { id: 'messages', icon: MessageCircle, label: 'Messaggi' },
    { id: 'profile', icon: User, label: 'Profilo' },
  ],
}


export default function MobileLayout({ initialReportId, initialMachineId }) {
  const { user, logout } = useAuth()
  const { toggleMode, isDark } = useTheme()
  const [tab, setTab] = useState(user?.role === 'tecnico' ? 'today' : 'home')
  // Contatori del tab «Oggi» (agendaCounts): il badge rosso sono i ritardi
  const [todayCounts, setTodayCounts] = useState(null)
  const [screen, setScreen] = useState(null)
  // Elenco o mappa nel tab Macchine: sta qui, così tornando dalla scheda di
  // una macchina si ritrova la vista da cui si era partiti.
  const [machinesView, setMachinesView] = useState('list')
  const [selectedReport, setSelectedReport] = useState(null)
  // Componente preselezionato per la prossima segnalazione (aperta dalla
  // scheda di un pezzo). Viaggia a parte perché `selectedReport` porta già
  // il nome della macchina.
  const [reportComponentId, setReportComponentId] = useState(null)
  const [transitionClass, setTransitionClass] = useState('page-slide-in')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const haptic = useHaptic()
  const toast = useToast()
  const { isOnline, wasOffline } = useOnlineStatus()

  // ── Chat Realtime ──
  const { unreadByReport, totalUnread, markAsRead, refreshUnread } = useChatRealtime(user?.id)

  // ── DM Realtime ──
  const { unreadByConversation, totalUnreadDM, markDMAsRead } = useDirectMessageRealtime(user?.id)
  const [selectedConversation, setSelectedConversation] = useState(null)

  // ── Auto Notifications (scadenze manutenzione) ──
  // Scadenze manutenzione: in produzione le controlla il server ogni
  // mattina (migration 065, pg_cron). Il controllo dal telefono resta
  // solo in demo, dove il server non c'è: in produzione generava doppioni
  // e taceva quando nessuno apriva l'app.
  useAutoNotifications(isSupabaseConfigured() ? null : user?.id, user?.role)

  // ── PWA + Web Notifications ──
  // openReportById dichiarata più sotto: usiamo un ref per evitare TDZ
  const openReportByIdRef = useRef(null)
  const handleNotifClick = (data) => {
    if (data.report_id) openReportByIdRef.current?.(data.report_id)
  }
  const { notifPermission, canInstall, requestPermission, promptInstall, showNotification } = usePWA(handleNotifClick, { userId: user?.id, orgId: user?.org_id })

  // ── Deep link da email ──
  useEffect(() => {
    if (initialReportId) {
      openReportByIdRef.current?.(initialReportId)
      window.history.replaceState({}, '', '/')
    }
  }, [initialReportId])

  // ── History stack per gesto "back" Android (swipe-from-edge) ──
  // Ogni livello di navigazione push una entry in window.history e registra
  // una close fn. Sia il gesto Android (popstate) sia i bottoni back UI
  // (history.back) finiscono nello stesso handler: pop top of stack + esegui.
  const navStackRef = useRef([])

  const pushNavLayer = (closeFn) => {
    window.history.pushState({ manutech: Date.now() }, '')
    navStackRef.current = [...navStackRef.current, closeFn]
  }

  useEffect(() => {
    const onPop = () => {
      const stack = navStackRef.current
      if (stack.length === 0) return
      const closeFn = stack[stack.length - 1]
      navStackRef.current = stack.slice(0, -1)
      try { closeFn() } catch (e) { console.warn('[MobileLayout] nav close failed:', e) }
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const popNavLayer = () => {
    if (navStackRef.current.length === 0) return
    window.history.back()
  }

  const switchTab = (id) => {
    haptic.light()
    setTab(id)
    if (showNewConversation) popNavLayer()
  }

  // ── Navigazione con transizioni fluide ──
  const navigateTo = (screenName, data = null, extraCleanup = null) => {
    haptic.medium()
    setTransitionClass('page-slide-in')
    setSelectedReport(data)
    setScreen(screenName)
    pushNavLayer(() => {
      setTransitionClass('page-slide-back')
      setTimeout(() => {
        setScreen(null)
        setSelectedReport(null)
        if (extraCleanup) extraCleanup()
      }, 50)
    })
  }

  const goBack = () => {
    popNavLayer()
  }

  const openNewReport = () => navigateTo('new-report')

  // Segnalazione aperta dalla scheda di un pezzo: la macchina viaggia già
  // come dato della navigazione, il componente ha bisogno di un canale suo.
  const openNewReportForComponent = (machineName, componentId = null) => {
    setReportComponentId(componentId)
    navigateTo('new-report', machineName, () => setReportComponentId(null))
  }
  const openQuickReport = (machineName) => navigateTo('quick-report', machineName || null)
  const openReport = (report) => {
    // Segna la chat come letta quando apri il report
    markAsRead(report.id)
    navigateTo('report-detail', report)
  }

  const openReportById = async (reportId) => {
    try {
      const report = await db.getReport(reportId)
      if (report) openReport(report)
    } catch (e) {
      console.warn('[MobileLayout] openReportById failed', e)
    }
  }
  useEffect(() => { openReportByIdRef.current = openReportById })

  const openMachine = (machine) => navigateTo('machine-detail', machine)

  // QR sulla macchina (v5.38): /machines/<id> apre la scheda. Una volta,
  // poi l'indirizzo torna "/" così un ricaricamento non la riapre.
  const openedMachineLinkRef = useRef(false)
  useEffect(() => {
    if (!initialMachineId || openedMachineLinkRef.current) return
    openedMachineLinkRef.current = true
    window.history.replaceState({}, '', '/')
    db.getMachine(initialMachineId)
      .then(m => {
        if (!m) { toast.error('Macchina non trovata: il QR è di un\'altra azienda o la macchina è stata eliminata'); return }
        setTab('machines')
        openMachine(m)
      })
      .catch(() => toast.error('Macchina non trovata'))
  }, [initialMachineId]) // eslint-disable-line react-hooks/exhaustive-deps

  const openConversation = (conv) => {
    setSelectedConversation(conv)
    markDMAsRead(conv.id)
    navigateTo('conversation-detail', null, () => setSelectedConversation(null))
  }

  const [showNewConversation, setShowNewConversation] = useState(false)

  const handleNewConversation = () => {
    haptic.medium()
    setShowNewConversation(true)
    pushNavLayer(() => setShowNewConversation(false))
  }

  const closeNewConversation = () => {
    if (showNewConversation) popNavLayer()
  }

  const handleNewMachine = () => {
    haptic.medium()
    navigateTo('new-machine')
  }

  const handleCreated = () => {
    goBack()
    setTimeout(() => setTab('reports'), 100)
  }

  if (screen === 'new-report') {
    return (
      <div className={transitionClass}>
        <NewReport
          user={user}
          onBack={goBack}
          onCreated={handleCreated}
          preselectedMachine={typeof selectedReport === 'string' ? selectedReport : null}
          preselectedComponentId={reportComponentId}
        />
      </div>
    )
  }
  if (screen === 'quick-report') {
    return (
      <div className={transitionClass}>
        <QuickReport
          user={user}
          onBack={goBack}
          onCreated={handleCreated}
          preselectedMachine={typeof selectedReport === 'string' ? selectedReport : null}
        />
      </div>
    )
  }
  if (screen === 'report-detail' && selectedReport) {
    return (
      <div className={transitionClass}>
        <ReportDetail
          report={selectedReport}
          user={user}
          onBack={() => { refreshUnread(); goBack() }}
        />
      </div>
    )
  }
  if (screen === 'conversation-detail' && selectedConversation) {
    return (
      <div className={transitionClass} style={{ height: '100dvh' }}>
        <ConversationView
          conversation={selectedConversation}
          user={user}
          otherUser={selectedConversation.otherUser}
          variant="mobile"
          onBack={goBack}
          onMessageSent={() => markDMAsRead(selectedConversation.id)}
        />
      </div>
    )
  }
  if (screen === 'machine-detail' && selectedReport) {
    return (
      <div className={transitionClass}>
        <MobileMachineDetail
          machine={selectedReport}
          onBack={goBack}
          onViewReport={openReport}
          onQuickReport={openQuickReport}
          onNewReport={openNewReportForComponent}
          // Eliminare una macchina è da admin (migration 071): agli altri
          // il cestino non compare.
          onDelete={user?.role !== 'admin' ? null : async () => {
            if (!confirm(`Eliminare il macchinario "${selectedReport.name}"?`)) return
            try {
              await db.deleteMachine(selectedReport.id)
              haptic.success()
              toast.success('Macchinario eliminato')
              goBack()
            } catch (e) { toast.error('Errore: ' + e.message) }
          }}
        />
      </div>
    )
  }
  if (screen === 'new-machine') {
    return (
      <div className={transitionClass}>
        <MachineFormScreen
          onBack={goBack}
          // Appena creata si apre la sua scheda: il passo dopo è quasi
          // sempre aggiungere gruppi e pezzi.
          onSaved={(saved) => { goBack(); setTab('machines'); setTimeout(() => openMachine(saved), 100) }}
          onOpenExisting={(m) => { goBack(); setTab('machines'); setTimeout(() => openMachine(m), 100) }}
        />
      </div>
    )
  }
  if (screen === 'voice-new-ticket') {
    return (
      <div className={transitionClass}>
        <VoiceNewTicketFlow
          user={user}
          onBack={goBack}
          onCreated={(report) => {
            goBack()
            if (report) setTimeout(() => openReport(report), 100)
            else setTimeout(() => setTab('reports'), 100)
          }}
        />
      </div>
    )
  }

  return (
    <div className="min-h-screen min-h-[100dvh] flex flex-col ambient-glow bg-base"
      style={{ '--ambient-color': getAmbientColors(tab).color, '--ambient-color-2': getAmbientColors(tab).color2 }}>
      {/* Top Bar — Refined */}
      <header className="sticky top-0 z-40" style={{
        background: 'var(--color-surface-1)',
        borderBottom: '1px solid var(--color-border)',
        padding: '8px 16px 12px',
        transition: 'background 0.4s ease',
      }}>
        <div className="flex items-center" style={{ gap: 12 }}>
          {/* Logo e nome aprono il Profilo: per il tecnico non ha più un tab */}
          <button
            onClick={() => switchTab('profile')}
            aria-label={`Apri il profilo di ${user.name}`}
            aria-current={tab === 'profile' ? 'page' : undefined}
            className="flex items-center press-scale"
            style={{ gap: 12, flex: 1, minWidth: 0, background: 'transparent', border: 'none', cursor: 'pointer', textAlign: 'left', padding: 0 }}
          >
            <img
              src="/logo.png"
              alt=""
              style={{
                width: 40, height: 40, borderRadius: 12,
                objectFit: 'cover', flexShrink: 0, display: 'block',
              }}
            />
            <div style={{ flex: 1, minWidth: 0 }}>
              <span style={{ fontWeight: 600, fontSize: 15, color: 'var(--color-text)', display: 'block', lineHeight: 1.2, letterSpacing: -0.2 }}>ManuTech</span>
              <span style={{
                fontSize: 12, color: 'var(--color-text-muted)',
                display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              }}>{user.name}</span>
            </div>
          </button>
          <div className="flex items-center" style={{ gap: 8 }}>
            {/* Theme toggle ☀/☾ */}
            <button
              onClick={() => { haptic.light(); toggleMode() }}
              aria-label={isDark ? 'Passa a modalità chiara' : 'Passa a modalità scura'}
              className="press-scale"
              style={{
                width: 36, height: 36, borderRadius: 10,
                background: 'var(--color-surface-2)',
                border: '1px solid var(--color-border)',
                color: 'var(--color-text-secondary)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                cursor: 'pointer', fontSize: 16,
              }}
            >
              {isDark ? '☀' : '☾'}
            </button>
            <NotificationCenter userId={user.id} userRole={user.role} onOpenReport={openReportById} onNewNotifications={showNotification} variant="surface" />
            {/* Logout */}
            <button
              onClick={logout}
              aria-label="Disconnetti"
              className="press-scale"
              style={{
                width: 36, height: 36, borderRadius: 10,
                background: 'var(--color-surface-2)',
                border: '1px solid var(--color-border)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                cursor: 'pointer',
                color: 'var(--color-text-secondary)',
              }}
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </header>

      <OfflineBanner isOnline={isOnline} wasOffline={wasOffline} />

      {/* PWA Banners */}
      <InstallBanner canInstall={canInstall} onInstall={promptInstall} />
      <SafariInstallGuide />
      <NotifPermissionBanner permission={notifPermission} onRequest={requestPermission} />

      {/* Content */}
      <main className="flex-1 overflow-y-auto pb-[18vw] scroll-smooth relative z-[1]">
        <div className="animate-fade-in">
          {tab === 'today' && (
            <TechnicianToday
              user={user}
              unreadByReport={unreadByReport}
              onOpenReport={openReport}
              onOpenReportById={openReportById}
              onOpenCalendar={() => switchTab('calendar')}
              onCountsChange={setTodayCounts}
            />
          )}
          {tab === 'home' && <MobileDashboard user={user} onViewReport={openReport} onQuickReport={openQuickReport} />}
          {tab === 'reports' && (
            <ReportsList
              user={user}
              onSelectReport={openReport}
              unreadByReport={unreadByReport}
            />
          )}
          {tab === 'wallet' && <WalletPage />}
          {tab === 'assistant' && <AssistantPage onOpenReport={openReportById} />}
          {tab === 'calendar' && <CalendarioMobile onOpenReport={openReportById} />}
          {tab === 'machines' && (
            <MobileMachinesList onSelectMachine={openMachine} onOpenReport={openReport}
              view={machinesView} onViewChange={setMachinesView} />
          )}
          {tab === 'messages' && (
            <ConversationList
              user={user}
              onSelectConversation={(conv) => { closeNewConversation(); openConversation(conv) }}
              unreadByConversation={unreadByConversation}
              openNewChat={showNewConversation}
            />
          )}
          {tab === 'profile' && <ProfilePage onOpenWallet={() => switchTab('wallet')} />}
        </div>
      </main>

      <PendingVoiceRecordings />

      <ContextualFAB
        // Sulla mappa il "+" coprirebbe il foglio in basso
        tab={tab === 'machines' && machinesView === 'map' ? null : tab}
        userRole={user?.role}
        onNewReport={openNewReport}
        onQuickReport={() => openQuickReport()}
        onNewConversation={handleNewConversation}
        onNewMachine={handleNewMachine}
        onVoiceNewTicket={() => navigateTo('voice-new-ticket')}
      />

      {/* Settings Panel */}
      <SettingsPanel open={settingsOpen} onClose={() => setSettingsOpen(false)} userId={user.id} userRole={user.role} />

      {/* Bottom Nav — Design System */}
      <nav aria-label="Navigazione principale" className="fixed bottom-0 left-0 right-0 z-40 safe-area-bottom" style={{
        background: 'var(--color-surface-1)',
        borderTop: '1px solid var(--color-border)',
        padding: '6px 0 10px',
      }}>
        <div className="flex items-center justify-around max-w-md mx-auto">
          {(TABS_BY_ROLE[user?.role] || TABS_BY_ROLE.operatore).map(({ id, icon: Icon, label }) => {
            const active = tab === id
            const lateCount = id === 'today' ? (todayCounts?.late || 0) : 0
            const showBadge = (id === 'reports' && totalUnread > 0) || (id === 'messages' && totalUnreadDM > 0) || lateCount > 0
            const badgeCount = id === 'reports' ? totalUnread : id === 'messages' ? totalUnreadDM : lateCount
            return (
              <button key={id} onClick={() => switchTab(id)}
                aria-current={active ? 'page' : undefined}
                aria-label={showBadge ? `${label} (${badgeCount} ${id === 'today' ? 'in ritardo' : 'non letti'})` : label}
                className="flex flex-col items-center justify-center gap-0.5 flex-1 press-scale"
                style={{ minHeight: 48, background: 'transparent', border: 'none', cursor: 'pointer' }}
              >
                <div className="relative">
                  <Icon size={18} strokeWidth={active ? 2.5 : 1.8}
                    style={{ color: active ? 'var(--color-primary)' : 'var(--color-text-muted)', transition: 'color 0.2s' }} />
                  {showBadge && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-[16px] rounded-full text-[9px] font-bold text-white flex items-center justify-center px-1"
                      style={{ background: 'var(--color-danger)' }}>
                      {badgeCount > 9 ? '9+' : badgeCount}
                    </span>
                  )}
                </div>
                <span style={{
                  fontSize: 12,
                  fontWeight: active ? 600 : 400,
                  color: active ? 'var(--color-primary)' : 'var(--color-text-muted)',
                  transition: 'color 0.2s',
                }}>
                  {label}
                </span>
              </button>
            )
          })}
        </div>
      </nav>
    </div>
  )
}

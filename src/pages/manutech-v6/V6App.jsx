import React, { useCallback, useEffect, useMemo, useState, lazy, Suspense } from 'react'
import { LogOut, Sun, Moon, Settings, Bell, X } from 'lucide-react'
import { Shell, MT, fMono } from '../../components/manutech'
import { useAuth } from '../../contexts/AuthContext'
import { useTheme } from '../../contexts/ThemeContext'
import { V6NavigateProvider } from '../../contexts/V6NavigateContext'
import { V6TopBarProvider } from '../../contexts/V6TopBarContext'
import { NAV as ADMIN_NAV } from '../../lib/adminNav'
import NotificationCenter from '../../components/ui/NotificationCenter'
import SettingsPanel from '../../components/ui/SettingsPanel'
import { Spinner } from '../../components/ui'
import { usePWA } from '../../hooks/usePWA'
import { hasPlantMap } from '../../lib/plantMap'

const AdminDashboard = lazy(() => import('../admin/AdminDashboard'))
const AdminOptimization = lazy(() => import('../admin/AdminOptimization'))
const AdminReports = lazy(() => import('../admin/AdminReports'))
const AdminArchive = lazy(() => import('../admin/AdminArchive'))
const AdminMachines = lazy(() => import('../admin/AdminMachines'))
const AdminMaintenance = lazy(() => import('../admin/AdminMaintenance'))
const AdminUsers = lazy(() => import('../admin/AdminUsers'))
const AdminTechnicians = lazy(() => import('../admin/AdminTechnicians'))
const AdminNotifSettings = lazy(() => import('../admin/AdminNotifSettings'))
const AdminMessaging = lazy(() => import('../admin/AdminMessaging'))
const AdminLeaderboard = lazy(() => import('../admin/AdminLeaderboard'))
const AdminRewards = lazy(() => import('../admin/AdminRewards'))
const AdminSpareParts = lazy(() => import('../admin/AdminSpareParts'))
const AdminAssistantPage = lazy(() => import('../admin/AdminAssistantPage'))
const AdminCalendar = lazy(() => import('../admin/AdminCalendar'))
const AdminPlantMap = lazy(() => import('../admin/AdminPlantMap'))

function PageFallback() {
  return (
    <div className="flex items-center justify-center py-20" role="status" aria-label="Caricamento pagina">
      <Spinner />
    </div>
  )
}

function buildNavItems(adminNav, withPlantMap) {
  return adminNav
    .filter(n => n.id !== 'v6' && (!n.plantOnly || withPlantMap))
    .map(n => ({ route: n.id, label: n.label, IconCmp: n.icon }))
}

function V6TopBar({ title, crumbs, actionsRef }) {
  return (
    <div style={{
      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      padding: '14px 28px', borderBottom: `1px solid ${MT.border}`,
      background: MT.bg, position: 'sticky', top: 0, zIndex: 20,
    }}>
      <div style={{ minWidth: 0, flex: 1, paddingRight: 16 }}>
        {crumbs && (
          <div style={{
            fontFamily: fMono, fontSize: 12, color: MT.textMuted,
            letterSpacing: 0.6, marginBottom: 4, textTransform: 'uppercase',
          }}>{crumbs}</div>
        )}
        <h1 style={{ fontSize: 22, fontWeight: 600, letterSpacing: -0.2, margin: 0, lineHeight: 1.1, color: MT.text }}>
          {title}
        </h1>
      </div>
      {/* Riempito dalle pagine con <V6TopBarActions> */}
      <div ref={actionsRef} style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }} />
    </div>
  )
}

function AdminPageFrame({ title, crumbs, children, fullBleed = false, actionsRef }) {
  return (
    <>
      <V6TopBar title={title} crumbs={crumbs} actionsRef={actionsRef} />
      <div style={{
        flex: 1, minHeight: 0,
        background: 'var(--color-app-bg)',
        color: 'var(--color-text)',
        padding: fullBleed ? 0 : '28px 32px',
        display: fullBleed ? 'flex' : 'block',
        flexDirection: fullBleed ? 'column' : undefined,
      }}>
        {fullBleed ? (
          <Suspense fallback={<PageFallback />}>{children}</Suspense>
        ) : (
          <div style={{ maxWidth: 1280, margin: '0 auto' }}>
            <Suspense fallback={<PageFallback />}>{children}</Suspense>
          </div>
        )}
      </div>
    </>
  )
}

export default function V6App({ userName, initialReportId, initialMachineId }) {
  const { user, logout } = useAuth()
  const { toggleMode, isDark } = useTheme()
  const [route, setRoute] = useState(() =>
    initialReportId ? { name: 'reports' }
      // QR della macchina inquadrato da un admin: la sua scheda in console
      : initialMachineId ? { name: 'machines', machineId: initialMachineId }
        : { name: 'dashboard' }
  )
  useEffect(() => {
    if (initialMachineId) window.history.replaceState({}, '', '/')
  }, [initialMachineId])
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [topBarSlot, setTopBarSlot] = useState(null)

  const navigate = useCallback((name, params = {}) => {
    setRoute({ name, ...params })
  }, [])

  // Push anche sulla console: fino a ott 2026 l'admin da computer non si
  // iscriveva mai, e riceveva le notifiche solo con la pagina aperta.
  const handleNotifClick = useCallback((data) => {
    if (data?.report_id) navigate('reports', { reportId: data.report_id })
  }, [navigate])
  const { notifPermission, requestPermission } = usePWA(handleNotifClick, { userId: user?.id, orgId: user?.org_id })
  const [pushBannerHidden, setPushBannerHidden] = useState(() => {
    try { return localStorage.getItem('manutech_v6_push_banner') === 'hidden' } catch { return false }
  })
  const hidePushBanner = () => {
    setPushBannerHidden(true)
    try { localStorage.setItem('manutech_v6_push_banner', 'hidden') } catch { /* storage bloccato */ }
  }

  const withPlantMap = hasPlantMap(user?.org_id)
  const navItems = useMemo(() => buildNavItems(ADMIN_NAV, withPlantMap), [withPlantMap])
  const adminNavItem = ADMIN_NAV.find(n => n.id === route.name)

  const sidebarFooter = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, justifyContent: 'space-between' }}>
      <button
        onClick={toggleMode}
        title={isDark ? 'Modalità chiara' : 'Modalità scura'}
        style={{
          flex: 1, height: 32, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          background: MT.surface, border: `1px solid ${MT.border}`, color: MT.textMuted, cursor: 'pointer',
        }}
      >
        {isDark ? <Sun size={15}/> : <Moon size={15}/>}
      </button>
      <div style={{
        flex: 1, height: 32, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        background: MT.surface, border: `1px solid ${MT.border}`, color: MT.textMuted,
      }}>
        <NotificationCenter
          userId={user?.id}
          userRole={user?.role}
          onOpenReport={() => navigate('reports')}
        />
      </div>
      <button
        onClick={() => setSettingsOpen(true)}
        title="Impostazioni tema"
        style={{
          flex: 1, height: 32, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          background: MT.surface, border: `1px solid ${MT.border}`, color: MT.textMuted, cursor: 'pointer',
        }}
      >
        <Settings size={15}/>
      </button>
      <button
        onClick={logout}
        title="Disconnetti"
        style={{
          flex: 1, height: 32, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          background: MT.surface, border: `1px solid ${MT.border}`, color: MT.textMuted, cursor: 'pointer',
        }}
      >
        <LogOut size={15}/>
      </button>
    </div>
  )

  return (
    <div className="mt-scope" style={{ minHeight: '100vh' }}>
      <V6NavigateProvider value={navigate}>
        <V6TopBarProvider value={topBarSlot}>
          <Shell
            activeRoute={route.name}
            onNavigate={(r) => navigate(r)}
            userName={userName || user?.name}
            userSubtitle={user ? `${(user.role || '').toUpperCase()} · ${user?.org_name || 'MANUTECH'}` : 'ADMIN · MANUTECH'}
            navItems={navItems}
            versionLabel={`v${__APP_VERSION__} · CONSOLE`}
            sidebarFooter={sidebarFooter}
          >
            <AdminPageFrame
              title={adminNavItem?.label || 'Console'}
              crumbs={user?.org_name || 'ManuTech · Console'}
              fullBleed={route.name === 'calendar' || route.name === 'plant-map'}
              actionsRef={setTopBarSlot}
            >
              {route.name === 'dashboard' && <AdminDashboard onNavigate={(t) => navigate(t)} />}
              {route.name === 'optimization' && <AdminOptimization onNavigate={(t) => navigate(t)} />}
              {route.name === 'reports' && <AdminReports initialReportId={route.reportId || initialReportId} />}
              {route.name === 'archive' && <AdminArchive key={route.archiveMachine || 'all'} initialMachine={route.archiveMachine || ''} />}
              {route.name === 'calendar' && <AdminCalendar
                onNavigate={(name, params) => navigate(name, params)}
                initialMonth={route.calendarInitialMonth || null}
                initialOpenDay={route.calendarOpenDay || null}
                initialHighlightInterventionId={route.calendarHighlightInterventionId || null}
                forceShowCancelledOnce={Boolean(route.calendarForceShowCancelled)}
              />}
              {route.name === 'assistant' && <AdminAssistantPage onOpenReport={() => navigate('reports')} initialMachineId={route.machineId} />}
              {route.name === 'machines' && <AdminMachines key={route.machineId || 'all'} initialMachineId={route.machineId} onOpenAssistant={(machineId) => navigate('assistant', { machineId })} />}
              {route.name === 'plant-map' && withPlantMap && <AdminPlantMap
                onOpenMachine={(m) => navigate('machines', { machineId: m.id })}
                onOpenReport={(r) => navigate('reports', { reportId: r.id })}
              />}
              {route.name === 'maintenance' && <AdminMaintenance />}
              {route.name === 'spare-parts' && <AdminSpareParts />}
              {route.name === 'technicians' && <AdminTechnicians />}
              {route.name === 'leaderboard' && <AdminLeaderboard />}
              {route.name === 'rewards' && <AdminRewards />}
              {route.name === 'users' && <AdminUsers />}
              {route.name === 'messages' && <AdminMessaging />}
              {route.name === 'notifications' && <AdminNotifSettings />}
            </AdminPageFrame>
          </Shell>
        </V6TopBarProvider>
      </V6NavigateProvider>

      {notifPermission === 'default' && !pushBannerHidden && typeof Notification !== 'undefined' && (
        <div role="status" style={{
          position: 'fixed', right: 20, bottom: 20, zIndex: 60, maxWidth: 360,
          display: 'flex', alignItems: 'flex-start', gap: 12, padding: '14px 16px',
          background: MT.surface, border: `1px solid ${MT.border}`, color: MT.text,
          boxShadow: '0 12px 32px rgba(0,0,0,0.45)',
        }}>
          <Bell size={18} style={{ flexShrink: 0, marginTop: 2, color: MT.textMuted }} />
          <div style={{ flex: 1, fontSize: 13, lineHeight: 1.45 }}>
            <div style={{ fontWeight: 600, marginBottom: 4 }}>Attiva le notifiche del browser</div>
            <div style={{ color: MT.textMuted, marginBottom: 10 }}>
              Ti avvisiamo di nuove segnalazioni, messaggi e scadenze anche con la console chiusa.
            </div>
            <button onClick={() => { requestPermission(); hidePushBanner() }}
              style={{ padding: '6px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer', background: MT.text, color: MT.bg, border: 'none' }}>
              Attiva
            </button>
          </div>
          <button onClick={hidePushBanner} aria-label="Chiudi"
            style={{ background: 'transparent', border: 'none', color: MT.textMuted, cursor: 'pointer', padding: 0 }}>
            <X size={16} />
          </button>
        </div>
      )}

      <SettingsPanel open={settingsOpen} onClose={() => setSettingsOpen(false)} userId={user?.id} userRole={user?.role} />
    </div>
  )
}

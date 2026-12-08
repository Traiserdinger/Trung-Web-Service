import { useCallback, useEffect, useState } from 'react'
import { checkSession, logout } from './adminApi.ts'
import { CalendarPage } from './CalendarPage.tsx'
import { ColorsPage } from './ColorsPage.tsx'
import { HistoryPage } from './HistoryPage.tsx'
import { LoginPage } from './LoginPage.tsx'
import { OrderDetail } from './OrderDetail.tsx'
import { OrdersList } from './OrdersList.tsx'
import { Overview } from './Overview.tsx'
import { useHashRoute } from './route.ts'
import { SessionExpiredContext } from './session.ts'
import { Shell, type Section } from './Shell.tsx'
import { StatsProvider } from './StatsProvider.tsx'

export function AdminApp() {
  const route = useHashRoute()
  // undefined: đang kiểm tra phiên; null: cần đăng nhập; { owner }: đã đăng nhập.
  const [session, setSession] = useState<{ owner: boolean } | null | undefined>(undefined)
  useEffect(() => {
    let alive = true
    void checkSession().then((s) => alive && setSession(s))
    return () => {
      alive = false
    }
  }, [])
  const expire = useCallback(() => setSession(null), [])
  // Vừa đăng nhập xong: hỏi lại server để biết có phải chủ không.
  // Lỗi mạng lúc này vẫn coi là đã đăng nhập (không phải chủ); phiên sai thì trang con sẽ báo hết hạn.
  const loggedIn = useCallback(() => {
    void checkSession().then((s) => setSession(s ?? { owner: false }))
  }, [])
  async function doLogout() {
    try {
      await logout()
    } catch {
      // lỗi mạng khi đăng xuất: vẫn về màn hình đăng nhập, cookie sẽ tự hết hạn
    } finally {
      setSession(null)
    }
  }
  if (session === undefined) return <div className="min-h-screen bg-studio" />
  if (!session) return <LoginPage onLoggedIn={loggedIn} />
  const { owner } = session

  const detail = /^\/orders\/([^/]+)$/.exec(route.path)
  let section: Section = 'overview'
  let page = <Overview />
  if (route.path === '/colors') {
    section = 'colors'
    page = <ColorsPage />
  } else if (route.path === '/calendar') {
    section = 'calendar'
    page = <CalendarPage />
  } else if (owner && route.path === '/history') {
    section = 'history'
    page = <HistoryPage />
  } else if (detail) {
    section = 'orders'
    page = <OrderDetail code={decodeURIComponent(detail[1])} />
  } else if (route.path === '/orders') {
    section = 'orders'
    const status = route.params.get('status') ?? ''
    const q = route.params.get('q') ?? ''
    // key theo hash: bấm khối dây chuyền hoặc tìm ở Tổng quan thì mở danh sách với bộ lọc mới
    page = <OrdersList key={route.raw} initialStatus={status} initialQuery={q} />
  }
  return (
    <SessionExpiredContext.Provider value={expire}>
      <StatsProvider>
        <Shell section={section} owner={owner} onLogout={doLogout}>
          {page}
        </Shell>
      </StatsProvider>
    </SessionExpiredContext.Provider>
  )
}

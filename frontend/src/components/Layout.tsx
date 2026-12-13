import { Outlet, NavLink, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth'

function NavigationItem({ href, label, icon }: { href: string; label: string; icon?: React.ReactNode }) {
  return (
    <NavLink
      to={href}
      className={({ isActive }) =>
        `flex items-center gap-2 px-3 py-2 rounded-md text-sm font-medium transition-colors ${
          isActive
            ? 'bg-primary-50 text-primary-700'
            : 'text-gray-500 hover:text-gray-700 hover:bg-gray-50'
        }`
      }
    >
      {icon}
      {label}
    </NavLink>
  )
}

export function Layout() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()

  const handleLogout = () => {
    logout()
    navigate('/login')
  }

  if (!user) {
    return <Outlet />
  }

  const getNavigation = () => {
    switch (user.role) {
      case 'customer':
        return [
          { name: 'My Tickets', href: '/dashboard' },
          { name: 'Create Ticket', href: '/tickets/new' },
        ]
      case 'agent':
        return [
          { name: 'My Queue', href: '/dashboard' },
          { name: 'All Tickets', href: '/tickets' },
        ]
      case 'admin':
        return [
          { name: 'Dashboard', href: '/dashboard' },
          { name: 'Analytics', href: '/analytics' },
          { name: 'ML Evaluation', href: '/ml-evaluation' },
          { name: 'ML Monitoring', href: '/ml-monitoring' },
          { name: 'All Tickets', href: '/tickets' },
          { name: 'Users', href: '/users' },
          { name: 'Categories', href: '/categories' },
        ]
      default:
        return []
    }
  }

  const navigation = getNavigation()

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b border-gray-200 sticky top-0 z-40">
        <nav className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8" aria-label="Global">
          <div className="flex h-16 items-center justify-between">
            <div className="flex items-center">
              <div className="flex-shrink-0">
                <span className="text-xl font-semibold text-gray-900">SupportFlow</span>
              </div>
              <div className="hidden md:ml-8 md:flex md:space-x-4">
                {navigation.map((item) => (
                  <NavigationItem key={item.name} href={item.href} label={item.name} />
                ))}
              </div>
            </div>
            <div className="flex items-center gap-4">
              <div className="hidden sm:block text-sm text-gray-500">
                {user ? `${user.firstName} ${user.lastName} (${user.role})` : 'Guest'}
              </div>
              <button onClick={handleLogout} className="btn-secondary">
                Sign out
              </button>
            </div>
          </div>
        </nav>
      </header>
      <main className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8">
        <Outlet />
      </main>
    </div>
  )
}
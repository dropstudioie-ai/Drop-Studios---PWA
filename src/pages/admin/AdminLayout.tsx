import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { useAuth } from '../../auth/AuthProvider';
import { MemberViewPicker } from '../../components/MemberViewPicker';

const TABS = [
  ['', 'Overview'],
  ['finance', 'Finance'],
  ['timetable', 'Timetable'],
  ['bookings', 'Bookings'],
  ['wellhub', 'Wellhub'],
  ['events', 'Events'],
  ['feedback', 'Feedback'],
  ['thamires', 'Thamires'],
  ['gifts', 'Gift cards'],
  ['rentals', 'Studio rental'],
  ['calendar', 'Calendar'],
  ['customers', 'Members'],
  ['plans', 'Plans'],
  ['styles', 'Styles'],
  ['instructors', 'Instructors'],
  ['audit', 'Audit log'],
  ['settings', 'Settings'],
] as const;

export default function AdminLayout() {
  const { setPreview, canViewFinance } = useAuth();
  const navigate = useNavigate();
  const [picking, setPicking] = useState(false);
  const view = (m: 'member' | 'visitor') => { setPreview(m); navigate('/'); };
  return (
    <div className="container-page py-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-black">Studio admin</h1>
        <span className="flex gap-2">
          <button className="btn-outline btn-sm" onClick={() => setPicking(true)}>👀 Members view</button>
          <button className="btn-outline btn-sm" onClick={() => view('visitor')}>👀 Non-members view</button>
        </span>
      </div>
      <nav className="-mx-4 mt-4 flex gap-1 overflow-x-auto border-b border-line px-4 sm:mx-0 sm:px-0" aria-label="Admin sections">
        {TABS.filter(([path]) => path !== 'finance' || canViewFinance).map(([path, label]) => (
          <NavLink key={path} to={`/admin${path ? `/${path}` : ''}`} end={path === ''}
            className={({ isActive }) => `shrink-0 border-b-2 px-3 py-2.5 text-sm font-semibold ${isActive ? 'border-brand-600 text-brand-700' : 'border-transparent text-muted hover:text-ink'}`}>
            {label}
          </NavLink>
        ))}
      </nav>
      <div className="mt-6"><Outlet /></div>
      {picking && <MemberViewPicker onClose={() => setPicking(false)} />}
    </div>
  );
}

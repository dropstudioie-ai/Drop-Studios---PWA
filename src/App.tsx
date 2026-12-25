import { lazy, Suspense } from 'react';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './auth/AuthProvider';
import { RequireAdmin, RequireAuth, RequireStaff } from './auth/guards';
import { Layout } from './components/Layout';
import { PageSpinner, ToastProvider } from './components/ui';
import { isSupabaseConfigured } from './lib/supabase';
import Home from './pages/Home';
import Timetable from './pages/Timetable';
import { GUEST_WORKSHOPS } from './config/guestWorkshops';
import Memberships from './pages/Memberships';
import { ForgotPassword, Login, Register, ResetPassword } from './pages/Auth';
import { Privacy, Terms } from './pages/Legal';
import { Safeguarding } from './pages/Safeguarding';
import { WellhubInfo } from './pages/WellhubInfo';
import { CodeOfBehaviour } from './pages/CodeOfBehaviour';

const Checkout = lazy(() => import('./pages/Checkout'));
const CheckoutSuccess = lazy(() => import('./pages/CheckoutResult').then((m) => ({ default: m.CheckoutSuccess })));
const CheckoutCancelled = lazy(() => import('./pages/CheckoutResult').then((m) => ({ default: m.CheckoutCancelled })));
const Account = lazy(() => import('./pages/Account'));
const GuestWorkshopPage = lazy(() => import('./pages/GuestWorkshop'));
const GiftShop = lazy(() => import('./pages/Gift'));
const GiftRedeem = lazy(() => import('./pages/Gift').then((m) => ({ default: m.GiftRedeem })));
const GiftCardPrint = lazy(() => import('./pages/Gift').then((m) => ({ default: m.GiftCardPrint })));
const AdminGifts = lazy(() => import('./pages/admin/Gifts'));
const Rent = lazy(() => import('./pages/Rent'));
const Merch = lazy(() => import('./pages/Merch'));
const AdminRentals = lazy(() => import('./pages/admin/Rentals'));
const AdminFinance = lazy(() => import('./pages/admin/Finance'));
const AdminWellhub = lazy(() => import('./pages/admin/Wellhub'));
const AdminCalendar = lazy(() => import('./pages/admin/Calendar'));
const GetApp = lazy(() => import('./pages/GetApp'));
const YearReview = lazy(() => import('./pages/YearReview'));
const Teach = lazy(() => import('./pages/Teach'));
const TeachProfile = lazy(() => import('./pages/TeachProfile'));
const CheckInPage = lazy(() => import('./pages/CheckIn'));
const ScanPage = lazy(() => import('./pages/Scan'));
const ClassPage = lazy(() => import('./pages/ClassPage'));
const ClassesIndex = lazy(() => import('./pages/ClassPage').then((m) => ({ default: m.ClassesIndex })));
const Events = lazy(() => import('./pages/Events'));
const OrganiseEvent = lazy(() => import('./pages/Events').then((m) => ({ default: m.OrganiseEvent })));
const AdminEvents = lazy(() => import('./pages/admin/Events'));
const AdminFeedback = lazy(() => import('./pages/admin/Feedback'));
const AdminThamires = lazy(() => import('./pages/admin/Thamires'));
const FeedbackPage = lazy(() => import('./pages/Feedback'));
const AdminLayout = lazy(() => import('./pages/admin/AdminLayout'));
const AdminOverview = lazy(() => import('./pages/admin/Overview'));
const AdminTimetable = lazy(() => import('./pages/admin/Timetable'));
const AdminPlans = lazy(() => import('./pages/admin/Plans'));
const AdminCustomers = lazy(() => import('./pages/admin/Customers'));
const AdminStyles = lazy(() => import('./pages/admin/Catalogue').then((m) => ({ default: m.AdminStyles })));
const AdminInstructors = lazy(() => import('./pages/admin/Catalogue').then((m) => ({ default: m.AdminInstructors })));
const AdminBookings = lazy(() => import('./pages/admin/Misc').then((m) => ({ default: m.AdminBookings })));
const AdminAudit = lazy(() => import('./pages/admin/Misc').then((m) => ({ default: m.AdminAudit })));
const AdminSettings = lazy(() => import('./pages/admin/Misc').then((m) => ({ default: m.AdminSettings })));

function NotFound() {
  return (
    <div className="container-page py-16 text-center">
      <h1 className="text-3xl font-black">Page not found</h1>
      <Link to="/" className="btn-primary mt-6">Go home</Link>
    </div>
  );
}

function ConfigMissing() {
  return (
    <div className="container-page max-w-lg py-16">
      <h1 className="text-2xl font-black">Configuration needed</h1>
      <p className="mt-2 text-ink-soft">Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> (see <code>.env.example</code>) and rebuild.</p>
    </div>
  );
}

export default function App() {
  if (!isSupabaseConfigured) return <ConfigMissing />;
  return (
    <BrowserRouter>
      <AuthProvider>
        <ToastProvider>
          <Suspense fallback={<PageSpinner />}>
            <Routes>
              <Route element={<Layout />}>
                <Route index element={<Home />} />
                <Route path="timetable" element={<Timetable />} />
                <Route path="classes" element={<ClassesIndex />} />
                <Route path="classes/:slug" element={<ClassPage />} />
                <Route path="memberships" element={<Memberships />} />
                <Route path="login" element={<Login />} />
                <Route path="register" element={<Register />} />
                <Route path="forgot-password" element={<ForgotPassword />} />
                <Route path="reset-password" element={<ResetPassword />} />
                <Route path="terms" element={<Terms />} />
                <Route path="privacy" element={<Privacy />} />
                <Route path="safeguarding" element={<Safeguarding />} />
                <Route path="wellhub" element={<WellhubInfo />} />
                <Route path="code-of-behaviour" element={<CodeOfBehaviour />} />
                <Route path="app" element={<GetApp />} />
                <Route path="gift" element={<GiftShop />} />
                <Route path="rent" element={<Rent />} />
                <Route path="merch" element={<RequireAdmin><Merch /></RequireAdmin>} />
                {GUEST_WORKSHOPS.map((w) => <Route key={w.slug} path={w.slug} element={<GuestWorkshopPage slug={w.slug} />} />)}
                <Route path="gift/redeem" element={<RequireAuth><GiftRedeem /></RequireAuth>} />
                <Route path="gift/card/:id" element={<RequireAuth><GiftCardPrint /></RequireAuth>} />
                <Route path="checkout/success" element={<RequireAuth><CheckoutSuccess /></RequireAuth>} />
                <Route path="checkout/cancelled" element={<CheckoutCancelled />} />
                <Route path="checkout/:code" element={<RequireAuth><Checkout /></RequireAuth>} />
                <Route path="account" element={<RequireAuth><Account /></RequireAuth>} />
                <Route path="2026" element={<RequireAuth><YearReview /></RequireAuth>} />
                <Route path="feedback/:id" element={<RequireAuth><FeedbackPage /></RequireAuth>} />
                <Route path="checkin" element={<CheckInPage />} />
                <Route path="scan" element={<RequireAuth><ScanPage /></RequireAuth>} />
                <Route path="teach" element={<RequireStaff><Teach /></RequireStaff>} />
                <Route path="teach/profile" element={<RequireStaff><TeachProfile /></RequireStaff>} />
                <Route path="teach/events" element={<RequireStaff><Events /></RequireStaff>} />
                <Route path="teach/events/new" element={<RequireStaff><OrganiseEvent /></RequireStaff>} />
                <Route path="admin" element={<RequireAdmin><AdminLayout /></RequireAdmin>}>
                  <Route index element={<AdminOverview />} />
                  <Route path="timetable" element={<AdminTimetable />} />
                  <Route path="bookings" element={<AdminBookings />} />
                  <Route path="events" element={<AdminEvents />} />
                  <Route path="feedback" element={<AdminFeedback />} />
                  <Route path="thamires" element={<AdminThamires />} />
                  <Route path="gifts" element={<AdminGifts />} />
                  <Route path="rentals" element={<AdminRentals />} />
                  <Route path="finance" element={<AdminFinance />} />
                  <Route path="wellhub" element={<AdminWellhub />} />
                  <Route path="calendar" element={<AdminCalendar />} />
                  <Route path="customers" element={<AdminCustomers />} />
                  <Route path="plans" element={<AdminPlans />} />
                  <Route path="styles" element={<AdminStyles />} />
                  <Route path="instructors" element={<AdminInstructors />} />
                  <Route path="audit" element={<AdminAudit />} />
                  <Route path="settings" element={<AdminSettings />} />
                </Route>
                <Route path="*" element={<NotFound />} />
              </Route>
            </Routes>
          </Suspense>
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

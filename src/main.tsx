import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './App.css'
import { LoadingSkeleton } from './StatusPanel'
const Shop = lazy(() => import('./Shop.tsx'))
const ClerkProvider = lazy(() => import('@clerk/react').then((module) => ({ default: module.ClerkProvider })))
const Dashboard = lazy(() => import('./App.tsx'))
const CloudInventory = lazy(() => import('./CloudInventory.tsx'))
const StaffCheckout = lazy(() => import('./StaffCheckout.tsx'))

const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY
const path = window.location.pathname
const application = path === '/shop'
  ? <Shop />
  : path === '/staff/checkout'
    ? publishableKey
      ? <ClerkProvider publishableKey={publishableKey}><StaffCheckout /></ClerkProvider>
      : <main className="checkout-page"><p role="alert">Staff checkout requires Clerk sign-in configuration.</p></main>
    : publishableKey
      ? <ClerkProvider publishableKey={publishableKey}><CloudInventory /></ClerkProvider>
      : <><div className="demo-banner">DEMO MODE — sample/local browser data only. Do not use for live inventory or sales.</div><Dashboard /></>

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={<LoadingSkeleton label="Loading InventoryPro" />}>{application}</Suspense>
  </StrictMode>,
)

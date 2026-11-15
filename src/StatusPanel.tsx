import type { ReactNode } from 'react'
import { AlertCircle, Boxes } from 'lucide-react'

export const clerkSignInAppearance = {
  variables: {
    colorPrimary: '#0E2A1F',
    colorText: '#0E2A1F',
    colorBackground: '#ffffff',
    colorInputBackground: '#ffffff',
    borderRadius: '16px',
    fontFamily: '"Plus Jakarta Sans", sans-serif',
  },
}

export function friendlyError(reason: unknown): string {
  const message = reason instanceof Error ? reason.message : 'The request could not be completed.'
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(message)) {
    return 'We could not reach the service. Check your connection and try again.'
  }
  if (/could not load (business access|assigned stores|your stores)/i.test(message)) {
    return 'We could not load your store access. Please try again.'
  }
  return message
}

type StatusPanelProps = {
  title: string
  message: string
  onRetry?: () => void
  retryLabel?: string
  role?: 'alert' | 'status'
}

export function StatusPanel({ title, message, onRetry, retryLabel = 'Retry', role = 'alert' }: StatusPanelProps) {
  return (
    <section className="status-card" role={role}>
      <span className="status-icon" aria-hidden="true"><AlertCircle size={28} /></span>
      <h2>{title}</h2>
      <p>{message}</p>
      {onRetry && (
        <button className="primary-button" type="button" onClick={onRetry}>{retryLabel}</button>
      )}
    </section>
  )
}

export function LoadingSkeleton({ label = 'Loading' }: { label?: string }) {
  return (
    <section className="status-card status-loading" role="status" aria-label={label}>
      <span className="sr-only">{label}</span>
      <div className="skeleton skeleton-icon" />
      <div className="skeleton skeleton-line wide" />
      <div className="skeleton skeleton-line" />
      <div className="skeleton-grid" aria-hidden="true">
        <div className="skeleton skeleton-tile" />
        <div className="skeleton skeleton-tile" />
        <div className="skeleton skeleton-tile" />
        <div className="skeleton skeleton-tile" />
      </div>
    </section>
  )
}

export function LandingPage() {
  return (
    <main className="landing-page">
      <section className="landing-hero">
        <a className="landing-brand" href="/" aria-label="InventoryPro home">
          <span className="brand-mark"><Boxes size={22} /></span>
          <span className="landing-logo">Inventory<span>Pro</span></span>
        </a>
        <h1>Scan as you shop. Skip the queue.</h1>
        <p className="landing-lead">Add items as you walk the aisles, then show a basket code at the till.</p>
        <a className="lime-button" href="/shop">Start shopping</a>
      </section>
      <section className="landing-steps" aria-label="How it works">
        <article className="landing-step">
          <span>1</span>
          <h2>Scan</h2>
          <p>Use the camera or type a barcode to add products while you shop.</p>
        </article>
        <article className="landing-step">
          <span>2</span>
          <h2>Basket</h2>
          <p>Check quantities and the running total before you head to the till.</p>
        </article>
        <article className="landing-step">
          <span>3</span>
          <h2>Show code at till</h2>
          <p>Staff retrieve your basket and you pay at the store’s existing till.</p>
        </article>
      </section>
      <p className="landing-staff"><a href="/login">Staff sign in</a></p>
    </main>
  )
}

type StaffLoginPageProps = {
  heading: string
  description: string
  children: ReactNode
}

export function StaffLoginPage({ heading, description, children }: StaffLoginPageProps) {
  return (
    <main className="auth-split">
      <section className="auth-brand" aria-label="InventoryPro">
        <a className="landing-brand" href="/" aria-label="InventoryPro home">
          <span className="brand-mark"><Boxes size={22} /></span>
          <span className="landing-logo">Inventory<span>Pro</span></span>
        </a>
        <h1>Scan as you shop. Skip the queue.</h1>
        <p>Staff tools for live stock, till checkout, and store operations.</p>
      </section>
      <section className="auth-form">
        <div className="auth-form-card">
          <a className="auth-form-brand" href="/" aria-label="InventoryPro home">
            <span className="brand-mark"><Boxes size={22} /></span>
            <span className="landing-logo">Inventory<span>Pro</span></span>
          </a>
          <h1>{heading}</h1>
          <p>{description}</p>
          {children}
        </div>
      </section>
    </main>
  )
}

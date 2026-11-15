import type { ReactNode } from 'react'
import { AlertCircle, Boxes, ScanLine, Store } from 'lucide-react'
import './chooser.css'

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

function BrandLogo() {
  return <p className="landing-logo"><span className="brand-mark"><Boxes size={20} aria-hidden="true" /></span>Inventory<span>Pro</span></p>
}

export function LandingPage() {
  return (
    <main className="landing-page">
      <section className="landing-hero">
        <BrandLogo />
        <h1>Scan as you shop. Skip the queue.</h1>
        <p className="landing-lead">Choose how you are using InventoryPro.</p>
      </section>
      <section className="chooser" aria-label="Choose how to continue">
        <a className="chooser-card chooser-customer" href="/shop">
          <span className="chooser-icon"><ScanLine size={26} aria-hidden="true" /></span>
          <h2>I&rsquo;m shopping</h2>
          <p>Scan items as you shop and get one checkout code for the till.</p>
          <span className="chooser-cta">Start shopping &rarr;</span>
        </a>
        <a className="chooser-card" href="/login">
          <span className="chooser-icon"><Store size={26} aria-hidden="true" /></span>
          <h2>I work here</h2>
          <p>Cashiers and managers sign in to check out baskets and manage stock.</p>
          <span className="chooser-cta">Staff sign-in &rarr;</span>
        </a>
      </section>
      <section className="landing-steps" aria-label="How it works">
        <article className="landing-step"><span>1</span><h2>Scan</h2><p>Use the camera or type a barcode to add products while you shop.</p></article>
        <article className="landing-step"><span>2</span><h2>Basket</h2><p>Check quantities and the running total before you head to the till.</p></article>
        <article className="landing-step"><span>3</span><h2>Show code at till</h2><p>Staff scan your code and you pay at the store&rsquo;s existing till.</p></article>
      </section>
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
        <BrandLogo />
        <h1>Scan as you shop. Skip the queue.</h1>
        <p>Staff tools for live stock, till checkout, and store operations.</p>
      </section>
      <section className="auth-form">
        <div className="auth-form-card">
          <a className="auth-back" href="/">&larr; Back</a>
          <h1>{heading}</h1>
          <p>{description}</p>
          {children}
        </div>
      </section>
    </main>
  )
}
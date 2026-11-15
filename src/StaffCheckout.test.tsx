import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { useAuthMock } = vi.hoisted(() => ({ useAuthMock: vi.fn() }))

vi.mock('@clerk/react', () => ({
  SignIn: ({ routing }: { routing: string }) => <div data-testid="clerk-sign-in" data-routing={routing} />,
  useAuth: useAuthMock,
}))

import StaffCheckout from './StaffCheckout'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

beforeEach(() => {
  useAuthMock.mockReturnValue({ getToken: vi.fn(), isLoaded: true, isSignedIn: false })
})

describe('staff checkout authentication', () => {
  it('renders the Clerk sign-in form when the staff route is unauthenticated', () => {
    render(<StaffCheckout />)

    expect(screen.getByRole('heading', { name: 'Staff sign-in' })).toBeInTheDocument()
    expect(screen.getByTestId('clerk-sign-in')).toHaveAttribute('data-routing', 'hash')
  })

  it('distinguishes successful sign-in from missing database staff assignments', async () => {
    useAuthMock.mockReturnValue({
      getToken: vi.fn().mockResolvedValue('test-token'),
      isLoaded: true,
      isSignedIn: true,
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => '[]',
    }))

    render(<StaffCheckout />)

    expect(await screen.findByRole('status')).toHaveTextContent(
      'This staff account has no assigned business or store.',
    )
  })

  it('preselects a unique business and store, but leaves multiple stores unselected', async () => {
    useAuthMock.mockReturnValue({
      getToken: vi.fn().mockResolvedValue('test-token'),
      isLoaded: true,
      isSignedIn: true,
    })
    const workspaces = [
      { business_id: 'business-1', business_name: 'Shop One', role: 'manager', store_id: 'store-1', store_name: 'Main store', currency: 'USD' },
    ]
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(workspaces),
    }))

    const { unmount } = render(<StaffCheckout />)

    await waitFor(() => {
      expect(screen.getByLabelText('Business')).toHaveValue('business-1')
      expect(screen.getByLabelText('Assigned store')).toHaveValue('store-1')
    })

    unmount()
    const multipleStores = [
      ...workspaces,
      { ...workspaces[0], store_id: 'store-2', store_name: 'Second store' },
    ]
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(multipleStores),
    }))
    render(<StaffCheckout />)

    await waitFor(() => {
      expect(screen.getByLabelText('Business')).toHaveValue('business-1')
      expect(screen.getByLabelText('Assigned store')).toHaveValue('')
    })
  })
})

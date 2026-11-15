import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import App from './App'
import { seedProducts } from './inventory'

afterEach(() => {
  cleanup()
  window.localStorage.clear()
  vi.restoreAllMocks()
})

describe('InventoryPro dashboard', () => {
  it('shows live inventory and filters products by low stock', () => {
    render(<App />)
    expect(screen.getByRole('heading', { name: 'Inventory' })).toBeInTheDocument()
    expect(screen.getByText('Canvas Everyday Tote')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Low stock/ }))
    expect(screen.getByText('Ceramic Pour-over Set')).toBeInTheDocument()
    expect(screen.queryByText('Canvas Everyday Tote')).not.toBeInTheDocument()
  })

  it('adds a product and persists it to local storage', () => {
    render(<App />)
    fireEvent.click(screen.getAllByRole('button', { name: /Add product/ })[0])
    const dialog = screen.getByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Product name'), { target: { value: 'New Field Journal' } })
    fireEvent.change(within(dialog).getByLabelText('SKU'), { target: { value: 'NOTE-001' } })
    fireEvent.change(within(dialog).getByLabelText('Category'), { target: { value: 'Stationery' } })
    fireEvent.change(within(dialog).getByLabelText(/Unit price/), { target: { value: '18.50' } })
    fireEvent.change(within(dialog).getByLabelText('Quantity'), { target: { value: '12' } })
    fireEvent.change(dialog.querySelector('[name="reorderAt"]') as HTMLInputElement, { target: { value: '4' } })
    fireEvent.click(within(dialog).getByRole('button', { name: /Add product/ }))
    expect(screen.getByText('New Field Journal')).toBeInTheDocument()
    expect(JSON.parse(window.localStorage.getItem('inventorypro.products') ?? '[]')).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'New Field Journal', sku: 'NOTE-001', quantity: 12 })]))
  })

  it('supports quick stock adjustment without allowing inventory below zero', () => {
    render(<App />)
    const productRow = screen.getByText('Canvas Everyday Tote').closest('tr')
    expect(productRow).not.toBeNull()
    fireEvent.click(within(productRow as HTMLElement).getByRole('button', { name: 'Decrease Canvas Everyday Tote stock' }))
    expect(within(productRow as HTMLElement).getByText('37')).toBeInTheDocument()
    expect(JSON.parse(window.localStorage.getItem('inventorypro.products') ?? '[]')[0].quantity).toBe(37)
  })

  it('keeps a zero-stock product at zero when decrement is attempted', () => {
    const zeroStockProduct = { ...seedProducts[0], quantity: 0 }
    window.localStorage.setItem('inventorypro.products', JSON.stringify([zeroStockProduct]))
    render(<App />)

    const productRow = screen.getByText(zeroStockProduct.name).closest('tr')
    expect(productRow).not.toBeNull()
    const decrementButton = within(productRow as HTMLElement).getByRole('button', {
      name: `Decrease ${zeroStockProduct.name} stock`,
    })
    expect(decrementButton).toBeDisabled()
    fireEvent.click(decrementButton)

    expect(within(productRow as HTMLElement).getByText('0', { exact: true })).toBeInTheDocument()
    expect(JSON.parse(window.localStorage.getItem('inventorypro.products') ?? '[]')).toEqual([
      expect.objectContaining({ id: zeroStockProduct.id, quantity: 0 }),
    ])
  })

  it('preserves invalid saved inventory and prevents fallback samples from replacing it', () => {
    const saved = '{broken inventory data'
    window.localStorage.setItem('inventorypro.products', saved)
    render(<App />)

    expect(screen.getByRole('alert')).toHaveTextContent('could not be validated and has been preserved')
    fireEvent.click(screen.getAllByRole('button', { name: /Add product/ })[0])
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(window.localStorage.getItem('inventorypro.products')).toBe(saved)
  })

  it('does not show a product as saved when browser storage rejects the write', () => {
    render(<App />)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError')
    })
    fireEvent.click(screen.getAllByRole('button', { name: /Add product/ })[0])
    const dialog = screen.getByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Product name'), { target: { value: 'Unsaved item' } })
    fireEvent.change(within(dialog).getByLabelText('SKU'), { target: { value: 'UNSAVED-001' } })
    fireEvent.change(within(dialog).getByLabelText(/Unit price/), { target: { value: '3.50' } })
    fireEvent.change(within(dialog).getByLabelText('Quantity'), { target: { value: '2' } })
    fireEvent.change(dialog.querySelector('[name="reorderAt"]') as HTMLInputElement, { target: { value: '1' } })
    fireEvent.click(within(dialog).getByRole('button', { name: /Add product/ }))

    expect(screen.queryByText('Unsaved item')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('could not be saved')
  })
})

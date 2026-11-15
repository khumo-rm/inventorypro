import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { decodeMock, stopMock } = vi.hoisted(() => ({
  decodeMock: vi.fn(),
  stopMock: vi.fn(),
}))

vi.mock('@zxing/browser', () => ({
  BrowserMultiFormatReader: class {
    async decodeFromVideoDevice() {
      decodeMock()
      return { stop: stopMock }
    }
  },
}))

import BarcodeScanner from './BarcodeScanner'

afterEach(() => {
  cleanup()
})

beforeEach(() => {
  decodeMock.mockClear()
  stopMock.mockClear()
})

describe('barcode scanner camera lifecycle', () => {
  it('prevents a second camera session until the active session is stopped', async () => {
    const user = userEvent.setup()
    render(<BarcodeScanner title="Test scanner" onScan={vi.fn()} onClose={vi.fn()} />)
    const startButton = screen.getByRole('button', { name: 'Start camera' })

    await user.click(startButton)
    await waitFor(() => expect(startButton).toBeDisabled())
    expect(decodeMock).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'Stop camera' }))
    expect(stopMock).toHaveBeenCalledTimes(1)
    expect(startButton).toBeEnabled()

    await user.click(startButton)
    await waitFor(() => expect(decodeMock).toHaveBeenCalledTimes(2))
  })
})

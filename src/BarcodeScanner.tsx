import { useEffect, useRef, useState } from 'react'
import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser'

type BarcodeScannerProps = {
  onScan: (value: string) => void
  onClose: () => void
  title: string
}

export default function BarcodeScanner({ onScan, onClose, title }: BarcodeScannerProps) {
  const video = useRef<HTMLVideoElement>(null)
  const controls = useRef<IScannerControls | null>(null)
  const lastScanned = useRef({ value: '', at: 0 })
  const [error, setError] = useState('')
  const [starting, setStarting] = useState(false)
  const [cameraActive, setCameraActive] = useState(false)
  const startingRef = useRef(false)

  useEffect(() => () => {
    controls.current?.stop()
    const stream = video.current?.srcObject
    if (typeof MediaStream !== 'undefined' && stream instanceof MediaStream) stream.getTracks().forEach((track) => track.stop())
  }, [])

  async function startCamera() {
    if (!video.current || startingRef.current || controls.current) return
    startingRef.current = true
    setStarting(true)
    setError('')
    const reader = new BrowserMultiFormatReader()
    try {
      controls.current = await reader.decodeFromVideoDevice(undefined, video.current, (result, _decodeError, activeControls) => {
        controls.current = activeControls
        if (!result) return
        const value = result.getText().trim()
        const now = Date.now()
        if (!value || (lastScanned.current.value === value && now - lastScanned.current.at < 1400)) return
        lastScanned.current = { value, at: now }
        onScan(value)
      })
      setCameraActive(true)
    } catch {
      setError('Camera access failed. Check browser permissions or enter the barcode manually.')
    } finally {
      startingRef.current = false
      setStarting(false)
    }
  }

  function stopCamera() {
    controls.current?.stop()
    controls.current = null
    setCameraActive(false)
    const stream = video.current?.srcObject
    if (typeof MediaStream !== 'undefined' && stream instanceof MediaStream) stream.getTracks().forEach((track) => track.stop())
  }

  return (
    <section className="scanner-panel" aria-label={title}>
      <div className="scanner-panel-heading">
        <strong>{title}</strong>
        <button className="secondary-button" type="button" onClick={() => { stopCamera(); onClose() }}>Close scanner</button>
      </div>
      <video ref={video} className="scanner-video" muted playsInline aria-label="Camera preview for barcode scanning" />
      {error && <p role="alert" className="shop-error">{error}</p>}
      <div className="shop-actions">
        <button className="primary-button" type="button" onClick={() => void startCamera()} disabled={starting || cameraActive}>
          {starting ? 'Starting camera…' : 'Start camera'}
        </button>
        <button className="secondary-button" type="button" onClick={stopCamera}>Stop camera</button>
      </div>
      <p className="shop-muted">Scanning requires camera permission and a secure (HTTPS) page, except on localhost.</p>
    </section>
  )
}

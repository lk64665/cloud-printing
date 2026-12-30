import { Scanner, setZXingModuleOverrides } from '@yudiel/react-qr-scanner'
import decoderUrl from '../../node_modules/zxing-wasm/dist/reader/zxing_reader.wasm?url'

// iPhones and most laptops need this decoder. Serve it from this site instead of a third-party CDN.
setZXingModuleOverrides({
  locateFile: (path: string, prefix: string) => path.endsWith('.wasm') ? decoderUrl : prefix + path,
})

export default function QrScanner({ onRead, onFail }: { onRead: (text: string) => void; onFail: () => void }) {
  return (
    <Scanner
      formats={['qr_code']}
      onScan={codes => { for (const code of codes) onRead(code.rawValue) }}
      onError={error => {
        console.error('QR scanner error:', error)
        onFail()
      }}
      // The library's default minimum size rejects basic 640 by 480 cameras.
      constraints={{ facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }}
      scanDelay={100}
    />
  )
}

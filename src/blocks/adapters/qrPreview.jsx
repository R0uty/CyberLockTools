import React from 'react'
import { QRCodeCanvas } from 'qrcode.react'

const LEVELS = ['L', 'M', 'Q', 'H']

// The QR code for a saved qr block; nothing when the text is blank. Older notes may lack keys.
export default function QrPreview({ input }) {
  const text = String(input?.text ?? '')
  if (!text.trim()) return null
  const size = Math.min(500, Math.max(100, Number(input?.size) || 200))
  const level = LEVELS.includes(input?.level) ? input.level : 'H'
  return (
    <div className="rb-block__preview">
      <QRCodeCanvas value={text} size={size} level={level} includeMargin />
    </div>
  )
}

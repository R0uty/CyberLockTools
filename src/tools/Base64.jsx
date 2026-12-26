import React, { useId, useState } from 'react'
import { copyText } from '../utils/clipboard'
import { decodeText, encodeText } from '../utils/base64Text'
import { useSEO } from '../hooks/useSEO'

export default function Base64() {
  useSEO({
    title: 'Base64',
    description: 'Encode and decode Base64 strings.',
  })
  const [input, setInput] = useState('')
  const [output, setOutput] = useState('')
  const [error, setError] = useState('')
  const [binary, setBinary] = useState(false)
  const inputId = useId()
  const outputId = useId()

  const handleEncode = () => {
    setError('')
    setBinary(false)
    try {
      if (!input.trim()) {
        setError('Please enter text to encode')
        setOutput('')
        return
      }
      setOutput(encodeText(input))
    } catch (err) {
      setError(`Encoding failed: ${err.message}`)
      setOutput('')
    }
  }

  const handleDecode = () => {
    setError('')
    setBinary(false)
    try {
      if (!input.trim()) {
        setError('Please enter text to decode')
        setOutput('')
        return
      }

      const decoded = decodeText(input)
      setOutput(decoded.text)
      setBinary(decoded.binary)
    } catch {
      setError('Invalid Base64 input. Please check your input and try again.')
      setOutput('')
    }
  }

  const handleCopy = () => {
    if (!output) {
      setError('Nothing to copy. Please encode or decode first.')
      return
    }
    copyText(output)
  }

  const handleClear = () => {
    setInput('')
    setOutput('')
    setError('')
    setBinary(false)
  }

  return (
    <div className="tool-page">
      <div className="tool-header">
        <h1>Base64</h1>
        <p>Encode and decode Base64 strings.</p>
      </div>

      <div className="tool-container">
        <div className="button-group">
          <button onClick={handleEncode} className="action-btn encode-btn">
            Encode
          </button>
          <button onClick={handleDecode} className="action-btn decode-btn">
            Decode
          </button>
          <button onClick={handleClear} className="action-btn clear-btn">
            Clear
          </button>
        </div>

        {error && (
          <div className="error-message" role="alert">
            {error}
          </div>
        )}

        <div className="tool-row">
          <div className="textarea-group">
            <label htmlFor={inputId}>Input Text</label>
            <textarea
              id={inputId}
              value={input}
              onChange={(e) => {
                setInput(e.target.value)
                setError('')
              }}
              placeholder="Enter text to encode or Base64 to decode..."
              className="textarea"
              rows="10"
            />
          </div>

          <div className="textarea-group">
            <label htmlFor={outputId}>Output</label>
            <textarea
              id={outputId}
              value={output}
              readOnly
              className="textarea output"
              rows="10"
            />
            {binary && (
              <p role="status">This is binary data, not UTF-8 text. Each character stands for one byte.</p>
            )}
            {output && (
              <button onClick={handleCopy} className="copy-btn">
                Copy to Clipboard
              </button>
            )}
          </div>
        </div>

        <div className="info-box">
          <h4>About Base64</h4>
          <p>
            Base64 is a binary-to-text encoding scheme that represents binary data in an ASCII string format.
            It's commonly used for encoding data for transmission over text-only protocols like email and HTTP.
          </p>
        </div>
      </div>
    </div>
  )
}

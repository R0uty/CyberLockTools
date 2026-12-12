import React, { Suspense, useId, useState } from 'react'
import { titleForSlug } from '../blocks/toolSlugs'
import { adapterFor } from '../blocks/adapters'
import { SeoContext } from '../hooks/seoContext'
import { TOOL_COMPONENTS } from '../shell/toolComponents'

const FALLBACK = "This tool's input is not saved in the note yet."

const asText = (value) => (value === undefined || value === null ? '' : String(value))

function Field({ field, value, onChange }) {
  const id = useId()
  const update = (event) => onChange(field.name, event.target.value)
  let control
  if (field.kind === 'textarea') {
    control = <textarea id={id} value={value} onChange={update} rows={3} spellCheck={false} />
  } else if (field.kind === 'select') {
    control = (
      <select id={id} value={value} onChange={update}>
        {(field.options || []).map((option) => (
          <option key={option} value={option}>{option}</option>
        ))}
      </select>
    )
  } else {
    control = <input id={id} type="text" value={value} onChange={update} spellCheck={false} />
  }
  return (
    <div className="rb-block__field">
      <label htmlFor={id}>{field.label}</label>
      {control}
    </div>
  )
}

function runAdapter(adapter, input) {
  try {
    return adapter.run(input)
  } catch (err) {
    return { error: String(err?.message ?? err) }
  }
}

function AdapterForm({ adapter, parsed, onChange }) {
  // The error is not saved in the note; it is shown only while the input it came from is current.
  const [failure, setFailure] = useState(null)
  const savedInput = JSON.stringify(parsed.input)

  const change = (name, value) => {
    const input = { ...parsed.input, [name]: value }
    const result = runAdapter(adapter, { ...adapter.defaults, ...input })
    const error = result && typeof result.error === 'string' ? result.error : null
    setFailure(error ? { input: JSON.stringify(input), error } : null)
    onChange({ input, output: error ? '' : asText(result?.output) })
  }

  return (
    <div className="rb-block__body">
      <div className="rb-block__fields">
        {adapter.fields.map((field) => (
          <Field
            key={field.name}
            field={field}
            value={asText(parsed.input[field.name] ?? adapter.defaults?.[field.name])}
            onChange={change}
          />
        ))}
      </div>
      {failure && failure.input === savedInput ? (
        <p className="rb-block__message rb-block__message--error">{failure.error}</p>
      ) : parsed.output ? (
        <pre className="rb-block__output" aria-label="Output">{parsed.output}</pre>
      ) : null}
    </div>
  )
}

class EmbedBoundary extends React.Component {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (this.state.failed) {
      return <p className="rb-block__message rb-block__message--error">This tool could not be displayed.</p>
    }
    return this.props.children
  }
}

// The tool is shown as-is: nothing it does is saved in the note, and it must not change the page title or meta.
function EmbeddedTool({ title }) {
  const Component = TOOL_COMPONENTS[title]
  if (!Component) return null
  return (
    <div className="rb-block__embed">
      <EmbedBoundary>
        <SeoContext.Provider value={{ enabled: false }}>
          <Suspense fallback="Loading tool…">
            <Component />
          </Suspense>
        </SeoContext.Provider>
      </EmbedBoundary>
    </div>
  )
}

function CardBody({ slug, title, parsed, onChange }) {
  if (!title) return <p className="rb-block__message">{`Unknown tool block "${slug}"`}</p>
  if (!parsed.ok) return <p className="rb-block__message rb-block__message--error">{parsed.error}</p>
  const adapter = adapterFor(slug)
  if (!adapter) {
    return (
      <div className="rb-block__body">
        <p className="rb-block__message">{FALLBACK}</p>
        <EmbeddedTool title={title} />
      </div>
    )
  }
  return <AdapterForm adapter={adapter} parsed={parsed} onChange={onChange} />
}

export default function ToolBlockCard({ slug, parsed, onChange, onEditSource, onOpenTool }) {
  const title = titleForSlug(slug)
  return (
    <div className="rb-block__card" role="group" aria-label={title ?? `Tool block ${slug}`}>
      <div className="rb-block__header">
        <span className="rb-block__title">{title ?? 'Unknown tool'}</span>
        <code className="rb-block__slug">{slug}</code>
        <span className="rb-block__actions">
          {title && (
            <button type="button" onClick={onOpenTool ?? undefined} disabled={!onOpenTool}>Open in tab</button>
          )}
          <button type="button" onClick={onEditSource}>Edit source</button>
        </span>
      </div>
      <CardBody slug={slug} title={title} parsed={parsed} onChange={onChange} />
    </div>
  )
}

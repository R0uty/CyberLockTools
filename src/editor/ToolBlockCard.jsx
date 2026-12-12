import React, { Suspense, useEffect, useId, useRef, useState } from 'react'
import { titleForSlug } from '../blocks/toolSlugs'
import { adapterFor, hasAdapter, loadAdapter } from '../blocks/adapters'
import { SeoContext } from '../hooks/seoContext'
import { TOOL_COMPONENTS } from '../shell/toolComponents'

const FALLBACK = "This tool's input is not saved in the note yet."
const LOAD_FAILED = "This tool's saved form could not be loaded."
const SECRET_HINT = 'Not saved in the note'

const asText = (value) => (value === undefined || value === null ? '' : String(value))
const isNumber = (value) => typeof value === 'number' && Number.isFinite(value)

// `value` is whatever the note holds, so a hand-edited value of the wrong type must still display.
function Field({ field, value, fallback, onChange }) {
  const id = useId()
  const hintId = useId()
  const update = (event) => onChange(field.name, event.target.value)
  let control
  if (field.kind === 'textarea') {
    control = <textarea id={id} value={asText(value)} onChange={update} rows={3} spellCheck={false} />
  } else if (field.kind === 'select') {
    control = (
      <select id={id} value={asText(value)} onChange={update}>
        {(field.options || []).map((option) => (
          <option key={option} value={option}>{option}</option>
        ))}
      </select>
    )
  } else if (field.kind === 'checkbox') {
    return (
      <div className="rb-block__field rb-block__field--checkbox">
        <input id={id} type="checkbox" checked={value === true} onChange={(event) => onChange(field.name, event.target.checked)} />
        <label htmlFor={id}>{field.label}</label>
      </div>
    )
  } else if (field.kind === 'number') {
    const updateNumber = (event) => {
      const text = event.target.value
      const number = Number(text)
      onChange(field.name, text.trim() === '' || !Number.isFinite(number) ? fallback : number)
    }
    control = <input id={id} type="number" value={isNumber(value) ? value : ''} onChange={updateNumber} />
  } else {
    control = (
      <input
        id={id}
        type={field.secret ? 'password' : 'text'}
        value={asText(value)}
        onChange={update}
        spellCheck={false}
        autoComplete={field.secret ? 'off' : undefined}
        aria-describedby={field.secret ? hintId : undefined}
      />
    )
  }
  return (
    <div className="rb-block__field">
      <label htmlFor={id}>{field.label}</label>
      {control}
      {field.secret && <span id={hintId} className="rb-block__hint">{SECRET_HINT}</span>}
    </div>
  )
}

const errorText = (err) => String(err?.message ?? err)

function runAdapter(adapter, input) {
  try {
    return adapter.run(input)
  } catch (err) {
    return { error: errorText(err) }
  }
}

const isThenable = (value) => value !== null && typeof value === 'object' && typeof value.then === 'function'

function withoutKeys(object, keys) {
  return Object.fromEntries(Object.entries(object).filter(([key]) => !keys.includes(key)))
}

function AdapterForm({ adapter, parsed, onChange }) {
  // The error is not saved in the note; it is shown only while the input it came from is current.
  const [failure, setFailure] = useState(null)
  // Secret values live only here: never in the note, gone when the card remounts.
  const [secrets, setSecrets] = useState({})
  const runCount = useRef(0)
  const mounted = useRef(false)
  const latestOnChange = useRef(onChange)
  useEffect(() => {
    latestOnChange.current = onChange
  })
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const secretNames = adapter.fields.filter((field) => field.secret).map((field) => field.name)
  const savedInput = JSON.stringify(parsed.input)

  const save = (input, result) => {
    const error = result && typeof result.error === 'string' ? result.error : null
    setFailure(error ? { input: JSON.stringify(input), error } : null)
    latestOnChange.current({ input, output: error ? '' : asText(result?.output) })
  }

  const change = (name, value) => {
    const nextSecrets = secretNames.includes(name) ? { ...secrets, [name]: value } : secrets
    if (nextSecrets !== secrets) setSecrets(nextSecrets)
    const input = withoutKeys(secretNames.includes(name) ? parsed.input : { ...parsed.input, [name]: value }, secretNames)
    const result = runAdapter(adapter, { ...adapter.defaults, ...input, ...nextSecrets })
    const run = ++runCount.current
    if (!isThenable(result)) {
      save(input, result)
      return
    }
    // Save the input now so the field keeps what was typed; the output follows when the run settles,
    // unless a later edit started another run or the card is gone.
    save(input, { output: '' })
    Promise.resolve(result)
      .catch((err) => ({ error: errorText(err) }))
      .then((settled) => {
        if (mounted.current && run === runCount.current) save(input, settled)
      })
  }

  const Preview = adapter.Preview
  return (
    <div className="rb-block__body">
      <div className="rb-block__fields">
        {adapter.fields.map((field) => (
          <Field
            key={field.name}
            field={field}
            value={field.secret ? secrets[field.name] ?? '' : parsed.input[field.name] ?? adapter.defaults?.[field.name]}
            fallback={adapter.defaults?.[field.name]}
            onChange={change}
          />
        ))}
      </div>
      {failure && failure.input === savedInput ? (
        <p className="rb-block__message rb-block__message--error">{failure.error}</p>
      ) : parsed.output ? (
        <pre className="rb-block__output" aria-label="Output">{parsed.output}</pre>
      ) : null}
      {Preview && (
        <EmbedBoundary>
          <Suspense fallback={null}>
            <Preview input={parsed.input} output={parsed.output} />
          </Suspense>
        </EmbedBoundary>
      )}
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

function Fallback({ title, message, error }) {
  return (
    <div className="rb-block__body">
      <p className={error ? 'rb-block__message rb-block__message--error' : 'rb-block__message'}>{message}</p>
      <EmbeddedTool title={title} />
    </div>
  )
}

// Shows the saved form once the adapter's chunk is loaded; an adapter already loaded renders at once.
function LoadedAdapterForm({ slug, title, parsed, onChange }) {
  const [state, setState] = useState(() => {
    const adapter = adapterFor(slug)
    return adapter ? { adapter } : { loading: true }
  })
  const loading = Boolean(state.loading)
  useEffect(() => {
    if (!loading) return undefined
    let live = true
    loadAdapter(slug).then(
      (adapter) => {
        if (live) setState({ adapter })
      },
      () => {
        if (live) setState({ failed: true })
      },
    )
    return () => {
      live = false
    }
  }, [slug, loading])

  if (state.loading) return <p className="rb-block__message">Loading…</p>
  if (state.failed) return <Fallback title={title} message={LOAD_FAILED} error />
  if (!state.adapter) return <Fallback title={title} message={FALLBACK} />
  return <AdapterForm adapter={state.adapter} parsed={parsed} onChange={onChange} />
}

function CardBody({ slug, title, parsed, onChange }) {
  if (!title) return <p className="rb-block__message">{`Unknown tool block "${slug}"`}</p>
  if (!parsed.ok) return <p className="rb-block__message rb-block__message--error">{parsed.error}</p>
  if (!hasAdapter(slug)) return <Fallback title={title} message={FALLBACK} />
  return <LoadedAdapterForm slug={slug} title={title} parsed={parsed} onChange={onChange} />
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

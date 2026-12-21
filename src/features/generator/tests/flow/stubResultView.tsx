import { useState } from 'react'
import type { ResultViewProps } from '../../ResultView'

// Stand-in for the result screen, patched at the `ResultView` module boundary (LIB-T13 owns the real screen and its
// tests). It renders only what the session page hands over, so these flow tests check the hand-over: the result, the
// links sent, the refine turns and callbacks, and the busy and error states.

type StubProps = ResultViewProps

export function StubResultView(props: StubProps) {
  const [message, setMessage] = useState('')
  const [file] = props.result.files
  return (
    <section aria-label="Result stub" data-props={Object.keys(props).join(',')}>
      <h1>{props.result.name}</h1>
      <textarea aria-label={file.path} readOnly value={file.content} />
      <ul aria-label="Links sent">
        {props.links.map((l) => (
          <li key={`${l.type}|${l.plugin}|${l.name}`}>{l.name}</li>
        ))}
      </ul>
      <ul aria-label="Refine turns">
        {props.turns.map((turn) => (
          <li key={turn.at}>{turn.message}</li>
        ))}
      </ul>
      {props.refining && <p>Applying your changes…</p>}
      {props.refineError}
      <label>
        Refine message
        <input value={message} onChange={(e) => setMessage(e.target.value)} />
      </label>
      <button type="button" onClick={() => props.onRefine(message, props.result.files)}>
        Send
      </button>
      {props.refining && (
        <button type="button" disabled={props.canceling} onClick={props.onCancelRefine}>
          Cancel
        </button>
      )}
      <button type="button" onClick={props.onNewIdea}>
        New idea
      </button>
    </section>
  )
}

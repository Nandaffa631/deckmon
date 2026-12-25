import { options, render } from 'preact'
import App from './App'
import './index.css'

// Preact flushes effects on the next animation frame by default. A timer keeps
// the promise that an idle screen asks for no frames at all.
options.requestAnimationFrame = (flush) => setTimeout(flush)

const root = document.getElementById('root')!
const params = new URLSearchParams(location.search)

// ?debug=1 and ?demo=state are development aids, kept out of the main bundle.
if (params.has('demo') || params.has('debug')) {
  void import('./demo').then(async ({ prepare }) => {
    const demo = await prepare(params)
    render(<App demo={demo} />, root)
  })
} else {
  render(<App />, root)
}
